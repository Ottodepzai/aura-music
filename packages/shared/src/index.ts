import type { Track } from './types.js';

export * from './types.js';
export * from './camelot.js';
export * from './outroScanner.js';
export * from './updateFeed.js';
export * from './lrc.js';

export function isSamePlaylistTrack(a: Track, b: Track): boolean {
  return a.id === b.id || Boolean(a.streamId && a.streamId === b.streamId);
}
