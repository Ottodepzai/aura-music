import { Hono } from 'hono';
import { appVersion } from '../appVersion.js';

interface ScrobbleTrackBody {
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
  timestamp?: number;
  externalUrl?: string;
}

const LISTENBRAINZ_API = 'https://api.listenbrainz.org/1';

async function listenBrainzFetch(url: string, init: RequestInit, token: string): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: {
      Authorization: `Token ${token}`,
      'User-Agent': `AuraMix/${appVersion} (https://github.com/Ottodepzai/aura-music)`,
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(10000),
  });
}

export const scrobbleRoutes = new Hono();

scrobbleRoutes.post('/listenbrainz', async (c) => {
  let body: { token?: string; listenType?: string; track?: ScrobbleTrackBody };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  const token = (body.token ?? '').trim();
  const track = body.track;
  if (!token) return c.json({ error: 'missing_token' }, 400);
  if (!track?.title || !track.artist) return c.json({ error: 'missing_track' }, 400);

  const listenType = body.listenType === 'playing_now' ? 'playing_now' : 'single';
  const additionalInfo: Record<string, string | number> = {
    media_player: 'AuraMix',
    submission_client: 'AuraMix',
    submission_client_version: appVersion,
  };
  if (track.duration && track.duration > 0) additionalInfo.duration_ms = Math.round(track.duration * 1000);
  if (track.externalUrl) additionalInfo.submission_client_note = track.externalUrl;

  const listen: Record<string, unknown> = {
    track_metadata: {
      artist_name: track.artist,
      track_name: track.title,
      ...(track.album ? { release_name: track.album } : {}),
      additional_info: additionalInfo,
    },
  };
  if (listenType === 'single') {
    const ts = typeof track.timestamp === 'number' && Number.isFinite(track.timestamp)
      ? Math.floor(track.timestamp)
      : Math.floor(Date.now() / 1000);
    listen.listened_at = ts;
  }

  try {
    const response = await listenBrainzFetch(`${LISTENBRAINZ_API}/submit-listens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ listen_type: listenType, payload: [listen] }),
    }, token);
    const text = await response.text();
    if (!response.ok) {
      return c.json({ ok: false, status: response.status, error: text.slice(0, 300) || `HTTP ${response.status}` }, response.status === 401 ? 401 : 502);
    }
    let parsed: Record<string, unknown> = {};
    try { parsed = JSON.parse(text) as Record<string, unknown>; } catch { /* plain text ok */ }
    return c.json({ ok: true, status: response.status, result: parsed });
  } catch (err) {
    return c.json({ ok: false, status: 0, error: err instanceof Error ? err.message : 'Network error' }, 502);
  }
});

scrobbleRoutes.get('/listenbrainz/validate', async (c) => {
  const token = (c.req.query('token') ?? '').trim();
  if (!token) return c.json({ valid: false, error: 'missing_token' }, 400);
  try {
    const response = await listenBrainzFetch(`${LISTENBRAINZ_API}/validate-token/${encodeURIComponent(token)}`, { method: 'GET' }, token);
    const data = await response.json().catch(() => ({})) as { valid?: boolean; user_name?: string; message?: string };
    return c.json({
      valid: Boolean(data.valid) && response.ok,
      userName: data.user_name ?? null,
      message: data.message ?? null,
    });
  } catch (err) {
    return c.json({ valid: false, error: err instanceof Error ? err.message : 'Network error' }, 502);
  }
});
