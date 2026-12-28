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

export interface ParsedTracklistEntry {
  query: string;
  artist?: string;
  title: string;
  durationSec?: number;
}

/**
 * Formats an AuraMix playlist into a standards-compliant UTF-8 `.m3u8` file
 * compatible with Rekordbox, VirtualDJ, Serato, VLC, foobar2000, and AuraMix re-import.
 */
export function formatPlaylistM3u8(playlistName: string, tracks: readonly Track[]): string {
  const safeName = playlistName.replace(/[\r\n]+/g, ' ').trim() || 'AuraMix Set';
  const lines: string[] = ['#EXTM3U', `#PLAYLIST:${safeName}`];

  for (const tr of tracks) {
    const dur = Math.max(0, Math.round(tr.duration || 0));
    const artist = (tr.artist || 'Unknown Artist').replace(/[\r\n]+/g, ' ').trim();
    const title = (tr.title || 'Untitled').replace(/[\r\n]+/g, ' ').trim();
    const bpm = Math.round(tr.bpm || 120);
    lines.push(`#AURAMIX:bpm=${bpm};key=${tr.camelotKey};source=${tr.source};id=${tr.id}`);
    lines.push(`#EXTINF:${dur},${artist} - ${title}`);
    if (/^[A-Za-z0-9_-]{11}$/.test(tr.streamId)) {
      lines.push(`https://music.youtube.com/watch?v=${tr.streamId}`);
    } else if (tr.streamId.startsWith('tt:')) {
      lines.push(`https://www.tiktok.com/@auramix/video/${tr.streamId.slice(3)}`);
    } else if (tr.id.startsWith('sp:')) {
      const spId = tr.id.slice(3).split(/[:#]/)[0];
      lines.push(`https://open.spotify.com/track/${spId}`);
    } else {
      lines.push(`${artist} - ${title}.m4a`);
    }
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Parses `.m3u` / `.m3u8` playlists, YouTube comment timestamped DJ setlists
 * (`00:00 Artist - Title [124 BPM • 8A]`), numbered tracklists (`01. Artist — Song`),
 * or plain `Artist - Title` lines into clean search queries (up to 60 items).
 */
export function parseTracklistText(rawText: string, maxItems = 60): ParsedTracklistEntry[] {
  const entries: ParsedTracklistEntry[] = [];
  const seen = new Set<string>();
  const lines = rawText.split(/\r?\n/);

  let pendingExtInfHandled = false;

  const pushEntry = (rawDisplay: string, durationSec?: number) => {
    if (entries.length >= maxItems) return;
    let cleaned = rawDisplay
      .replace(/^\uFEFF/, '')
      .trim();

    // Strip leading bullet / emoji / index / timestamp tokens repeatedly
    for (let pass = 0; pass < 3; pass++) {
      const next = cleaned
        .replace(/^(?:[-*•🎧🎵🎶►▶]+\s*)/u, '')
        .replace(/^\[?\d{1,2}:\d{2}(?::\d{2})?\]?(?:\s*[-–—|]\s*|\s+)/, '')
        .replace(/^\(?\d{1,3}\)?[.)\-:]\s+/, '')
        .trim();
      if (next === cleaned) break;
      cleaned = next;
    }

    // Strip trailing [124 BPM • 8A] or trailing (03:45) / [03:45] timestamps
    cleaned = cleaned
      .replace(/\s*\[\d{2,3}\s*BPM[^\]]*\]\s*$/i, '')
      .replace(/\s*[-–—|]?\s*(?:\[\d{1,2}:\d{2}(?::\d{2})?\]|\(\d{1,2}:\d{2}(?::\d{2})?\)|\d{1,2}:\d{2}(?::\d{2})?)\s*$/, '')
      .replace(/\.(?:mp3|m4a|flac|wav|ogg|opus|aac|webm)$/i, '')
      .trim();

    if (!cleaned || cleaned.length < 2) return;
    if (/^https?:\/\//i.test(cleaned)) return;
    if (/^(?:tracklist|setlist|playlist)\b/i.test(cleaned) && !/[-–—]/.test(cleaned)) return;
    if (/\(\d+\s*(?:tracks?|songs?|bài(?:\s+hát)?)\)\s*$/i.test(cleaned) && !/\s+(?:—|–|-|\|)\s+/.test(cleaned)) {
      return;
    }

    const sepMatch = /^(.+?)\s+(?:—|–|-|\|)\s+(.+)$/.exec(cleaned);
    let artist: string | undefined;
    let title = cleaned;
    if (sepMatch && sepMatch[1] && sepMatch[2]) {
      artist = sepMatch[1].trim();
      title = sepMatch[2].trim();
    }

    const query = artist ? `${artist} ${title}` : title;
    const dedupeKey = normalizeMusicText(query);
    if (!dedupeKey || seen.has(dedupeKey)) return;
    seen.add(dedupeKey);

    entries.push({
      query: query.slice(0, 180),
      ...(artist ? { artist: artist.slice(0, 120) } : {}),
      title: title.slice(0, 140),
      ...(durationSec && durationSec > 0 ? { durationSec } : {}),
    });
  };

  for (const rawLine of lines) {
    if (entries.length >= maxItems) break;
    const trimmed = rawLine.trim().replace(/^\uFEFF/, '');
    if (!trimmed) continue;

    if (trimmed.toUpperCase().startsWith('#EXTINF:')) {
      const rest = trimmed.slice(8);
      const commaIdx = rest.indexOf(',');
      if (commaIdx >= 0) {
        const dur = Number.parseInt(rest.slice(0, commaIdx).trim(), 10);
        const label = rest.slice(commaIdx + 1).trim();
        pushEntry(label, Number.isFinite(dur) && dur > 0 ? dur : undefined);
        pendingExtInfHandled = true;
      }
      continue;
    }

    if (trimmed.startsWith('#')) {
      continue;
    }

    if (pendingExtInfHandled) {
      // Skip the file path / URL line immediately following an #EXTINF metadata line
      pendingExtInfHandled = false;
      continue;
    }

    // If line is a local filename path without #EXTINF, extract basename
    if (/[/\\]/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
      const base = trimmed.split(/[/\\]/).pop() ?? trimmed;
      pushEntry(base);
      continue;
    }

    pushEntry(trimmed);
  }

  return entries;
}

/**
 * Computes an outlier-resistant BPM (50..220) from >= 3 rhythmic tap timestamps in milliseconds.
 */
export function computeTapTempoBpm(tapTimestampsMs: readonly number[]): number | null {
  if (tapTimestampsMs.length < 3) return null;
  const intervals: number[] = [];
  for (let i = 1; i < tapTimestampsMs.length; i++) {
    const dt = (tapTimestampsMs[i] ?? 0) - (tapTimestampsMs[i - 1] ?? 0);
    if (dt >= 250 && dt <= 2400) {
      intervals.push(dt);
    }
  }
  if (intervals.length < 2) return null;
  const sorted = [...intervals].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianMs =
    sorted.length % 2 === 1
      ? (sorted[mid] ?? 500)
      : ((sorted[mid - 1] ?? 500) + (sorted[mid] ?? 500)) / 2;
  // Filter intervals within ±25% of median for tight average
  const inliers = intervals.filter((dt) => Math.abs(dt - medianMs) <= medianMs * 0.25);
  const avgMs =
    (inliers.length > 0 ? inliers : intervals).reduce((sum, v) => sum + v, 0) /
    Math.max(1, (inliers.length > 0 ? inliers : intervals).length);
  const bpm = Math.round((60_000 / avgMs) * 10) / 10;
  return Math.max(50, Math.min(220, Math.round(bpm)));
}
