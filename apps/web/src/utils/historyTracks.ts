import type { PlayHistoryEntry, Playlist, Track, TrackSource } from '@auramix/shared';

export function buildKnownTrackMap(
  playlists: readonly Playlist[],
  favorites: readonly Track[] = [],
  extras: ReadonlyArray<Track | null | undefined> = []
): Map<string, Track> {
  const map = new Map<string, Track>();
  const register = (track: Track | null | undefined) => {
    if (!track) return;
    if (!map.has(track.id)) map.set(track.id, track);
    if (track.originalTrackId && !map.has(track.originalTrackId)) {
      map.set(track.originalTrackId, track);
    }
  };
  for (const playlist of playlists) {
    for (const track of playlist.tracks) register(track);
  }
  for (const track of favorites) register(track);
  for (const track of extras) register(track);
  return map;
}

export function findHistoryTrack(entry: PlayHistoryEntry, knownTracks: ReadonlyMap<string, Track>): Track | undefined {
  const known = knownTracks.get(entry.trackId);
  if (known) return known;

  const baseId = entry.trackId.split(/[#]/)[0] ?? entry.trackId;
  const knownBase = knownTracks.get(baseId);
  if (knownBase) return knownBase;

  const video = /^(ytm|yt):([A-Za-z0-9_-]{11})(?:[:#].+)?$/.exec(entry.trackId);
  const rawYtId = /^[A-Za-z0-9_-]{11}$/.exec(baseId);
  const tiktok = /^(?:tiktok|tt):(\d{8,26})(?:[:#].+)?$/.exec(entry.trackId);
  let streamId: string;
  let source: TrackSource;
  if (video) {
    streamId = video[2]!;
    source = video[1] === 'ytm' ? 'ytm' : 'youtube';
  } else if (rawYtId) {
    streamId = rawYtId[0]!;
    source = 'ytm';
  } else if (tiktok) {
    streamId = `tt:${tiktok[1]}`;
    source = 'tiktok';
  } else if (/^sp:[A-Za-z0-9]{22}(?:[:#].+)?$/.test(entry.trackId) || entry.trackId.startsWith('demo:')) {
    streamId = baseId;
    source = entry.trackId.startsWith('demo:') ? 'demo' : 'spotify';
  } else {
    return;
  }
  return {
    id: baseId, streamId, source, title: entry.title, artist: entry.artist,
    album: entry.album, coverUrl: entry.coverUrl, bpm: entry.bpm || 120, camelotKey: entry.camelotKey || '8A',
    duration: 0, addedAt: entry.playedAt,
  };
}
