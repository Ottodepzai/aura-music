import type { JamPeer, JamRoomState, Track, TransitionConfig } from '@auramix/shared';
import type { WSContext } from 'hono/ws';

interface ConnectedClient {
  peer: JamPeer;
  ws: WSContext;
}

interface InternalRoom {
  state: JamRoomState;
  clients: Map<string, ConnectedClient>;
}

const rooms = new Map<string, InternalRoom>();

const PEER_COLORS = ['#1DB954', '#38BDF8', '#F472B6', '#FBBF24', '#A78BFA', '#34D399'];

function makeRoomId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function broadcastRoom(room: InternalRoom): void {
  room.state.peers = [...room.clients.values()].map((c) => c.peer);
  const msg = JSON.stringify({
    type: 'room_state',
    serverTimeMs: Date.now(),
    room: room.state,
  });
  for (const client of room.clients.values()) {
    try {
      client.ws.send(msg);
    } catch {
      // ignore disconnected socket
    }
  }
}

export function handleJamMessage(
  ws: WSContext,
  rawData: string,
  ctxRef: { peerId: string; roomId: string | null }
): void {
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(rawData) as Record<string, unknown>;
  } catch {
    return;
  }

  const type = String(msg.type || '');

  if (type === 'ping') {
    const clientSentMs = Number(msg.clientSentMs || Date.now());
    ws.send(
      JSON.stringify({
        type: 'pong',
        clientSentMs,
        serverTimeMs: Date.now(),
      })
    );
    if (ctxRef.roomId && typeof msg.lastRttMs === 'number') {
      const room = rooms.get(ctxRef.roomId);
      const cl = room?.clients.get(ctxRef.peerId);
      if (cl) {
        cl.peer.latencyMs = Math.round(msg.lastRttMs / 2);
      }
    }
    return;
  }

  if (type === 'create_room') {
    handleJamDisconnect(ctxRef);
    const roomId = makeRoomId();
    const name = String(msg.name || 'DJ Host').slice(0, 24);
    const peer: JamPeer = {
      id: ctxRef.peerId,
      name,
      color: PEER_COLORS[0]!,
      isHost: true,
      latencyMs: 12,
    };

    const room: InternalRoom = {
      state: {
        roomId,
        hostId: ctxRef.peerId,
        hostOnlyControl: Boolean(msg.hostOnlyControl),
        peers: [peer],
        currentTrack: (msg.currentTrack as Track | null) ?? null,
        queue: (msg.queue as Track[]) ?? [],
        isPlaying: Boolean(msg.isPlaying),
        positionSec: Number(msg.positionSec || 0),
        updatedAtServerMs: Date.now(),
        activeTransition: null,
      },
      clients: new Map([[ctxRef.peerId, { peer, ws }]]),
    };

    rooms.set(roomId, room);
    ctxRef.roomId = roomId;
    ws.send(
      JSON.stringify({
        type: 'joined',
        peerId: ctxRef.peerId,
        serverTimeMs: Date.now(),
        room: room.state,
      })
    );
    return;
  }

  if (type === 'join_room') {
    const targetRoomId = String(msg.roomId || '').trim().toUpperCase();
    const room = rooms.get(targetRoomId);
    if (!room) {
      ws.send(JSON.stringify({ type: 'error', message: `Jam room "${targetRoomId}" not found` }));
      return;
    }

    handleJamDisconnect(ctxRef);
    const name = String(msg.name || `Listener ${room.clients.size + 1}`).slice(0, 24);
    const peer: JamPeer = {
      id: ctxRef.peerId,
      name,
      color: PEER_COLORS[room.clients.size % PEER_COLORS.length]!,
      isHost: false,
      latencyMs: 18,
    };
    room.clients.set(ctxRef.peerId, { peer, ws });
    ctxRef.roomId = targetRoomId;

    ws.send(
      JSON.stringify({
        type: 'joined',
        peerId: ctxRef.peerId,
        serverTimeMs: Date.now(),
        room: {
          ...room.state,
          peers: [...room.clients.values()].map((c) => c.peer),
        },
      })
    );
    broadcastRoom(room);
    return;
  }

  if (type === 'set_host_lock' && ctxRef.roomId) {
    const room = rooms.get(ctxRef.roomId);
    if (!room || room.state.hostId !== ctxRef.peerId) return;
    room.state.hostOnlyControl = Boolean(msg.hostOnlyControl);
    broadcastRoom(room);
    return;
  }

  if (type === 'sync_state' && ctxRef.roomId) {
    const room = rooms.get(ctxRef.roomId);
    if (!room) return;
    if (room.state.hostOnlyControl && room.state.hostId !== ctxRef.peerId) {
      return;
    }

    if (msg.currentTrack !== undefined) {
      room.state.currentTrack = msg.currentTrack as Track | null;
    }
    if (Array.isArray(msg.queue)) {
      room.state.queue = msg.queue as Track[];
    }
    if (typeof msg.isPlaying === 'boolean') {
      room.state.isPlaying = msg.isPlaying;
    }
    if (typeof msg.positionSec === 'number') {
      room.state.positionSec = msg.positionSec;
    }
    if (msg.activeTransition !== undefined) {
      room.state.activeTransition = msg.activeTransition as TransitionConfig | null;
    }
    room.state.updatedAtServerMs = Date.now();
    broadcastRoom(room);
    return;
  }

  if (type === 'leave_room') {
    handleJamDisconnect(ctxRef);
  }
}

export function handleJamDisconnect(ctxRef: { peerId: string; roomId: string | null }): void {
  if (!ctxRef.roomId) return;
  const room = rooms.get(ctxRef.roomId);
  ctxRef.roomId = null;
  if (!room) return;

  room.clients.delete(ctxRef.peerId);
  if (room.clients.size === 0) {
    rooms.delete(room.state.roomId);
    return;
  }

  // Promote next peer to host if previous host disconnected
  if (room.state.hostId === ctxRef.peerId) {
    const nextClient = room.clients.values().next().value;
    if (nextClient) {
      nextClient.peer.isHost = true;
      room.state.hostId = nextClient.peer.id;
    }
  }
  broadcastRoom(room);
}
