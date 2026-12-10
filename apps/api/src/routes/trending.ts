import type {
  CommunityPlaylistSummary,
  Playlist,
  Track,
  TrendingCategory,
  TrendingFeedResponse,
} from '@auramix/shared';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { upsertPlaylist } from '../db/sqlite.js';
import {
  getInnertube,
  getRelatedRadioTracks,
  getYouTubePlaylistTracks,
  isValidYouTubeVideoId,
  searchYouTubeMusic,
  wrapCoverProxy,
} from '../services/youtube.js';

export const trendingRoutes = new Hono();

const CATEGORY_QUERIES: Record<
  TrendingCategory,
  { trackQueries: string[]; playlistQueries: string[] }
> = {
  vn: {
    trackQueries: [
      'nhạc trẻ việt nam hot nhất hiện nay official audio',
      'vpop trending bảng xếp hạng mới nhất',
    ],
    playlistQueries: [
      'playlist nhạc trẻ hot tiktok triệu view',
      'playlist vpop chill hay nhất',
    ],
  },
  tiktok: {
    trackQueries: [
      'nhạc hot trend tiktok việt nam triệu view mới nhất',
      'nhạc tiktok remix sped up douyin hot trend',
    ],
    playlistQueries: [
      'tổng hợp nhạc hot trend tiktok mới nhất playlist',
      'nhạc nền tiktok triệu view gây nghiện playlist',
    ],
  },
  global: {
    trackQueries: [
      'global top hits trending songs official audio',
      'billboard hot pop hits',
    ],
    playlistQueries: [
      'top pop hits playlist',
      'late night drive vibes playlist',
    ],
  },
  remix: {
    trackQueries: [
      'vinahouse remix tiktok hot nhất hiện nay',
      'mashup remix việt hay nhất',
    ],
    playlistQueries: [
      'nhạc remix tiktok triệu view playlist',
      'nonstop dj club house mix playlist',
    ],
  },
  chill: {
    trackQueries: [
      'nhạc lofi chill việt nhẹ nhàng dễ ngủ',
      'indie việt buồn mưa đêm khuya',
    ],
    playlistQueries: [
      'lofi việt chill học bài mưa đêm playlist',
      'acoustic ballad việt nhẹ nhàng playlist',
    ],
  },
};

const feedCache = new Map<TrendingCategory, { expiresAt: number; data: TrendingFeedResponse }>();

function ensureSquareCover(coverUrl: string): string {
  if (!coverUrl) return coverUrl;
  if (coverUrl.startsWith('/api/cover?') && !coverUrl.includes('square=1')) {
    return `${coverUrl}&square=1`;
  }
  return coverUrl;
}

async function searchCommunityPlaylists(
  queries: string[],
  fallbackCovers: string[]
): Promise<CommunityPlaylistSummary[]> {
  const results: CommunityPlaylistSummary[] = [];
  const seenIds = new Set<string>();

  try {
    const yt = await getInnertube();
    for (const q of queries) {
      if (results.length >= 8) break;
      const res = await Promise.race([
        yt.search(q, { type: 'playlist' }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
      if (!res) continue;

      const rawItems = ((res as unknown as { results?: Array<Record<string, unknown>> }).results ?? []);
      for (const item of rawItems) {
        if (results.length >= 8) break;
        const plId = String(
          item.id ??
            item.content_id ??
            (item.endpoint as { payload?: { browseId?: string; playlistId?: string } } | undefined)?.payload?.playlistId ??
            ''
        ).replace(/^VL/, '');
        if (!plId || plId.length < 10 || seenIds.has(plId)) continue;
        seenIds.add(plId);

        const titleObj = item.title as { text?: string } | string | undefined;
        const metaObj = item.metadata as { title?: { text?: string } } | undefined;
        const title =
          (typeof titleObj === 'string' ? titleObj : titleObj?.text) ||
          metaObj?.title?.text ||
          'Community Mix Playlist';

        const authorObj = item.author as { name?: string } | undefined;
        const author = (authorObj?.name || 'Community Curator').replace(/\s*-\s*Topic$/i, '');

        const countObj = item.video_count_short as { text?: string } | string | undefined;
        const countText =
          typeof countObj === 'string'
            ? countObj
            : countObj?.text || 'Trending Mix';

        const thumbs =
          (item.thumbnails as Array<{ url?: string }> | undefined) ??
          ((item.content_image as { primary_thumbnail?: { image?: Array<{ url?: string }> } } | undefined)
            ?.primary_thumbnail?.image ??
            []);

        const coverCandidates: string[] = [];
        for (const th of thumbs) {
          if (th?.url) {
            coverCandidates.push(ensureSquareCover(wrapCoverProxy(th.url, title)));
          }
        }
        // Supplement with vibrant track covers if needed so 2x2 collage looks rich like SimpMusic!
        if (coverCandidates.length === 0 && fallbackCovers.length > 0) {
          const offset = (results.length * 2) % fallbackCovers.length;
          coverCandidates.push(fallbackCovers[offset]!);
        }

        results.push({
          id: `comm:${plId}`,
          playlistId: plId,
          title,
          author,
          statsLabel: `${author} • ${countText}`,
          coverUrls: coverCandidates.slice(0, 4),
          sourceUrl: `https://www.youtube.com/playlist?list=${plId}`,
        });
      }
    }
  } catch {
    // Non-fatal: returns whatever succeeded
  }

  return results;
}

trendingRoutes.get('/', async (c) => {
  const rawCat = (c.req.query('category') || 'vn').toLowerCase();
  const category: TrendingCategory =
    rawCat === 'global' || rawCat === 'remix' || rawCat === 'chill' ? rawCat : 'vn';
  const forceRefresh = c.req.query('refresh') === '1';

  const cached = feedCache.get(category);
  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return c.json(cached.data);
  }

  const spec = CATEGORY_QUERIES[category];
  const [batchA, batchB] = await Promise.all([
    searchYouTubeMusic(spec.trackQueries[0]!, 10),
    searchYouTubeMusic(spec.trackQueries[1]!, 10),
  ]);

  const seenStreams = new Set<string>();
  const tracks: Track[] = [];
  for (const tr of [...batchA, ...batchB]) {
    const sid = String(tr.streamId || '');
    if (!sid.startsWith('demo:') && !isValidYouTubeVideoId(sid)) continue;
    if (seenStreams.has(tr.streamId)) continue;
    // Skip ultra-long 1hr compilations in the single-song grid so mixes stay snappy
    if (tr.duration > 600) continue;
    seenStreams.add(tr.streamId);
    tracks.push({
      ...tr,
      coverUrl: ensureSquareCover(tr.coverUrl),
    });
    if (tracks.length >= 16) break;
  }

  const communityPlaylists = await searchCommunityPlaylists(
    spec.playlistQueries,
    tracks.map((t) => t.coverUrl)
  );

  // Enrich community cards with distinct 2x2 collage covers when only 1 thumbnail was returned
  const enrichedCommunity = communityPlaylists.map((pl, idx) => {
    if (pl.coverUrls.length >= 4 || tracks.length < 4) return pl;
    const quad = [
      pl.coverUrls[0] || tracks[idx % tracks.length]!.coverUrl,
      tracks[(idx * 3 + 1) % tracks.length]!.coverUrl,
      tracks[(idx * 3 + 2) % tracks.length]!.coverUrl,
      tracks[(idx * 3 + 3) % tracks.length]!.coverUrl,
    ];
    return { ...pl, coverUrls: quad };
  });

  const payload: TrendingFeedResponse = {
    category,
    updatedAt: Date.now(),
    tracks,
    communityPlaylists: enrichedCommunity,
  };

  if (tracks.length > 0) {
    feedCache.set(category, {
      expiresAt: Date.now() + 20 * 60_000,
      data: payload,
    });
  }

  return c.json(payload);
});

trendingRoutes.post('/import-playlist', async (c) => {
  try {
    const body = (await c.req.json()) as {
      playlistId?: string;
      title?: string;
      author?: string;
    };
    const rawId = (body.playlistId || '').trim().replace(/^VL/, '');
    if (!rawId) {
      return c.json({ error: 'Missing playlistId' }, 400);
    }

    const fetched = await getYouTubePlaylistTracks(rawId, 'ytm');
    const squareTracks = fetched.tracks.slice(0, 60).map((t) => ({
      ...t,
      coverUrl: ensureSquareCover(t.coverUrl),
    }));

    const saved: Playlist = {
      id: `pl-comm-${rawId.slice(0, 14)}`,
      name: body.title || fetched.title,
      description: `Trending Community Set • ${body.author || fetched.subtitle}`,
      coverUrl: ensureSquareCover(squareTracks[0]?.coverUrl || fetched.coverUrl),
      mixMode: true,
      sourceType: 'ytm',
      sourceUrl: `https://www.youtube.com/playlist?list=${rawId}`,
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
