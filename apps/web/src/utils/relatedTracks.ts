import type { Track } from '@auramix/shared';

export function hasYouTubeStream(track: Pick<Track, 'streamId'>): boolean {
  return /^[A-Za-z0-9_-]{11}$/.test(track.streamId);
}

export async function fetchRelatedTracks(seed: Pick<Track, 'streamId' | 'title' | 'artist'>, signal: AbortSignal, exclude: string[] = []): Promise<Track[]> {
  const query = new URLSearchParams({
    videoId: hasYouTubeStream(seed) ? seed.streamId : '',
    title: seed.title.slice(0, 160),
    artist: seed.artist.slice(0, 160),
    exclude: [seed.streamId, ...exclude].slice(0, 48).join(','),
  });
  const response = await fetch(`/api/trending/radio?${query}`, { signal });
  if (!response.ok) throw new Error('Could not load related tracks');
  const data = await response.json() as { tracks: Track[] };
  return data.tracks;
}

export function youtubeWideCover(track: Pick<Track, 'streamId' | 'coverUrl'>): string {
  return hasYouTubeStream(track)
    ? `/api/cover?url=${encodeURIComponent(`https://i.ytimg.com/vi/${track.streamId}/mqdefault.jpg`)}`
    : track.coverUrl;
}
