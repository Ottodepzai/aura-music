import type {
  CommunityPlaylistSummary,
  Playlist,
  Track,
  TrendingCategory,
  TrendingFeedResponse,
} from '@auramix/shared';
import { matchMoodStyle, MOOD_CHIPS, type MoodChip } from '@auramix/shared';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCachedAnalysis, getPlaylistById, upsertPlaylist } from '../db/sqlite.js';
import { loadMusicReleases, newestSingleUploads, qualifiesByViews } from '../services/musicReleases.js';
import { fetchMusicChart, youtubeCharts } from '../services/youtubeCharts.js';
import {
  getInnertube,
  getRelatedRadioTracks,
  getYouTubePlaylistTracks,
  isValidYouTubeVideoId,
  searchStandardYouTube,
  searchYouTubeMusic,
  wrapCoverProxy,
} from '../services/youtube.js';

export const trendingRoutes = new Hono();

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

type PlaylistSearchItem = {
  id?: string;
  content_id?: string;
  endpoint?: { payload?: { playlistId?: string } };
  title?: string | { text?: string };
  author?: { name?: string };
  metadata?: {
    title?: { text?: string };
    metadata?: { metadata_rows?: Array<{ metadata_parts?: Array<{ text?: { text?: string } }> }> };
  };
  thumbnails?: Array<{ url?: string }>;
  video_count_short?: string | { text?: string };
  content_image?: { primary_thumbnail?: { image?: Array<{ url?: string }> } };
};

const feedCache = new Map<TrendingCategory, { expiresAt: number; data: TrendingFeedResponse }>();
const pendingFeeds = new Map<TrendingCategory, Promise<TrendingFeedResponse>>();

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

function ensureSquareCover(coverUrl: string): string {
  if (coverUrl.startsWith('/api/cover?') && !coverUrl.includes('square=1')) return coverUrl + '&square=1';
  return coverUrl;
}

async function within<T>(work: Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), 5000); })]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

async function searchCommunityPlaylists(queries: string[]): Promise<CommunityPlaylistSummary[]> {
  const yt = await getInnertube();
  const lists = await Promise.all(queries.map((query) => within(
    yt.search(query, { type: 'playlist' }).then((response) => response.results as unknown as PlaylistSearchItem[]),
    []
  )));
  const results = new Map<string, CommunityPlaylistSummary>();
  for (const items of lists) {
    for (const item of items.slice(0, 9)) {
      const playlistId = (item.id || item.content_id || item.endpoint?.payload?.playlistId || '').replace(/^VL/, '');
      const title = (typeof item.title === 'string' ? item.title : item.title?.text) || item.metadata?.title?.text;
      if (!title || !/^[\w-]{10,80}$/.test(playlistId) || results.has(playlistId)) continue;
      const author = item.author?.name || item.metadata?.metadata?.metadata_rows?.[0]?.metadata_parts?.[0]?.text?.text || 'YouTube';
      const count = typeof item.video_count_short === 'string' ? item.video_count_short : item.video_count_short?.text;
      const cover = item.thumbnails?.[0]?.url || item.content_image?.primary_thumbnail?.image?.[0]?.url;
      results.set(playlistId, {
        id: `comm:${playlistId}`,
        playlistId,
        title,
        author,
        statsLabel: count ? `${author} · ${count}` : author,
        coverUrls: [ensureSquareCover(wrapCoverProxy(cover, title))],
        sourceUrl: `https://www.youtube.com/playlist?list=${playlistId}`,
      });
    }
  }
  return [...results.values()];
}

async function loadTrendingFeed(category: TrendingCategory): Promise<TrendingFeedResponse> {
  const config = categoryQueries[category];
  const chart = category === 'vn' || category === 'global' || category === 'youtube' ? chartPlaylists[category] : null;
  const playlistsTask = within(searchCommunityPlaylists(config.playlists), []);
  const curated = chart && await fetchMusicChart(chart).catch(() => null);
  const chartTracks = curated?.tracks.map((track, index) => ({ ...track, chartRank: curated.positions[index] })) ?? [];
  const chartReady = chart && curated && chartTracks.length >= 6;
  let tracks: TrendingFeedResponse['tracks'];
  if (chartReady) {
    tracks = chartTracks;
  } else if (category === 'tiktok') {
    const groups = await Promise.all(config.songs.map((query) => within(searchStandardYouTube(query, 26, 'week'), [])));
    const now = Date.now();
    tracks = newestSingleUploads(groups.flat().filter((track) =>
      /tiktok|douyin|tóp tóp/i.test(track.title) && qualifiesByViews(track, 'vn', now)), 30)
      .sort((a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0));
  } else {
    const search = category === 'youtube' ? searchStandardYouTube : searchYouTubeMusic;
    const groups = await Promise.all(config.songs.map((query) => within(search(query, 18), [])));
    tracks = groups.flat();
  }
  const uniqueTracks = new Map<string, TrendingFeedResponse['tracks'][number]>();
  for (const track of tracks) {
    if (!isValidYouTubeVideoId(track.streamId) || uniqueTracks.has(track.streamId) || (!chartReady && track.duration > 600)) continue;
    uniqueTracks.set(track.streamId, { ...track, coverUrl: ensureSquareCover(track.coverUrl) });
    if (uniqueTracks.size >= (chartReady ? 50 : 42)) break;
  }

  const communityPlaylists = await playlistsTask;
  if (chartReady) {
    const id = chart.id;
    const suggested = communityPlaylists.filter((playlist) => playlist.playlistId !== id);
    communityPlaylists.splice(0, communityPlaylists.length, {
      id: `comm:${id}`,
      playlistId: id,
      title: curated.title,
      author: curated.subtitle,
      statsLabel: curated.subtitle,
      coverUrls: [ensureSquareCover(curated.coverUrl)],
      sourceUrl: `https://www.youtube.com/playlist?list=${id}`,
    }, ...suggested);
  }
  return {
    category,
    source: chartReady ? { kind: 'chart', url: chart.url } : { kind: 'suggestions' },
    updatedAt: Date.now(),
    tracks: [...uniqueTracks.values()],
    communityPlaylists,
  };
}

trendingRoutes.get('/', async (c) => {
  const input = (c.req.query('category') || 'vn').toLowerCase();
  const category = Object.hasOwn(categoryQueries, input) ? input as TrendingCategory : 'vn';
  const cached = feedCache.get(category);
  if (c.req.query('refresh') !== '1' && cached && cached.expiresAt > Date.now()) return c.json(cached.data);
  let pending = pendingFeeds.get(category);
  if (!pending) {
    pending = loadTrendingFeed(category).then((data) => {
      if (data.tracks.length || data.communityPlaylists.length) feedCache.set(category, {
        data, expiresAt: Date.now() + (data.source.kind === 'chart' ? 20 : 5) * 60_000,
      });
      return data;
    }).finally(() => pendingFeeds.delete(category));
    pendingFeeds.set(category, pending);
  }
  return c.json(await pending);
});

trendingRoutes.get('/releases', async (c) => {
  const region = c.req.query('region') ?? 'vn';
  const period = c.req.query('period') ?? 'week';
  if ((region !== 'vn' && region !== 'global') || (period !== 'week' && period !== 'month')) {
    return c.json({ error: 'Unsupported release region or period' }, 400);
  }
  c.header('Cache-Control', 'no-store');
  try {
    return c.json(await loadMusicReleases(region, period, c.req.query('refresh') === '1'));
  } catch {
    return c.json({ error: 'Could not load popularity data from YouTube' }, 503);
  }
});

trendingRoutes.get('/mood', async (c) => {
  const mood = c.req.query('mood') as MoodChip | undefined;
  if (!mood || !MOOD_CHIPS.includes(mood)) return c.json({ error: 'Unknown mood' }, 400);
  const cached = moodCache.get(mood);
  let tracks: Track[];
  if (cached && cached.expires > Date.now()) {
    tracks = cached.tracks;
  } else {
    let pending = pendingMoods.get(mood);
    if (!pending) {
      const queries = moodQueries[mood];
      const editorial = moodPlaylists[mood];
      const curated = editorial ? within(getYouTubePlaylistTracks(editorial.id).then((playlist) =>
        playlist.title === editorial.title ? playlist.tracks.slice(0, 24) : []), []) : Promise.resolve([]);
      pending = Promise.all([...queries.flatMap((query) => [
        within(searchYouTubeMusic(query, 16), []),
        within(searchStandardYouTube(query, 16), []),
      ]), curated]).then((groups) => {
        const candidates = [...new Map(groups.flat().filter((track) => isValidYouTubeVideoId(track.streamId))
          .map((track) => [track.streamId, track] as const)).values()];
        if (candidates.length) moodCache.set(mood, { expires: Date.now() + 15 * 60_000, tracks: candidates });
        return candidates;
      }).finally(() => { pendingMoods.delete(mood); });
      pendingMoods.set(mood, pending);
    }
    tracks = await pending;
  }
  const verified = tracks.map((track) => {
    const analysis = getCachedAnalysis(track.streamId);
    return analysis?.analyzed ? {
      ...track, bpm: analysis.bpm, camelotKey: analysis.camelotKey, bpmConfidence: analysis.bpmConfidence,
      energy: analysis.energy, analyzed: true,
    } : track;
  });
  return c.json({ tracks: verified.filter((track) => matchMoodStyle(track, mood)) });
});

trendingRoutes.post('/import-playlist', async (c) => {
  try {
    const body = (await c.req.json()) as {
      playlistId?: string;
      title?: string;
      author?: string;
    };
    const rawId = (body.playlistId || '').trim().replace(/^VL/, '');
    if (!/^[\w-]{10,80}$/.test(rawId)) {
      return c.json({ error: 'Missing playlistId' }, 400);
    }
    const sourceUrl = `https://www.youtube.com/playlist?list=${rawId}`;
    const id = `pl-comm-${rawId}`;
    const legacy = getPlaylistById(`pl-comm-${rawId.slice(0, 14)}`);
    const existing = getPlaylistById(id) ?? (legacy?.sourceUrl === sourceUrl ? legacy : null);
    if (existing) return c.json({ ok: true, playlist: existing });

    const fetched = await getYouTubePlaylistTracks(rawId, 'ytm');
    const squareTracks = fetched.tracks.slice(0, 60).map((t) => ({
      ...t,
      coverUrl: ensureSquareCover(t.coverUrl),
    }));
    if (!squareTracks.length) return c.json({ error: 'Playlist has no playable tracks' }, 502);
    const concurrent = getPlaylistById(id);
    if (concurrent) return c.json({ ok: true, playlist: concurrent });

    const saved: Playlist = {
      id,
      name: body.title || fetched.title,
      description: `Trending Community Set • ${body.author || fetched.subtitle}`,
      coverUrl: ensureSquareCover(squareTracks[0]?.coverUrl || fetched.coverUrl),
      mixMode: true,
      sourceType: 'ytm',
      sourceUrl,
      lastSyncedAt: new Date().toISOString(),
      tracks: squareTracks,
      transitions: {},
    };

    upsertPlaylist(saved);
    return c.json({ ok: true, playlist: saved });
  } catch (err) {
    return c.json(
      {
        error: err instanceof Error ? err.message : 'Failed to load community playlist',
      },
      502
    );
  }
});

trendingRoutes.get('/radio', async (c) => {
  const videoId = (c.req.query('videoId') || '').trim();
  const title = (c.req.query('title') || '').trim().slice(0, 160);
  const artist = (c.req.query('artist') || '').trim().slice(0, 160);
  const excludeRaw = (c.req.query('exclude') || '').trim();
  const exclude = excludeRaw ? excludeRaw.split(',').filter(Boolean).slice(0, 48) : [];

  const tracks = await getRelatedRadioTracks(videoId, title, artist, exclude, 10);
  return c.json({
    tracks: tracks.map((t) => ({
      ...t,
      coverUrl: ensureSquareCover(t.coverUrl),
    })),
  });
});

trendingRoutes.post('/radio/build', bodyLimit({ maxSize: 4096 }), async (c) => {
  const body = await c.req.json().catch(() => null);
  const seeds: unknown = body?.seeds;
  if (!Array.isArray(seeds) || seeds.length === 0 || seeds.length > 6) {
    return c.json({ error: 'Choose between 1 and 6 seeds.' }, 400);
  }
  const inputs = seeds.map((seed: unknown) => {
    if (!seed || typeof seed !== 'object' || !('kind' in seed) || !('label' in seed) ||
        typeof seed.label !== 'string' || !seed.label.trim() || seed.label.length > 160) return null;
    const label = seed.label.trim();
    if (seed.kind === 'artist' || seed.kind === 'genre') return { kind: seed.kind, label };
    if (seed.kind !== 'song' || !('streamId' in seed) || !('artist' in seed) ||
        typeof seed.streamId !== 'string' || !isValidYouTubeVideoId(seed.streamId) ||
        typeof seed.artist !== 'string' || seed.artist.length > 160) return null;
    return { kind: 'song' as const, label, streamId: seed.streamId, artist: seed.artist };
  });
  if (inputs.some((seed) => !seed)) return c.json({ error: 'Invalid radio seed.' }, 400);
  const chosen = inputs.filter((seed) => seed !== null);
  const seedIds = chosen.flatMap((seed) => seed.streamId ? [seed.streamId] : []);
  const pools = await Promise.allSettled(chosen.map((seed) =>
    seed.streamId
      ? getRelatedRadioTracks(seed.streamId, seed.label, seed.artist, seedIds, 16)
      : searchYouTubeMusic(seed.kind === 'genre' ? `${seed.label} music` : seed.label, 16)
  ));
  const seen = new Set(seedIds);
  const tracks: Track[] = [];
  for (let rank = 0; rank < 16 && tracks.length < 24; rank++) {
    for (const pool of pools) {
      const track = pool.status === 'fulfilled' ? pool.value[rank] : undefined;
      if (!track || seen.has(track.streamId) || !isValidYouTubeVideoId(track.streamId)) continue;
      seen.add(track.streamId);
      tracks.push({ ...track, coverUrl: ensureSquareCover(track.coverUrl) });
      if (tracks.length === 24) break;
    }
  }
  return c.json({ tracks });
});
