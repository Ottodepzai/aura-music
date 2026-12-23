import { normalizeMusicText } from './moodMix.js';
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

export function deduplicatePlaylistTracks(tracks: readonly Track[]): {
  unique: Track[];
  removedIds: string[];
} {
  const seenStreams = new Set<string>();
  const seenSignatures = new Set<string>();
  const unique: Track[] = [];
  const removedIds: string[] = [];

  for (const track of tracks) {
    const streamKey =
      track.streamId && !track.streamId.startsWith('local:') ? track.streamId.trim() : '';
    const titleNorm = normalizeMusicText(track.title);
    const artistNorm = normalizeMusicText(track.artist);
    const sigKey = titleNorm ? `${titleNorm}::${artistNorm}` : '';

    if ((streamKey && seenStreams.has(streamKey)) || (sigKey && seenSignatures.has(sigKey))) {
      removedIds.push(track.id);
      continue;
    }
    if (streamKey) seenStreams.add(streamKey);
    if (sigKey) seenSignatures.add(sigKey);
    unique.push(track);
  }

  return { unique, removedIds };
}

export function formatPlaylistSetlist(playlistName: string, tracks: readonly Track[]): string {
  const fmtClock = (totalSec: number): string => {
    const s = Math.max(0, Math.round(totalSec));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    return hrs > 0
      ? `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  let cursorSec = 0;
  const lines = [`🎧 ${playlistName} (${tracks.length} tracks)`];
  tracks.forEach((tr, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const stamp = fmtClock(cursorSec);
    const bpm = Math.round(tr.bpm || 120);
    lines.push(`${stamp}  ${num}. ${tr.artist} — ${tr.title} [${bpm} BPM • ${tr.camelotKey}]`);
    cursorSec += Math.max(0, tr.duration || 180);
  });
  return lines.join('\n');
}
