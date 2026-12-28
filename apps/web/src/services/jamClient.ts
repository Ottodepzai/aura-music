import type { JamRoomState } from '@auramix/shared';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';

let jamSocket: WebSocket | null = null;
let pingIntervalId: ReturnType<typeof setInterval> | null = null;
let storeUnsubscribe: (() => void) | null = null;
let serverClockOffsetMs = 0;
let lastRttMs = 15;
let applyingRemoteFlag = false;
let applyingRemoteTimer: ReturnType<typeof setTimeout> | null = null;
let lifecycleInitialized = false;

function stopPingTimer(): void {
  if (pingIntervalId) {
    clearInterval(pingIntervalId);
    pingIntervalId = null;
  }
}

function startPingTimer(): void {
  stopPingTimer();
  pingIntervalId = setInterval(() => {
    if (jamSocket?.readyState === WebSocket.OPEN) {
      jamSocket.send(
        JSON.stringify({
          type: 'ping',
          clientSentMs: Date.now(),
          lastRttMs,
        })
      );
    }
  }, 3500);
}

function applyRemoteSyncWithDriftTolerance(room: JamRoomState): void {
  const st = useAuraStore.getState();
  applyingRemoteFlag = true;
  if (applyingRemoteTimer) clearTimeout(applyingRemoteTimer);

  try {
    if (room.currentTrack && st.currentTrack?.id !== room.currentTrack.id) {
      st.playTrack(room.currentTrack, room.queue, null);
    } else {
      const sameQueue =
        room.queue.length === st.queue.length &&
        room.queue.every((tr, idx) => tr.id === st.queue[idx]?.id);
      if (!sameQueue) {
        useAuraStore.setState({ queue: room.queue });
      }
    }

    const engine = getGlobalAudioEngine();
    const estimatedServerNow = Date.now() + serverClockOffsetMs;
    const elapsedSec = room.isPlaying
      ? Math.max(0, (estimatedServerNow - room.updatedAtServerMs) / 1000)
      : 0;
    const targetPos = room.positionSec + elapsedSec;
    const localPos = engine?.getActiveCurrentTime() ?? st.currentTime;

    // Only seek if drift exceeds ±180ms tolerance so audio never glitches during steady playback
    if (Math.abs(localPos - targetPos) > 0.18) {
      st.seekTo(targetPos);
    }

    if (room.isPlaying !== useAuraStore.getState().isPlaying && room.currentTrack) {
      st.togglePlayPause();
    }
  } finally {
    applyingRemoteTimer = setTimeout(() => {
      applyingRemoteFlag = false;
      applyingRemoteTimer = null;
    }, 260);
  }
}

function canLocalPeerControlJam(): boolean {
  const st = useAuraStore.getState();
  if (!st.jamConnected || !st.jamRoom) return false;
  if (st.jamRoom.hostOnlyControl && st.jamRoom.hostId !== st.jamPeerId) {
    return false;
  }
  return true;
}

export function broadcastJamLocalState(): void {
  if (applyingRemoteFlag || !canLocalPeerControlJam()) return;
  if (jamSocket?.readyState !== WebSocket.OPEN) return;
  const st = useAuraStore.getState();
  jamSocket.send(
    JSON.stringify({
      type: 'sync_state',
      currentTrack: st.currentTrack,
      queue: st.queue,
      isPlaying: st.isPlaying,
      positionSec: getGlobalAudioEngine()?.getActiveCurrentTime() ?? st.currentTime,
    })
  );
}

function ensureJamSocket(): Promise<WebSocket> {
  if (jamSocket && jamSocket.readyState === WebSocket.OPEN) {
    return Promise.resolve(jamSocket);
  }

  return new Promise((resolve, reject) => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/jam`);
    jamSocket = ws;

    ws.onopen = () => {
      startPingTimer();
      resolve(ws);
    };
    ws.onerror = (err) => {
      stopPingTimer();
      reject(err);
    };
    ws.onclose = () => {
      stopPingTimer();
      if (jamSocket === ws) {
        jamSocket = null;
      }
      useAuraStore.getState().setJamState(null, false, null);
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
          const rtt = Math.max(1, now - data.clientSentMs);
          lastRttMs = rtt;
          serverClockOffsetMs = data.serverTimeMs + rtt / 2 - now;
          return;
        }

        if (data.type === 'error') {
          const lang = useAuraStore.getState().language;
          useAuraStore
            .getState()
            .showToast(
              data.message ||
                tx(lang, 'Không tìm thấy phòng Jam này', 'Jam room error or room not found')
            );
          return;
        }

        if ((data.type === 'joined' || data.type === 'room_state') && data.room) {
          if (data.serverTimeMs) {
            serverClockOffsetMs = data.serverTimeMs - Date.now();
          }
          const st = useAuraStore.getState();
          const myId = data.peerId ?? st.jamPeerId;
          st.setJamState(data.room, true, myId);
          applyRemoteSyncWithDriftTolerance(data.room);
        }
      } catch {
        // ignore malformed packet
      }
    };
  });
}

export async function createJamSession(nickname: string, hostOnlyControl = false): Promise<void> {
  const st = useAuraStore.getState();
  const lang = st.language;
  try {
    const ws = await ensureJamSocket();
    ws.send(
      JSON.stringify({
        type: 'create_room',
        name: nickname.trim() || 'DJ Host',
        hostOnlyControl,
        currentTrack: st.currentTrack,
        queue: st.queue,
        isPlaying: st.isPlaying,
        positionSec: getGlobalAudioEngine()?.getActiveCurrentTime() ?? st.currentTime,
      })
    );
    st.showToast(
      tx(lang, '🎧 Đã mở phòng nghe chung Jam trực tiếp!', '🎧 Created Live Jam Room!')
    );
  } catch {
    st.showToast(
      tx(
        lang,
        'Không thể kết nối máy chủ Jam WebSocket',
        'Could not connect to Jam WebSocket server'
      )
    );
  }
}

export async function joinJamSession(roomCode: string, nickname: string): Promise<void> {
  const cleaned = roomCode.trim().toUpperCase();
  if (!cleaned) return;
  const st = useAuraStore.getState();
  const lang = st.language;
  try {
    const ws = await ensureJamSocket();
    ws.send(
      JSON.stringify({
        type: 'join_room',
        roomId: cleaned,
        name: nickname.trim() || 'Listener',
      })
    );
  } catch {
    st.showToast(
      tx(
        lang,
        'Không thể kết nối máy chủ Jam WebSocket',
        'Could not connect to Jam WebSocket server'
      )
    );
  }
}

export function setJamHostLock(hostOnlyControl: boolean): void {
  if (jamSocket?.readyState !== WebSocket.OPEN) return;
  const st = useAuraStore.getState();
  if (!st.jamRoom || st.jamRoom.hostId !== st.jamPeerId) return;
  jamSocket.send(
    JSON.stringify({
      type: 'set_host_lock',
      hostOnlyControl,
    })
  );
}

export function leaveJamSession(): void {
  const st = useAuraStore.getState();
  try {
    if (jamSocket?.readyState === WebSocket.OPEN) {
      jamSocket.send(JSON.stringify({ type: 'leave_room' }));
    }
    jamSocket?.close();
  } catch {
    // ignore
  }
  jamSocket = null;
  stopPingTimer();
  st.setJamState(null, false, null);
  st.showToast(tx(st.language, 'Đã rời phòng nghe chung Jam', 'Left Jam Room'));
}

/**
 * Mounted once at App root so:
 * 1) `/?jam=CODE` invite links automatically open the Jam Room drawer with the code pre-filled,
 * 2) Active Jam sessions stay alive even when switching right panels or opening Full-Screen Stage,
 * 3) Track changes, Play/Pause, Queue edits, and manual seeks (>1.6s) auto-broadcast to peers.
 */
export function initJamClientLifecycle(): () => void {
  if (typeof window === 'undefined') return () => {};

  // Check URL invite `?jam=CODE` once on app mount
  try {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('jam')?.trim().toUpperCase();
    if (code && /^[A-Z0-9]{4,10}$/.test(code)) {
      const st = useAuraStore.getState();
      st.setJamInviteCode(code);
      if (st.rightPanel !== 'jam') {
        useAuraStore.setState({ rightPanel: 'jam' });
      }
    }
  } catch {
    // ignore
  }

  if (lifecycleInitialized && storeUnsubscribe) {
    return () => {};
  }
  lifecycleInitialized = true;

  let lastExpectedTime = 0;
  let lastExpectedWallMs = Date.now();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const scheduleBroadcast = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      broadcastJamLocalState();
    }, 90);
  };

  storeUnsubscribe = useAuraStore.subscribe((state, prev) => {
    if (!state.jamConnected || !state.jamRoom || applyingRemoteFlag) {
      lastExpectedTime = state.currentTime;
      lastExpectedWallMs = Date.now();
      return;
    }

    const trackChanged = state.currentTrack?.id !== prev.currentTrack?.id;
    const playChanged = state.isPlaying !== prev.isPlaying;
    const queueChanged =
      state.queue.length !== prev.queue.length ||
      state.queue.some((t, idx) => t.id !== prev.queue[idx]?.id);

    // Detect intentional manual seek (>1.6s jump vs natural elapsed playback clock)
    const nowMs = Date.now();
    const naturalDelta = prev.isPlaying ? Math.max(0, (nowMs - lastExpectedWallMs) / 1000) : 0;
    const expectedPos = lastExpectedTime + naturalDelta;
    const manualSeeked =
      !trackChanged && Math.abs(state.currentTime - expectedPos) > 1.65;

    lastExpectedTime = state.currentTime;
    lastExpectedWallMs = nowMs;

    if (trackChanged || playChanged || queueChanged || manualSeeked) {
      scheduleBroadcast();
    }
  });

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
  };
}
