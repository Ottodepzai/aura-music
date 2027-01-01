import {
  matchMoodStyle,
  MOOD_CHIPS,
  normalizeMusicText,
  type CommunityPlaylistSummary,
  type HotMusicTrack,
  type MoodChip,
  type MusicReleasePeriod,
  type MusicReleaseRegion,
  type MusicReleases,
  type Track,
  type TrendingCategory,
  type TrendingFeedResponse,
} from '@auramix/shared';
import {
  getRelatedRadioTracks,
  getYouTubePlaylistTracks,
  isValidYouTubeVideoId,
  searchStandardYouTube,
  searchYouTubeMusic,
  searchYouTubeMusicPlaylists,
  wrapCoverProxy,
} from './innertube';
import { getCachedAnalysis } from './storage';

// ---------- Shared helpers ----------

export function ensureSquareCover(coverUrl: string): string {
  if (coverUrl.startsWith('/api/cover?') && !coverUrl.includes('square=1')) return coverUrl + '&square=1';
  return coverUrl;
}

export async function within<T>(work: Promise<T>, fallback: T, ms = 9000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- YouTube Music charts ----------

interface Chart {
  id: string;
  platform: 'ytm' | 'youtube';
  url: string;
  frequency: 'daily' | 'weekly';
}

function chart(id: string, type: 'TopSongs' | 'TopVideos', region: string, frequency: Chart['frequency'] = 'weekly'): Chart {
  return {
    id,
    platform: type === 'TopSongs' ? 'ytm' : 'youtube',
    frequency,
    url: `https://charts.youtube.com/charts/${type}/${region}/${frequency}`,
  };
}

const youtubeCharts = {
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

type ChartPlaylist = Awaited<ReturnType<typeof getYouTubePlaylistTracks>>;
const chartCache = new Map<string, { expires: number; playlist: ChartPlaylist }>();
const chartPending = new Map<string, Promise<ChartPlaylist>>();

function fetchMusicChart(source: Chart, refresh = false): Promise<ChartPlaylist> {
  const cached = chartCache.get(source.id);
  if (cached && !refresh && cached.expires > Date.now()) return Promise.resolve(cached.playlist);
  const active = chartPending.get(source.id);
  if (active) return active;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('YouTube Charts timed out')), 12000);
  });
  const request = Promise.race([getYouTubePlaylistTracks(source.id, source.platform), timeout])
    .then((playlist) => {
      // The subtitle is localized by hl/gl (e.g. Vietnamese on the iOS bundle), so only
      // require the playlist to actually contain a chart-sized set of tracks.
      if (playlist.tracks.length < 6) {
        throw new Error('Chart unavailable');
      }
      chartCache.set(source.id, { expires: Date.now() + 5 * 60_000, playlist });
      return playlist;
    })
    .finally(() => {
      clearTimeout(timer);
      chartPending.delete(source.id);
    });
  chartPending.set(source.id, request);
  return request;
}

// ---------- Releases / new music ----------

const day = 86_400_000;
const maxChartRank = 25;
const releasesFreshness = 5 * 60_000;
const notASingle =
  /\b(?:nonstop|playlist|megamix|mashup|medley|lk|compilation|reaction|karaoke|trailer|teaser|reupload|re-upload|remastered|fanmade|fan-made|fan edit|cover|interview|music news|audio jukebox|ai movie|ai girl group|ai generated|ai-generated)\b|\b\d+\s+(?:min(?:ute)?s?|hours?)\s+ago\b|liên khúc|tổng hợp|bảng xếp hạng|nhạc lộn xộn/i;
const officialVideo = /\b(?:mv|m\/v|music video|official (?:full )?video|performance (?:music )?video)\b/i;
const officialSong = /\b(?:official audio|audio official|visuali[sz]er|lyrics?|live performance)\b|\[performance\]/i;
const vietnameseText =
  /[ăâđêôơưấầẩẫậắằẳẵặếềểễệốồổỗộớờởỡợứừửữựảạẻẽẹỉịỏọủũụỷỵ]|(?:^|[^\p{L}])(?:phép|yêu|nhạc|bài|mãi|ngày|cùng|nào)(?!\p{L})/iu;
const releaseMusicQueries: Record<MusicReleaseRegion, string[]> = {
  vn: [
    'nhạc Việt V-pop official MV',
    'MV mới nhạc trẻ Việt Nam',
    'nhạc trẻ mới official lyrics',
    'nhạc Việt ca sĩ MV mới ca khúc',
    'V-pop official audio visualizer nhạc Việt',
  ],
  global: [
    'official music video new single',
    'K-pop official MV',
    'official audio new music',
    'pop new single official music video',
  ],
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

function searchRecent(query: string, period: MusicReleasePeriod, region: MusicReleaseRegion): Promise<Track[]> {
  return within(
    searchStandardYouTube(query, 24, period, region === 'global' ? 'popularity' : undefined),
    [],
    10000
  );
}

const releasesCache = new Map<string, MusicReleases>();
const releasesPending = new Map<string, Promise<MusicReleases>>();

async function buildReleases(
  region: MusicReleaseRegion,
  period: MusicReleasePeriod,
  refresh: boolean
): Promise<MusicReleases> {
  const sources = youtubeCharts[region];
  async function chartTracks(source: Chart): Promise<HotMusicTrack[] | null> {
    try {
      const { tracks, positions } = await fetchMusicChart(source, refresh);
      return tracks.flatMap((track, index): HotMusicTrack[] => {
        const rank = positions[index];
        return rank !== undefined && rank <= maxChartRank && isSingle(track)
          ? [{ ...track, popularity: { kind: 'chart', rank, url: source.url, frequency: source.frequency } }]
          : [];
      });
    } catch {
      return null;
    }
  }

  const [chartSongs, dailyVideos, weeklyVideos, searches] = await Promise.all([
    chartTracks(sources.songs),
    chartTracks(sources.dailyVideos),
    chartTracks(sources.videos),
    Promise.all(releaseMusicQueries[region].map((query) => searchRecent(query, period, region))),
  ]);
  const now = Date.now();
  const official = [...(chartSongs ?? []), ...(dailyVideos ?? []), ...(weeklyVideos ?? [])];
  const knownArtists = new Set(official.map((track) => normalizeMusicText(track.artist)));
  const visibleSearch = searches
    .flat()
    .filter(
      (track) =>
        isSingle(track) &&
        isRecentUpload(track, now, period) &&
        qualifiesByViews(track, region, now) &&
        (region === 'global' ||
          vietnameseText.test(`${track.title} ${track.artist}`) ||
          knownArtists.has(normalizeMusicText(track.artist)))
    );
  const viewed: HotMusicTrack[] = visibleSearch
    .sort((a, b) => averageDailyViews(b, now) - averageDailyViews(a, now) || b.viewCount! - a.viewCount!)
    .map((track) => ({ ...track, popularity: { kind: 'views', views: track.viewCount! } }));

  if (!chartSongs && !dailyVideos && !weeklyVideos && !viewed.length) throw new Error('Popularity data unavailable');

  const recent = (track: Track) => isRecentUpload(track, now, period);
  const videoPool = uniqueTracks(
    [...(dailyVideos ?? []), ...(weeklyVideos ?? []), ...viewed.filter((track) => officialVideo.test(track.title))].filter(
      (track) => recent(track) && !officialSong.test(track.title)
    )
  );
  const songs = uniqueTracks(
    [...(chartSongs ?? []).filter(recent), ...viewed.filter((track) => officialSong.test(track.title))],
    videoPool
  ).slice(0, 18);
  const videos = videoPool.slice(0, 18);
  const stations = uniqueTracks(official, [...songs, ...videos]).slice(0, 24);
  return { period, region, checkedAt: now, songs, videos, stations };
}

export function loadMusicReleases(
  region: MusicReleaseRegion,
  period: MusicReleasePeriod,
  refresh = false
): Promise<MusicReleases> {
  const key = `${region}:${period}`;
  const cached = releasesCache.get(key);
  if (cached && Date.now() - cached.checkedAt < (refresh ? 30_000 : releasesFreshness)) {
    return Promise.resolve(cached);
  }
  const active = releasesPending.get(key);
  if (active) return active;
  const request = buildReleases(region, period, refresh)
    .then((data) => {
      releasesCache.set(key, data);
      return data;
    })
    .finally(() => {
      releasesPending.delete(key);
    });
  releasesPending.set(key, request);
  return request;
}

// ---------- Trending feed ----------

const chartPlaylists = {
  vn: youtubeCharts.vn.songs,
  global: youtubeCharts.global.songs,
  youtube: youtubeCharts.global.videos,
} as const;

const categoryQueries: Record<TrendingCategory, { songs: string[]; playlists: string[] }> = {
  vn: {
    songs: ['vpop mới nhất thịnh hành', 'nhạc trẻ việt nam hot hiện nay', 'vietnam top hits official audio'],
    playlists: ['V-Pop Top Hits nhạc trẻ Việt Nam playlist mới', 'nhạc Việt đang thịnh hành playlist'],
  },
  global: {
    songs: ['global top hits trending songs', 'new global pop hits official audio', 'viral international top hits'],
    playlists: ['Top Songs Global playlists YouTube Music', 'global trending pop music playlist'],
  },
  tiktok: {
    songs: ['nhạc TikTok remix official audio', 'viral tiktok songs official audio sped up', 'nhạc trẻ TikTok remix bản full'],
    playlists: ['playlist nhạc TikTok Việt Nam hot trend mới nhất', 'viral TikTok songs playlist this month'],
  },
  youtube: {
    songs: ['trending music video global top hits official MV', 'trending latest music video world', 'top music videos international'],
    playlists: ['official top music videos YouTube Music playlist', 'new music videos global playlist'],
  },
  remix: {
    songs: ['vinahouse remix hot tiktok', 'mashup remix việt', 'dance house trending remix'],
    playlists: ['nhạc remix tiktok triệu view playlist', 'nonstop dj club house mix playlist'],
  },
  chill: {
    songs: ['nhạc lofi chill việt', 'indie việt chill', 'lofi acoustic soft chill music'],
    playlists: ['lofi việt chill học bài mưa đêm playlist', 'acoustic ballad việt nhẹ nhàng playlist'],
  },
};

export const TRENDING_CATEGORIES: TrendingCategory[] = ['vn', 'global', 'tiktok', 'youtube', 'remix', 'chill'];

const feedCache = new Map<TrendingCategory, { expiresAt: number; data: TrendingFeedResponse }>();
const pendingFeeds = new Map<TrendingCategory, Promise<TrendingFeedResponse>>();

async function searchCommunityPlaylists(queries: string[]): Promise<CommunityPlaylistSummary[]> {
  const lists = await Promise.all(queries.map((query) => within(searchYouTubeMusicPlaylists(query, 9), [])));
  const results = new Map<string, CommunityPlaylistSummary>();
  for (const items of lists) {
    for (const item of items.slice(0, 9)) {
      if (results.has(item.playlistId)) continue;
      const author = item.author || 'YouTube';
      results.set(item.playlistId, {
        id: `comm:${item.playlistId}`,
        playlistId: item.playlistId,
        title: item.title,
        author,
        statsLabel: item.count ? `${author} · ${item.count}` : author,
        coverUrls: [ensureSquareCover(wrapCoverProxy(item.coverUrl, item.title))],
        sourceUrl: `https://www.youtube.com/playlist?list=${item.playlistId}`,
      });
    }
  }
  return [...results.values()];
}

async function loadTrendingFeed(category: TrendingCategory): Promise<TrendingFeedResponse> {
  const config = categoryQueries[category];
  const chart = category === 'vn' || category === 'global' || category === 'youtube' ? chartPlaylists[category] : null;
  const playlistsTask = within(searchCommunityPlaylists(config.playlists), []);
  const curated = chart ? await fetchMusicChart(chart).catch(() => null) : null;
  const chartTracks = curated?.tracks.map((track, index) => ({ ...track, chartRank: curated.positions[index] })) ?? [];
  const chartReady = Boolean(chart && curated && chartTracks.length >= 6);
  let tracks: TrendingFeedResponse['tracks'];
  if (chartReady) {
    tracks = chartTracks;
  } else if (category === 'tiktok') {
    const groups = await Promise.all(config.songs.map((query) => within(searchStandardYouTube(query, 26, 'week'), [])));
    const now = Date.now();
    tracks = newestSingleUploads(
      groups
        .flat()
        .filter((track) => /tiktok|douyin|tóp tóp/i.test(track.title) && qualifiesByViews(track, 'vn', now)),
      30
    ).sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0));
  } else {
    const search = category === 'youtube' ? searchStandardYouTube : searchYouTubeMusic;
    const groups = await Promise.all(config.songs.map((query) => within(search(query, 18), [])));
    tracks = groups.flat();
  }
  const uniqueTracks = new Map<string, TrendingFeedResponse['tracks'][number]>();
  for (const track of tracks) {
    if (!isValidYouTubeVideoId(track.streamId) || uniqueTracks.has(track.streamId) || (!chartReady && track.duration > 600)) {
      continue;
    }
    uniqueTracks.set(track.streamId, { ...track, coverUrl: ensureSquareCover(track.coverUrl) });
    if (uniqueTracks.size >= (chartReady ? 50 : 42)) break;
  }

  const communityPlaylists = await playlistsTask;
  if (chartReady && chart && curated) {
    const id = chart.id;
    const suggested = communityPlaylists.filter((playlist) => playlist.playlistId !== id);
    communityPlaylists.splice(
      0,
      communityPlaylists.length,
      {
        id: `comm:${id}`,
        playlistId: id,
        title: curated.title,
        author: curated.subtitle,
        statsLabel: curated.subtitle,
        coverUrls: [ensureSquareCover(curated.coverUrl)],
        sourceUrl: `https://www.youtube.com/playlist?list=${id}`,
      },
      ...suggested
    );
  }
  return {
    category,
    source: chartReady && chart ? { kind: 'chart', url: chart.url } : { kind: 'suggestions' },
    updatedAt: Date.now(),
    tracks: [...uniqueTracks.values()],
    communityPlaylists,
  };
}

export async function loadTrending(category: TrendingCategory, refresh = false): Promise<TrendingFeedResponse> {
  const cached = feedCache.get(category);
  if (!refresh && cached && cached.expiresAt > Date.now()) return cached.data;
  let pending = pendingFeeds.get(category);
  if (!pending) {
    pending = loadTrendingFeed(category)
      .then((data) => {
        if (data.tracks.length || data.communityPlaylists.length) {
          feedCache.set(category, {
            data,
            expiresAt: Date.now() + (data.source.kind === 'chart' ? 20 : 5) * 60_000,
          });
        }
        return data;
      })
      .finally(() => pendingFeeds.delete(category));
    pendingFeeds.set(category, pending);
  }
  return pending;
}

// ---------- Mood mixes ----------

const moodQueries: Record<MoodChip, [string, string]> = {
  Relax: ['lofi chillhop mellow beats instrumental', 'chill acoustic relaxing instrumental guitar'],
  Sleep: ['soft piano deep sleep gentle piano music', 'ambient deep sleep soundscape soft music'],
  Energize: ['upbeat electronic dance house energy music', 'dance pop upbeat workout music'],
  Sad: ['nhạc buồn ballad thất tình nhạc trẻ', 'sad songs heartbreak acoustic ballad'],
  Romance: ['tình ca acoustic', 'acoustic love songs'],
  'Feel Good': ['feel good upbeat pop happy music', 'upbeat funk soul feel good songs'],
  Workout: ['workout dance music gym house', 'running music cardio electronic edm'],
  Party: ['house party dance music club mix', 'vinahouse dance remix party'],
  Commute: ['city pop essentials', 'indie pop essentials'],
  Focus: ['lofi study beats focus music instrumental', 'instrumental piano study focus music'],
};
const moodPlaylists: Partial<Record<MoodChip, { id: string; title: string }>> = {
  Commute: { id: 'PLtYOherj5A74XQJjDqVJ1A64ek3eG8AuR', title: 'City Pop Essentials' },
  Romance: { id: 'PLbMsPBl-6e0k', title: 'Tất cả ca khúc – Tình ca Acoustic' },
};
const moodCache = new Map<MoodChip, { expires: number; tracks: Track[] }>();
const pendingMoods = new Map<MoodChip, Promise<Track[]>>();

export function isMoodChip(value: string): value is MoodChip {
  return (MOOD_CHIPS as readonly string[]).includes(value);
}

export async function loadMoodTracks(mood: MoodChip): Promise<Track[]> {
  const cached = moodCache.get(mood);
  let tracks: Track[];
  if (cached && cached.expires > Date.now()) {
    tracks = cached.tracks;
  } else {
    let pending = pendingMoods.get(mood);
    if (!pending) {
      const queries = moodQueries[mood];
      const editorial = moodPlaylists[mood];
      const curated = editorial
        ? within(
            getYouTubePlaylistTracks(editorial.id).then((playlist) =>
              playlist.title === editorial.title ? playlist.tracks.slice(0, 24) : []
            ),
            []
          )
        : Promise.resolve([]);
      pending = Promise.all([
        ...queries.flatMap((query) => [within(searchYouTubeMusic(query, 16), []), within(searchStandardYouTube(query, 16), [])]),
        curated,
      ])
        .then((groups) => {
          const candidates = [
            ...new Map(
              groups
                .flat()
                .filter((track) => isValidYouTubeVideoId(track.streamId))
                .map((track) => [track.streamId, track] as const)
            ).values(),
          ];
          if (candidates.length) moodCache.set(mood, { expires: Date.now() + 15 * 60_000, tracks: candidates });
          return candidates;
        })
        .finally(() => {
          pendingMoods.delete(mood);
        });
      pendingMoods.set(mood, pending);
    }
    tracks = await pending;
  }
  const verified = tracks.map((track) => {
    const analysis = getCachedAnalysis(track.streamId);
    return analysis?.analyzed
      ? {
          ...track,
          bpm: analysis.bpm,
          camelotKey: analysis.camelotKey,
          bpmConfidence: analysis.bpmConfidence,
          energy: analysis.energy,
          analyzed: true,
        }
      : track;
  });
  return verified.filter((track) => matchMoodStyle(track, mood));
}

export { getRelatedRadioTracks };
