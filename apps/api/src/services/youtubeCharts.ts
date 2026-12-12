import { getYouTubePlaylistTracks } from './youtube.js';

type Chart = {
  id: string;
  platform: 'ytm' | 'youtube';
  url: string;
  frequency: 'daily' | 'weekly';
};

function chart(id: string, type: 'TopSongs' | 'TopVideos', region: string, frequency: Chart['frequency'] = 'weekly'): Chart {
  return {
    id, platform: type === 'TopSongs' ? 'ytm' : 'youtube', frequency,
    url: `https://charts.youtube.com/charts/${type}/${region}/${frequency}`,
  };
}

export const youtubeCharts = {
  vn: {
    songs: chart('PL4fGSI1pDJn4bRKr6tjRWaGlqRg_zY_is', 'TopSongs', 'vn'),
    videos: chart('PL4fGSI1pDJn4FPCRZtojwqQro5GPY6cuV', 'TopVideos', 'vn'),
    dailyVideos: chart('PL4fGSI1pDJn57DkisEwlIpcs9FAt5yudJ', 'TopVideos', 'vn', 'daily'),
  },
  global: {
    songs: chart('PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i', 'TopSongs', 'global'),
    videos: chart('PL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM', 'TopVideos', 'global'),
    dailyVideos: chart('PL4fGSI1pDJn6t3TXLGiiJdD-sZbrG3tG0', 'TopVideos', 'global', 'daily'),
  },
};

type Playlist = Awaited<ReturnType<typeof getYouTubePlaylistTracks>>;
const cache = new Map<string, { expires: number; playlist: Playlist }>();
const pending = new Map<string, Promise<Playlist>>();

export function fetchMusicChart(source: Chart, refresh = false): Promise<Playlist> {
  const cached = cache.get(source.id);
  if (cached && !refresh && cached.expires > Date.now()) return Promise.resolve(cached.playlist);
  const active = pending.get(source.id);
  if (active) return active;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('YouTube Charts timed out')), 6500);
  });
  const request = Promise.race([getYouTubePlaylistTracks(source.id, source.platform), timeout]).then((playlist) => {
    if (playlist.subtitle !== 'YouTube Music Global Charts' || playlist.tracks.length < 6) throw new Error('Chart unavailable');
    cache.set(source.id, { expires: Date.now() + 5 * 60_000, playlist });
    return playlist;
  }).finally(() => {
    clearTimeout(timer);
    pending.delete(source.id);
  });
  pending.set(source.id, request);
  return request;
}
