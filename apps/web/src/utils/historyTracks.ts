import type { PlayHistoryEntry, Track, TrackSource } from '@auramix/shared';

export function findHistoryTrack(entry: PlayHistoryEntry, knownTracks: ReadonlyMap<string, Track>): Track | undefined {
  const known = knownTracks.get(entry.trackId);
  if (known) return known;

  const video = /^(ytm|yt):([A-Za-z0-9_-]{11})$/.exec(entry.trackId);
  const tiktok = /^tiktok:(\d{8,26})$/.exec(entry.trackId);
  let streamId: string;
  let source: TrackSource;
  if (video) {
    streamId = video[2]!;
    source = video[1] === 'ytm' ? 'ytm' : 'youtube';
  } else if (tiktok) {
    streamId = `tt:${tiktok[1]}`;
    source = 'tiktok';
  } else if (/^sp:[A-Za-z0-9]{22}$/.test(entry.trackId) || entry.trackId.startsWith('demo:')) {
    streamId = entry.trackId;
    source = entry.trackId.startsWith('demo:') ? 'demo' : 'spotify';
  } else {
    return;
  }
  return {
    id: entry.trackId, streamId, source, title: entry.title, artist: entry.artist,
    album: entry.album, coverUrl: entry.coverUrl, bpm: entry.bpm, camelotKey: entry.camelotKey,
    duration: 0, addedAt: entry.playedAt,
  };
}
