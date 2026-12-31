import type { Track } from '@auramix/shared';
import { profileStorage } from '../storage/profile';

const TOKEN_KEY = 'auramix.listenbrainz.token';
const ENABLED_KEY = 'auramix.listenbrainz.enabled';
const QUEUE_KEY = 'auramix.listenbrainz.queue';
const MAX_QUEUE = 100;

export interface ListenBrainzConfig {
  enabled: boolean;
  token: string;
}

interface ListenBrainzTrackPayload {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  externalUrl?: string;
  timestamp?: number;
}

interface QueuedListen {
  timestamp: number;
  track: ListenBrainzTrackPayload;
}

export interface ListenBrainzValidateResult {
  valid: boolean;
  userName?: string | null;
  message?: string | null;
  error?: string;
}

export function getListenBrainzConfig(): ListenBrainzConfig {
  try {
    const token = profileStorage.getItem(TOKEN_KEY) ?? '';
    const enabled = profileStorage.getItem(ENABLED_KEY) === '1' && token.trim().length > 0;
    return { enabled, token };
  } catch {
    return { enabled: false, token: '' };
  }
}

export function saveListenBrainzConfig(config: Partial<ListenBrainzConfig>): ListenBrainzConfig {
  const current = getListenBrainzConfig();
  const token = (config.token ?? current.token).trim();
  const enabled = config.enabled ?? current.enabled;
  try {
    profileStorage.setItem(TOKEN_KEY, token);
    profileStorage.setItem(ENABLED_KEY, enabled && token ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
  return { enabled: enabled && token.length > 0, token };
}

function serializeTrack(track: Track): ListenBrainzTrackPayload {
  const streamIsYoutube = /^[A-Za-z0-9_-]{11}$/.test(track.streamId);
  return {
    title: track.title,
    artist: track.artist,
    album: track.album || undefined,
    duration: track.duration && track.duration > 0 ? track.duration : undefined,
    externalUrl: track.externalUrl || (streamIsYoutube ? `https://music.youtube.com/watch?v=${track.streamId}` : undefined),
  };
}

function readQueue(): QueuedListen[] {
  try {
    const raw = profileStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed as QueuedListen[] : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedListen[]): void {
  try {
    profileStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-MAX_QUEUE)));
  } catch {
    /* storage unavailable */
  }
}

export function getPendingListenCount(): number {
  return readQueue().length;
}

async function postListen(
  token: string,
  listenType: 'single' | 'playing_now',
  track: ListenBrainzTrackPayload,
  timestamp?: number
): Promise<{ ok: boolean; status: number }> {
  try {
    const response = await fetch('/api/scrobble/listenbrainz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, listenType, track: { ...track, timestamp } }),
      signal: AbortSignal.timeout(15000),
    });
    return { ok: response.ok, status: response.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function notifyListenBrainzPlayingNow(track: Track | null | undefined): Promise<void> {
  if (!track) return;
  const config = getListenBrainzConfig();
  if (!config.enabled) return;
  await postListen(config.token, 'playing_now', serializeTrack(track));
}

export function recordListenBrainzScrobble(track: Track | null | undefined, secondsPlayed: number): void {
  if (!track) return;
  const config = getListenBrainzConfig();
  if (!config.enabled) return;
  const duration = track.duration && track.duration > 0 ? track.duration : 0;
  const required = duration > 0 ? Math.max(10, Math.min(240, duration / 2)) : 30;
  if (secondsPlayed < required) return;
  const timestamp = Math.floor((Date.now() - secondsPlayed * 1000) / 1000);
  const payload = serializeTrack(track);
  void (async () => {
    const result = await postListen(config.token, 'single', payload, timestamp);
    if (!result.ok) {
      if (result.status === 401) return;
      writeQueue([...readQueue(), { timestamp, track: payload }]);
    }
    void flushListenBrainzQueue();
  })();
}

let flushing = false;

export async function flushListenBrainzQueue(): Promise<number> {
  if (flushing) return 0;
  const config = getListenBrainzConfig();
  if (!config.enabled) return 0;
  const queue = readQueue();
  if (queue.length === 0) return 0;
  flushing = true;
  let sent = 0;
  try {
    const remaining: QueuedListen[] = [];
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i]!;
      if (remaining.length > 0) {
        remaining.push(item);
        continue;
      }
      const result = await postListen(config.token, 'single', item.track, item.timestamp);
      if (result.ok) {
        sent += 1;
      } else if (result.status === 401) {
        writeQueue([]);
        return sent;
      } else {
        remaining.push(item);
      }
    }
    writeQueue(remaining);
  } finally {
    flushing = false;
  }
  return sent;
}

export async function validateListenBrainzToken(token: string): Promise<ListenBrainzValidateResult> {
  try {
    const response = await fetch(`/api/scrobble/listenbrainz/validate?token=${encodeURIComponent(token.trim())}`, {
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => ({})) as ListenBrainzValidateResult;
    return data;
  } catch {
    return { valid: false, error: 'network' };
  }
}
