import type { JamRoomState } from '@auramix/shared';
import {
  Copy,
  Crown,
  LogOut,
  Radio,
  Share2,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { useAuraStore } from '../store/useAuraStore';

export const JamRoomDrawer: React.FC = () => {
  const {
    jamRoom,
    jamConnected,
    jamPeerId,
    setJamState,
    closeRightPanel,
    showToast,
  } = useAuraStore();

  const [nickname, setNickname] = useState('DJ Nova');
  const [joinCode, setJoinCode] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const serverClockOffsetRef = useRef(0);
  const lastRttRef = useRef(15);
  const applyingRemoteRef = useRef(false);

  const ensureSocket = (): Promise<WebSocket> => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      return Promise.resolve(wsRef.current);
    }

    return new Promise((resolve, reject) => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/jam`);
      wsRef.current = ws;

      ws.onopen = () => resolve(ws);
      ws.onerror = (err) => reject(err);
      ws.onclose = () => {
        setJamState(null, false, null);
      };
      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(String(ev.data)) as {
            type: string;
            peerId?: string;
            serverTimeMs?: number;
            clientSentMs?: number;
            room?: JamRoomState;
            message?: string;
          };

          if (data.type === 'pong' && data.clientSentMs && data.serverTimeMs) {
            const now = Date.now();
            const rtt = now - data.clientSentMs;
            lastRttRef.current = rtt;
            serverClockOffsetRef.current = data.serverTimeMs + rtt / 2 - now;
            return;
          }

          if (data.type === 'error') {
            showToast(data.message || 'Jam error');
            return;
          }

          if ((data.type === 'joined' || data.type === 'room_state') && data.room) {
            if (data.serverTimeMs) {
              serverClockOffsetRef.current = data.serverTimeMs - Date.now();
            }
            const myId = data.peerId ?? useAuraStore.getState().jamPeerId;
            setJamState(data.room, true, myId);
            applyRemoteSyncWithDriftTolerance(data.room);
          }
        } catch {
          // ignore malformed packet
        }
      };
    });
  };

  // ±150ms Server-Timestamp Drift Correction
  const applyRemoteSyncWithDriftTolerance = (room: JamRoomState) => {
    const st = useAuraStore.getState();
    applyingRemoteRef.current = true;
    try {
      if (room.currentTrack && st.currentTrack?.id !== room.currentTrack.id) {
        st.playTrack(room.currentTrack, room.queue, null);
      } else if (room.queue.length !== st.queue.length) {
        useAuraStore.setState({ queue: room.queue });
      }

      const engine = getGlobalAudioEngine();
      const estimatedServerNow = Date.now() + serverClockOffsetRef.current;
      const elapsedSec = room.isPlaying
        ? Math.max(0, (estimatedServerNow - room.updatedAtServerMs) / 1000)
        : 0;
      const targetPos = room.positionSec + elapsedSec;
      const localPos = engine?.getActiveCurrentTime() ?? st.currentTime;

      // Only seek if drift exceeds ±150ms tolerance!
      if (Math.abs(localPos - targetPos) > 0.15) {
        st.seekTo(targetPos);
      }

      if (room.isPlaying !== st.isPlaying && room.currentTrack) {
        st.togglePlayPause();
      }
    } finally {
      setTimeout(() => {
        applyingRemoteRef.current = false;
      }, 160);
    }
  };

  // Auto-join from `?jam=CODE` shareable URL on load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('jam');
    if (code) {
      setJoinCode(code.toUpperCase());
      useAuraStore.getState().setRightPanel('jam');
    }
  }, []);

  // Periodic NTP-style clock sync ping while connected
  useEffect(() => {
    if (!jamConnected) return;
    const id = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'ping',
            clientSentMs: Date.now(),
            lastRttMs: lastRttRef.current,
          })
        );
      }
    }, 3500);
    return () => clearInterval(id);
  }, [jamConnected]);

  // Broadcast host/peer transport changes
  const broadcastLocalState = () => {
    if (!jamConnected || applyingRemoteRef.current) return;
    if (wsRef.current?.readyState !== WebSocket.OPEN) return;
    const st = useAuraStore.getState();
    wsRef.current.send(
      JSON.stringify({
        type: 'sync_state',
        currentTrack: st.currentTrack,
        queue: st.queue,
        isPlaying: st.isPlaying,
        positionSec: getGlobalAudioEngine()?.getActiveCurrentTime() ?? st.currentTime,
      })
    );
  };

  const handleCreateRoom = async () => {
    try {
      const ws = await ensureSocket();
      const st = useAuraStore.getState();
      ws.send(
        JSON.stringify({
          type: 'create_room',
          name: nickname || 'DJ Host',
          currentTrack: st.currentTrack,
          queue: st.queue,
          isPlaying: st.isPlaying,
          positionSec: st.currentTime,
        })
      );
      showToast('Created Live Jam Room!');
    } catch {
      showToast('Could not connect to Jam WebSocket server');
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    try {
      const ws = await ensureSocket();
      ws.send(
        JSON.stringify({
          type: 'join_room',
          roomId: joinCode.trim().toUpperCase(),
          name: nickname || 'Listener',
        })
      );
    } catch {
      showToast('Could not connect to Jam WebSocket server');
    }
  };

  const handleLeave = () => {
    wsRef.current?.send(JSON.stringify({ type: 'leave_room' }));
    wsRef.current?.close();
    wsRef.current = null;
    setJamState(null, false, null);
    showToast('Left Jam Room');
  };

  const copyShareLink = () => {
    if (!jamRoom) return;
    const url = `${window.location.origin}/?jam=${jamRoom.roomId}`;
    void navigator.clipboard.writeText(url);
    showToast(`Copied Jam invite link (${jamRoom.roomId})!`);
  };

  return (
    <aside className="h-full bg-[#121212] rounded-xl border border-white/[0.06] flex flex-col overflow-hidden select-none">
      <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-sm text-white">
          <Radio className="w-4 h-4 text-[#1DB954]" />
          <span>Real-Time Jam Room</span>
        </div>
        <button
          onClick={closeRightPanel}
          className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {!jamConnected || !jamRoom ? (
          <>
            <div className="p-4 rounded-xl bg-gradient-to-br from-[#1DB954]/20 via-[#181818] to-emerald-950/30 border border-[#1DB954]/30">
              <h3 className="text-sm font-bold text-white">Listen & Mix Together Live</h3>
              <p className="text-xs text-zinc-300 mt-1">
                Synchronizes play, pause, seek, queue & DJ transitions across all connected peers within ±150ms server-timestamp drift tolerance.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-zinc-400 mb-1">
                Your Display Name
              </label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#202020] border border-white/10 text-xs text-white outline-none focus:border-[#1DB954]"
              />
            </div>

            <button
              onClick={() => void handleCreateRoom()}
              className="w-full h-10 rounded-full bg-[#1DB954] hover:bg-[#1ed760] text-black font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-[#1DB954]/20 transition"
            >
              <Share2 className="w-4 h-4" /> Start a New Jam Session
            </button>

            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-white/10" />
              <span className="px-3 text-[10px] uppercase tracking-wider text-zinc-500">or join code</span>
              <div className="flex-grow border-t border-white/10" />
            </div>

            <form onSubmit={(e) => void handleJoinRoom(e)} className="flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="6-digit Room Code (e.g. AURA24)"
                className="flex-1 h-9 px-3 rounded-lg bg-[#202020] border border-white/10 text-xs font-mono uppercase text-white outline-none focus:border-[#1DB954]"
              />
              <button
                type="submit"
                className="px-4 h-9 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-white transition"
              >
                Join
              </button>
            </form>
          </>
        ) : (
          <>
            {/* Active Room Card */}
            <div className="p-3.5 rounded-xl bg-[#1a241f] border border-[#1DB954]/40 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5" /> Live Drift-Synced (±150ms)
                </span>
                <span className="font-mono text-sm font-black tracking-widest text-white">
                  {jamRoom.roomId}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={copyShareLink}
                  className="flex-1 py-1.5 px-3 rounded-lg bg-[#1DB954] text-black font-bold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Invite Link
                </button>
                <button
                  onClick={broadcastLocalState}
                  className="py-1.5 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold text-xs"
                >
                  Push Sync
                </button>
              </div>
            </div>

            {/* Connected Peers */}
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" /> Connected Listeners ({jamRoom.peers.length})
              </div>
              <div className="space-y-1.5">
                {jamRoom.peers.map((peer) => (
                  <div
                    key={peer.id}
                    className="p-2.5 rounded-xl bg-[#1c1c1e] border border-white/6 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        style={{ backgroundColor: peer.color }}
                        className="w-7 h-7 rounded-full text-black font-bold text-xs flex items-center justify-center"
                      >
                        {peer.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                          <span>{peer.name}</span>
                          {peer.id === jamPeerId && (
                            <span className="text-[10px] text-zinc-400">(You)</span>
                          )}
                          {peer.isHost && <Crown className="w-3 h-3 text-amber-400" />}
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          {peer.isHost ? 'Room DJ Host' : 'Synced Peer'}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-[#1DB954]">
                      ~{peer.latencyMs}ms
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <button
              onClick={handleLeave}
              className="w-full py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
            >
              <LogOut className="w-3.5 h-3.5" /> Leave Jam Session
            </button>
          </>
        )}
      </div>
    </aside>
  );
};
