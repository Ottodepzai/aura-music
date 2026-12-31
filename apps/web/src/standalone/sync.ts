import type { Track } from '@auramix/shared';
import { getYouTubePlaylistTracks, getYouTubeVideoTrack } from './innertube';
import { matchSpotifyTrackToStream } from './matcher';
import { parseSpotifyUrl, resolveSpotifyResource } from './spotify';

type Emit = (event: string, data: unknown) => void;

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

async function runSyncStream(params: URLSearchParams, emit: Emit, isClosed: () => boolean): Promise<void> {
  const rawUrl = (params.get('url') || '').trim();
  const existingSet = new Set(
    (params.get('existingIds') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  if (!rawUrl) {
    emit('error', { message: 'Missing playlist or album URL' });
    return;
  }

  // 1. Spotify Playlist / Album / Track
  const spParsed = parseSpotifyUrl(rawUrl);
  if (spParsed) {
    const entity = await resolveSpotifyResource(spParsed.type, spParsed.id);
    if (isClosed()) return;
    if (!entity || entity.tracks.length === 0) {
      emit('error', {
        message: 'Unable to fetch public Spotify playlist/album metadata. Ensure the playlist is public.',
      });
      return;
    }

    const total = entity.tracks.length;
    emit('meta', {
      platform: 'spotify',
      title: entity.title,
      subtitle: entity.subtitle,
      coverUrl: entity.coverUrl,
      total,
    });

    type SpotifyMatchResult = { skipped: boolean; title: string; track?: Track };
    const results: Array<SpotifyMatchResult | undefined> = new Array(total);
    let skippedCount = 0;
    let completed = 0;

    const concurrency = Math.min(4, Math.max(1, total));
    let cursor = 0;
    const worker = async () => {
      while (cursor < total && !isClosed()) {
        const idx = cursor++;
        const meta = entity.tracks[idx]!;
        const fullId = `sp:${meta.spotifyId}`;
        let res: SpotifyMatchResult;
        if (existingSet.has(fullId)) {
          res = { skipped: true, title: meta.title };
        } else {
          try {
            const matched = await matchSpotifyTrackToStream(meta);
            res = {
              skipped: false,
              title: meta.title,
              track: matched.track.streamId ? matched.track : undefined,
            };
          } catch {
            res = { skipped: false, title: meta.title };
          }
        }
        if (isClosed()) return;
        results[idx] = res;
        completed++;
        if (res.skipped || !res.track) {
          skippedCount++;
          emit('progress', { completed, total, skipped: true, title: res.title });
        } else {
          emit('progress', { completed, total, skipped: false, track: res.track });
        }
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    if (isClosed()) return;

    const newTracks = results
      .filter((r): r is SpotifyMatchResult => Boolean(r && !r.skipped && r.track))
      .map((r) => r.track!);

    emit('done', {
      title: entity.title,
      subtitle: entity.subtitle,
      coverUrl: entity.coverUrl,
      platform: 'spotify',
      addedCount: newTracks.length,
      skippedCount,
      tracks: newTracks,
    });
    return;
  }

  // 2. YouTube / YouTube Music Playlist or Video
  try {
    const parsedUrl = new URL(rawUrl);
    const listId = parsedUrl.searchParams.get('list');
    const videoId = parsedUrl.searchParams.get('v');
    const isYtm = parsedUrl.hostname.includes('music.youtube.com');
    const platform: 'ytm' | 'youtube' = isYtm ? 'ytm' : 'youtube';

    if (listId) {
      const pl = await getYouTubePlaylistTracks(listId, platform);
      if (isClosed()) return;
      const total = pl.tracks.length;
      emit('meta', {
        platform,
        title: pl.title,
        subtitle: pl.subtitle,
        coverUrl: pl.coverUrl,
        total,
      });

      const newTracks: Track[] = [];
      let skippedCount = 0;
      for (let i = 0; i < pl.tracks.length; i++) {
        if (isClosed()) return;
        const tr = pl.tracks[i]!;
        if (existingSet.has(tr.id)) {
          skippedCount++;
          emit('progress', { completed: i + 1, total, skipped: true, title: tr.title });
        } else {
          newTracks.push(tr);
          emit('progress', { completed: i + 1, total, skipped: false, track: tr });
        }
      }
      emit('done', {
        title: pl.title,
        subtitle: pl.subtitle,
        coverUrl: pl.coverUrl,
        platform,
        addedCount: newTracks.length,
        skippedCount,
        tracks: newTracks,
      });
      return;
    }

    if (videoId) {
      const single = await getYouTubeVideoTrack(videoId, platform);
      if (isClosed()) return;
      if (single) {
        emit('done', {
          title: single.title,
          subtitle: single.artist,
          coverUrl: single.coverUrl,
          platform,
          addedCount: 1,
          skippedCount: 0,
          tracks: [single],
        });
        return;
      }
    }
  } catch {
    // Fall through to unsupported error
  }

  if (isClosed()) return;
  if (/tiktok\.com|vm\.tiktok/i.test(rawUrl)) {
    emit('error', { message: 'TikTok import chưa hỗ trợ trong chế độ độc lập trên iPhone. Hãy dùng link Spotify hoặc YouTube Music.' });
    return;
  }
  emit('error', {
    message: 'Unsupported link. Paste a public Spotify or YouTube Music playlist/album URL.',
  });
}

/**
 * Drop-in EventSource replacement in standalone mode. Serves `/api/sync/stream` from the device
 * and dispatches the same named SSE events (`meta`, `progress`, `done`, `error`) as the server.
 */
export class StandaloneEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  readonly url: string;
  readonly withCredentials = false;
  readyState = 0;

  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  private listeners = new Map<string, Set<(event: Event) => void>>();
  private closed = false;

  constructor(url: string | URL) {
    this.url = typeof url === 'string' ? url : url.toString();
    let parsed: URL;
    try {
      parsed = new URL(this.url, location.href);
    } catch {
      this.fail('Invalid URL');
      return;
    }
    if (parsed.pathname !== '/api/sync/stream') {
      this.fail('Unsupported stream endpoint in standalone mode');
      return;
    }

    const emit: Emit = (event, data) => {
      if (this.closed) return;
      if (event === 'error') {
        this.dispatchError(String((data as { message?: string })?.message ?? 'Sync failed'));
      } else {
        this.dispatch(event, JSON.stringify(data));
      }
    };

    setTimeout(() => {
      if (this.closed) return;
      this.readyState = this.OPEN;
      const openEvent = new Event('open');
      this.onopen?.(openEvent);
      this.dispatchRaw('open', openEvent);
    }, 0);

    runSyncStream(parsed.searchParams, emit, () => this.closed).catch((err: unknown) => {
      if (isAbortError(err) || this.closed) return;
      emit('error', { message: err instanceof Error ? err.message : 'Sync failed' });
    });
  }

  private fail(message: string): void {
    setTimeout(() => this.dispatchError(message), 0);
  }

  private dispatchError(message: string): void {
    if (this.closed) return;
    this.readyState = this.CLOSED;
    const payload = JSON.stringify({ message });
    const event = this.makeMessageEvent('error', payload);
    this.onerror?.(event);
    this.dispatchRaw('error', event as unknown as Event);
    this.dispatchRaw('message', event as unknown as Event);
  }

  private makeMessageEvent(type: string, data: string): MessageEvent {
    try {
      return new MessageEvent(type, { data });
    } catch {
      const fallback = new Event(type) as MessageEvent;
      Object.defineProperty(fallback, 'data', { value: data });
      return fallback;
    }
  }

  private dispatch(type: string, data: string): void {
    if (this.closed) return;
    const event = this.makeMessageEvent(type, data);
    if (type === 'message') this.onmessage?.(event);
    this.dispatchRaw(type, event as unknown as Event);
  }

  private dispatchRaw(type: string, event: Event): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener.call(this, event);
      } catch {
        // listener errors must not break the stream
      }
    }
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (!listener) return;
    const fn = typeof listener === 'function' ? listener : (e: Event) => listener.handleEvent(e);
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null): void {
    if (!listener) return;
    const set = this.listeners.get(type);
    if (!set) return;
    if (typeof listener === 'function') set.delete(listener);
  }

  dispatchEvent(event: Event): boolean {
    this.dispatchRaw(event.type, event);
    return true;
  }

  close(): void {
    this.closed = true;
    this.readyState = this.CLOSED;
    this.listeners.clear();
  }
}
