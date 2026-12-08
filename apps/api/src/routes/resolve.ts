import { Hono } from 'hono';
import type { ResolvedResource } from '@auramix/shared';
import { matchSpotifyTrackToStream } from '../services/matcher.js';
import { parseSpotifyUrl, resolveSpotifyResource } from '../services/spotify.js';
import { isTikTokUrl, resolveTikTokResource } from '../services/tiktok.js';
import { getYouTubePlaylistTracks, getYouTubeVideoTrack } from '../services/youtube.js';

export const resolveRoutes = new Hono();

function parseYouTubeUrl(
  rawUrl: string
): { kind: 'video' | 'playlist'; id: string; platform: 'youtube' | 'ytm' } | null {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();
    const isYtm = host.includes('music.youtube.com');

    if (host === 'youtu.be') {
      const vid = url.pathname.slice(1).split('/')[0];
      if (vid) return { kind: 'video', id: vid, platform: 'youtube' };
    }

    if (host.includes('youtube.com')) {
      const listId = url.searchParams.get('list');
      const vId = url.searchParams.get('v');

      if (url.pathname.includes('/playlist') && listId) {
        return { kind: 'playlist', id: listId, platform: isYtm ? 'ytm' : 'youtube' };
      }
      if (vId) {
        return { kind: 'video', id: vId, platform: isYtm ? 'ytm' : 'youtube' };
      }
      const shortsMatch = url.pathname.match(/\/shorts\/([A-Za-z0-9_-]{6,})/);
      if (shortsMatch?.[1]) {
        return { kind: 'video', id: shortsMatch[1], platform: 'youtube' };
      }
    }
    return null;
  } catch {
    return null;
  }
}

resolveRoutes.get('/', async (c) => {
  const rawUrl = (c.req.query('url') || '').trim();
  if (!rawUrl) {
    return c.json({ error: 'Missing url query parameter' }, 400);
  }

  // 1. Check Spotify URL / URI
  const spParsed = parseSpotifyUrl(rawUrl);
  if (spParsed) {
    const spEntity = await resolveSpotifyResource(spParsed.type, spParsed.id);
    if (!spEntity || spEntity.tracks.length === 0) {
      return c.json({ error: 'Could not extract public metadata from Spotify URL' }, 404);
    }

    // Concurrently map up to first 25 tracks immediately (full large playlists also supported via SSE /api/sync/stream)
    const slice = spEntity.tracks.slice(0, 25);
    const concurrency = 4;
    const mappedTracks = [];
    for (let i = 0; i < slice.length; i += concurrency) {
      const batch = slice.slice(i, i + concurrency);
      const res = await Promise.all(batch.map((m) => matchSpotifyTrackToStream(m)));
      for (const item of res) {
        if (item.track.streamId) {
          mappedTracks.push(item.track);
        }
      }
    }

    const resource: ResolvedResource = {
      kind: spParsed.type,
      platform: 'spotify',
      title: spEntity.title,
      subtitle: spEntity.subtitle,
      coverUrl: spEntity.coverUrl,
      sourceUrl: rawUrl,
      tracks: mappedTracks,
    };
    return c.json(resource);
  }

  // 2. Check YouTube / YouTube Music URL
  const ytParsed = parseYouTubeUrl(rawUrl);
  if (ytParsed) {
    if (ytParsed.kind === 'video') {
      const track = await getYouTubeVideoTrack(ytParsed.id, ytParsed.platform);
      if (!track) {
        return c.json({ error: 'Could not resolve YouTube video' }, 404);
      }
      const resource: ResolvedResource = {
        kind: 'track',
        platform: ytParsed.platform,
        title: track.title,
        subtitle: track.artist,
        coverUrl: track.coverUrl,
        sourceUrl: rawUrl,
        tracks: [track],
      };
      return c.json(resource);
    }

    const pl = await getYouTubePlaylistTracks(ytParsed.id, ytParsed.platform);
    const resource: ResolvedResource = {
      kind: 'playlist',
      platform: ytParsed.platform,
      title: pl.title,
      subtitle: pl.subtitle,
      coverUrl: pl.coverUrl,
      sourceUrl: rawUrl,
      tracks: pl.tracks,
    };
    return c.json(resource);
  }

  // 3. Check TikTok Video / Sound / Shortlink / Creator Profile URL
  if (isTikTokUrl(rawUrl)) {
    try {
      const ttResource = await resolveTikTokResource(rawUrl);
      if (!ttResource || ttResource.tracks.length === 0) {
        return c.json({ error: 'Could not extract audio from this TikTok URL' }, 404);
      }
      return c.json(ttResource);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Failed to extract TikTok URL' },
        502
      );
    }
  }

  return c.json(
    { error: 'Unsupported URL. Paste any Spotify, YouTube, YouTube Music, or TikTok link.' },
    400
  );
});
