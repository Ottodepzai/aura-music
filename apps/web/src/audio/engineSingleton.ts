import type { Track } from '@auramix/shared';
import { DualDeckAudioEngine } from './DualDeckAudioEngine';

let singletonEngine: DualDeckAudioEngine | null = null;

export function getGlobalAudioEngine(): DualDeckAudioEngine | null {
  return singletonEngine;
}

export function setGlobalAudioEngine(engine: DualDeckAudioEngine | null): void {
  singletonEngine = engine;
  if (typeof window !== 'undefined') {
    (window as unknown as { __auramixEngine?: DualDeckAudioEngine | null }).__auramixEngine = engine;
  }
}

let customOfflineResolver: ((track: Track) => Promise<string | null>) | null = null;

export function registerOfflineUrlResolver(fn: (track: Track) => Promise<string | null>): void {
  customOfflineResolver = fn;
}

export async function resolvePlayableTrackUrl(track: Track): Promise<string> {
  if (track.localObjectUrl) return track.localObjectUrl;
  if (customOfflineResolver) {
    const offlineBlobUrl = await customOfflineResolver(track);
    if (offlineBlobUrl) return offlineBlobUrl;
  }

  const streamKey = track.streamId || track.id;
  const params = new URLSearchParams({
    trackId: track.id,
    title: track.title,
    artist: track.artist,
    duration: String(track.duration || 0),
  });

  return `/api/stream/${encodeURIComponent(streamKey)}?${params.toString()}`;
}
