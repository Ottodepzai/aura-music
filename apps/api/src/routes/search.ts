import { Hono } from 'hono';
import { isLyricsSearchQuery, type Track } from '@auramix/shared';
import { searchLyrics } from '../services/lyricsSearch.js';
import { matchSpotifyTrackToStream } from '../services/matcher.js';
import { searchSpotifyCatalog } from '../services/spotify.js';
import { isTikTokUrl, resolveTikTokResource, searchTikTokMusic } from '../services/tiktok.js';
import { searchStandardYouTube, searchYouTubeMusic } from '../services/youtube.js';

export const searchRoutes = new Hono();

searchRoutes.get('/lyrics', async (c) => {
  const query = (c.req.query('q') ?? '').trim().normalize('NFC');
  if (!isLyricsSearchQuery(query)) return c.json({ error: 'invalid_lyrics_query' }, 400);
  return c.json({ query, matches: await searchLyrics(query, c.req.raw.signal) });
});

searchRoutes.get('/suggestions', async (c) => {
  const query = (c.req.query('q') || '').trim();
  if (query.length < 2 || query.length > 160) return c.json({ tracks: [] });
  const source = c.req.query('source');
  const found = source === 'tiktok' ? await searchTikTokMusic(query, 6)
    : source === 'youtube' ? await searchStandardYouTube(query, 6)
    : await searchYouTubeMusic(query, 6);
  const tracks = [...new Map(found.filter((track) => track.streamId).map((track) => [track.streamId, track])).values()];
  return c.json({ tracks });
});

searchRoutes.get('/', async (c) => {
  const q = (c.req.query('q') || '').trim();
  const source = (c.req.query('source') || 'all').toLowerCase();

  if (!q) {
    return c.json({ query: '', tracks: [] });
  }

  try {
    if (isTikTokUrl(q)) {
      const resolved = await resolveTikTokResource(q);
      return c.json({ query: q, tracks: resolved?.tracks ?? [] });
    }

    if (source === 'tiktok') {
      const tracks = await searchTikTokMusic(q, 18);
      return c.json({ query: q, tracks });
    }

    if (source === 'ytm') {
      const tracks = await searchYouTubeMusic(q, 18);
      return c.json({ query: q, tracks });
    }

    if (source === 'youtube') {
      const tracks = await searchStandardYouTube(q, 18);
      return c.json({ query: q, tracks });
    }

    if (source === 'spotify') {
      const spCatalog = await searchSpotifyCatalog(q, 8);
      const mapped = await Promise.all(
        spCatalog.slice(0, 6).map(async (meta) => {
          const res = await matchSpotifyTrackToStream(meta);
          return res.track;
        })
      );
      return c.json({ query: q, tracks: mapped.filter((t) => Boolean(t.streamId)) });
    }

    // Unified search: YouTube Music + Spotify Catalog (matched to YTM audio) + Standard YouTube
    const [ytmTracks, spCatalog] = await Promise.all([
      searchYouTubeMusic(q, 12),
      searchSpotifyCatalog(q, 4),
    ]);

    // Fast cross-match Spotify catalog entries against already-returned YTM tracks first, or resolve top 3
    const spTracks: Track[] = await Promise.all(
      spCatalog.slice(0, 4).map(async (meta) => {
        const res = await matchSpotifyTrackToStream(meta);
        return res.track;
      })
    );

    const combined: Track[] = [];
    const seenIds = new Set<string>();

    // Interleave high-confidence Spotify metadata cards + YTM results
    for (const sp of spTracks) {
      if (sp.streamId && !seenIds.has(sp.id)) {
        combined.push(sp);
        seenIds.add(sp.id);
      }
    }
    for (const ytm of ytmTracks) {
      if (!seenIds.has(ytm.id)) {
        combined.push(ytm);
        seenIds.add(ytm.id);
      }
    }

    return c.json({ query: q, tracks: combined });
  } catch (err) {
    return c.json(
      {
        query: q,
        tracks: [],
        error: err instanceof Error ? err.message : 'Search failed',
      },
      500
    );
  }
});
