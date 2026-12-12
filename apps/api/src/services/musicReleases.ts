import { normalizeMusicText, type HotMusicTrack, type MusicReleasePeriod, type MusicReleaseRegion, type MusicReleases, type Track } from '@auramix/shared';
import { searchStandardYouTube } from './youtube.js';
import { fetchMusicChart, youtubeCharts } from './youtubeCharts.js';

const day = 86_400_000;
const maxChartRank = 25;
const freshness = 5 * 60_000;
const notASingle = /\b(?:nonstop|playlist|megamix|mashup|medley|lk|compilation|reaction|karaoke|trailer|teaser|reupload|re-upload|remastered|fanmade|fan-made|fan edit|cover|interview|music news|audio jukebox|ai movie|ai girl group|ai generated|ai-generated)\b|\b\d+\s+(?:min(?:ute)?s?|hours?)\s+ago\b|liên khúc|tổng hợp|bảng xếp hạng|nhạc lộn xộn/i;
const officialVideo = /\b(?:mv|m\/v|music video|official (?:full )?video|performance (?:music )?video)\b/i;
const officialSong = /\b(?:official audio|audio official|visuali[sz]er|lyrics?|live performance)\b|\[performance\]/i;
const vietnameseText = /[ăâđêôơưấầẩẫậắằẳẵặếềểễệốồổỗộớờởỡợứừửữựảạẻẽẹỉịỏọủũụỷỵ]|(?:^|[^\p{L}])(?:phép|yêu|nhạc|bài|mãi|ngày|cùng|nào)(?!\p{L})/iu;
const musicQueries = {
  vn: ['nhạc Việt V-pop official MV', 'MV mới nhạc trẻ Việt Nam', 'nhạc trẻ mới official lyrics', 'nhạc Việt ca sĩ MV mới ca khúc', 'V-pop official audio visualizer nhạc Việt'],
  global: ['official music video new single', 'K-pop official MV', 'official audio new music', 'pop new single official music video'],
};

function isRecentUpload(track: Track, now: number, period: MusicReleasePeriod): boolean {
  const published = Date.parse(track.publishedAt ?? '');
  return Number.isFinite(published) && published <= now && now - published < (period === 'week' ? 7 : 30) * day;
}

function isSingle(track: Track): boolean {
  return track.duration >= 55 && track.duration <= 540 && !notASingle.test(track.title);
}

export function newestSingleUploads(tracks: Track[], limit: number): Track[] {
  const now = Date.now();
  const unique = new Map<string, Track>();
  for (const track of tracks) {
    if (!isRecentUpload(track, now, 'week') || !isSingle(track)) continue;
    if (!unique.has(track.streamId)) unique.set(track.streamId, track);
  }
  return [...unique.values()].sort((a, b) => Date.parse(b.publishedAt!) - Date.parse(a.publishedAt!)).slice(0, limit);
}

function averageDailyViews(track: Track, now: number): number {
  const ageInDays = (now - Date.parse(track.publishedAt ?? '')) / day;
  // YouTube's relative dates round down. Count the full day for a conservative estimate.
  return (track.viewCount ?? 0) / Math.max(1, Math.floor(ageInDays) + 1);
}

export function qualifiesByViews(track: Track, region: MusicReleaseRegion, now: number): boolean {
  const [minViews, minDaily] = region === 'vn' ? [100_000, 50_000] : [350_000, 125_000];
  return (track.viewCount ?? 0) >= minViews && averageDailyViews(track, now) >= minDaily;
}

function releaseKey(track: Track): string {
  return normalizeMusicText(track.title)
    .replace(/\b(?:official music video|official audio|official mv|official video|official visualizer)\b/g, '')
    .trim();
}

function uniqueTracks(tracks: HotMusicTrack[], exclude: HotMusicTrack[] = []): HotMusicTrack[] {
  const ids = new Set(exclude.map((track) => track.streamId));
  const titles = new Set(exclude.map(releaseKey));
  return tracks.filter((track) => {
    const title = releaseKey(track);
    if (ids.has(track.streamId) || titles.has(title)) return false;
    ids.add(track.streamId);
    titles.add(title);
    return true;
  });
}

async function searchRecent(query: string, period: MusicReleasePeriod, region: MusicReleaseRegion) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      searchStandardYouTube(query, 24, period, region === 'global' ? 'popularity' : undefined),
      new Promise<Track[]>((resolve) => { timer = setTimeout(() => resolve([]), 6500); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const cache = new Map<string, MusicReleases>();
const pending = new Map<string, Promise<MusicReleases>>();

async function buildReleases(region: MusicReleaseRegion, period: MusicReleasePeriod, refresh: boolean): Promise<MusicReleases> {
  const sources = youtubeCharts[region];
  async function chartTracks(source: typeof sources.songs): Promise<HotMusicTrack[] | null> {
    try {
      const { tracks, positions } = await fetchMusicChart(source, refresh);
      return tracks.flatMap((track, index): HotMusicTrack[] => {
        const rank = positions[index];
        return rank !== undefined && rank <= maxChartRank && isSingle(track)
          ? [{ ...track, popularity: { kind: 'chart', rank, url: source.url, frequency: source.frequency } }] : [];
      });
    } catch {
      return null;
    }
  }

  const [chartSongs, dailyVideos, weeklyVideos, searches] = await Promise.all([
    chartTracks(sources.songs), chartTracks(sources.dailyVideos), chartTracks(sources.videos),
    Promise.all(musicQueries[region].map((query) => searchRecent(query, period, region))),
  ]);
  const now = Date.now();
  const official = [...(chartSongs ?? []), ...(dailyVideos ?? []), ...(weeklyVideos ?? [])];
  const knownArtists = new Set(official.map((track) => normalizeMusicText(track.artist)));
  const visibleSearch = searches.flat().filter((track) =>
    isSingle(track) && isRecentUpload(track, now, period) && qualifiesByViews(track, region, now) &&
    (region === 'global' || vietnameseText.test(`${track.title} ${track.artist}`) || knownArtists.has(normalizeMusicText(track.artist))));
  const viewed: HotMusicTrack[] = visibleSearch
    .sort((a, b) => averageDailyViews(b, now) - averageDailyViews(a, now) || b.viewCount! - a.viewCount!)
    .map((track) => ({ ...track, popularity: { kind: 'views', views: track.viewCount! } }));

  if (!chartSongs && !dailyVideos && !weeklyVideos && !viewed.length) throw new Error('Popularity data unavailable');

  const recent = (track: Track) => isRecentUpload(track, now, period);
  const videoPool = uniqueTracks([...(dailyVideos ?? []), ...(weeklyVideos ?? []), ...viewed.filter((track) => officialVideo.test(track.title))]
    .filter((track) => recent(track) && !officialSong.test(track.title)));
  const songs = uniqueTracks([...(chartSongs ?? []).filter(recent), ...viewed.filter((track) => officialSong.test(track.title))], videoPool).slice(0, 18);
  const videos = videoPool.slice(0, 18);
  const stations = uniqueTracks(official, [...songs, ...videos]).slice(0, 24);
  return { period, region, checkedAt: now, songs, videos, stations };
}

export function loadMusicReleases(region: MusicReleaseRegion, period: MusicReleasePeriod, refresh = false): Promise<MusicReleases> {
  const key = `${region}:${period}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.checkedAt < (refresh ? 30_000 : freshness)) {
    return Promise.resolve(cached);
  }
  const active = pending.get(key);
  if (active) return active;
  const request = buildReleases(region, period, refresh).then((data) => {
    cache.set(key, data);
    return data;
  }).finally(() => { pending.delete(key); });
  pending.set(key, request);
  return request;
}
