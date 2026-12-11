import type { Track } from './types.js';

export * from './types.js';
export * from './camelot.js';
export * from './outroScanner.js';
export * from './updateFeed.js';
export * from './lrc.js';
export * from './moodMix.js';

export function isSamePlaylistTrack(a: Track, b: Track): boolean {
  return (a.originalTrackId || a.id) === (b.originalTrackId || b.id) ||
    Boolean(a.streamId && a.streamId === b.streamId);
}
