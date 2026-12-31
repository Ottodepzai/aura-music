import {
  camelotWheelDistance,
  type CamelotKey,
  type Track,
} from '@auramix/shared';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { findAlternativeStreams, matchSpotifyTrackToStream } from '../services/matcher.js';
import { parseSpotifyUrl, resolveSpotifyResource } from '../services/spotify.js';
import { isTikTokUrl, resolveTikTokResource } from '../services/tiktok.js';
import { getYouTubePlaylistTracks, getYouTubeVideoTrack, searchYouTubeMusic } from '../services/youtube.js';

export const syncRoutes = new Hono();

/**
 * GET /api/sync/stream?url=...&existingIds=id1,id2
 * Live Server-Sent Events (SSE) playlist importer & incremental Re-Sync engine.
 */
syncRoutes.get('/stream', (c) => {
  const rawUrl = (c.req.query('url') || '').trim();
  const existingSet = new Set(
    (c.req.query('existingIds') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  return streamSSE(c, async (stream) => {
    if (!rawUrl) {
      await stream.writeSSE({
        event: 'error',
        data: JSON.stringify({ message: 'Missing playlist or album URL' }),
      });
      return;
    }

    // 1. Spotify Playlist / Album / Track SSE Sync
    const spParsed = parseSpotifyUrl(rawUrl);
    if (spParsed) {
      const entity = await resolveSpotifyResource(spParsed.type, spParsed.id);
      if (!entity || entity.tracks.length === 0) {
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({
            message: 'Unable to fetch public Spotify playlist/album metadata. Ensure the playlist is public.',
          }),
        });
        return;
      }

      const total = entity.tracks.length;
      await stream.writeSSE({
        event: 'meta',
        data: JSON.stringify({
          platform: 'spotify',
          title: entity.title,
          subtitle: entity.subtitle,
          coverUrl: entity.coverUrl,
          total,
        }),
      });

      type SpotifyMatchResult = { skipped: boolean; title: string; track?: Track };
      const results: Array<SpotifyMatchResult | undefined> = new Array(total);
      let skippedCount = 0;
      let completed = 0;
      let writeChain: Promise<void> = Promise.resolve();
      const emit = (event: string, data: unknown) => {
        writeChain = writeChain
          .then(() => stream.writeSSE({ event, data: JSON.stringify(data) }))
          .catch(() => {});
        return writeChain;
      };

      // Worker pool (not batch barriers): slow tracks no longer stall the rest of the list.
      const concurrency = Math.min(6, Math.max(1, total));
      let cursor = 0;
      const worker = async () => {
        while (cursor < total) {
          const idx = cursor++;
          const meta = entity.tracks[idx]!;
          const fullId = `sp:${meta.spotifyId}`;
          let res: SpotifyMatchResult;
          if (existingSet.has(fullId)) {
            res = { skipped: true, title: meta.title };
          } else {
            try {
              const matched = await matchSpotifyTrackToStream(meta);
              res = { skipped: false, title: meta.title, track: matched.track.streamId ? matched.track : undefined };
            } catch {
              res = { skipped: false, title: meta.title };
            }
          }
          results[idx] = res;
          completed++;
          if (res.skipped || !res.track) {
            skippedCount++;
            await emit('progress', { completed, total, skipped: true, title: res.title });
          } else {
            await emit('progress', { completed, total, skipped: false, track: res.track });
          }
        }
      };
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      const newTracks = results
        .filter((r): r is SpotifyMatchResult => Boolean(r && !r.skipped && r.track))
        .map((r) => r.track!);

      await emit('done', {
        title: entity.title,
        subtitle: entity.subtitle,
        coverUrl: entity.coverUrl,
        platform: 'spotify',
        addedCount: newTracks.length,
        skippedCount,
        tracks: newTracks,
      });
      await writeChain;
      return;
    }

    // 1b. TikTok Video / Creator Profile SSE Sync
    if (isTikTokUrl(rawUrl)) {
      try {
        await stream.writeSSE({
          event: 'meta',
          data: JSON.stringify({
            platform: 'tiktok',
            title: 'Extracting TikTok Audio...',
            subtitle: rawUrl,
            coverUrl: '',
            total: 1,
          }),
        });
        const tt = await resolveTikTokResource(rawUrl);
        if (!tt || tt.tracks.length === 0) {
          await stream.writeSSE({
            event: 'error',
            data: JSON.stringify({ message: 'Could not extract audio from this TikTok URL.' }),
          });
          return;
        }
        const fresh = tt.tracks.filter((t) => !existingSet.has(t.id));
        for (let i = 0; i < tt.tracks.length; i++) {
          const tr = tt.tracks[i]!;
          await stream.writeSSE({
            event: 'progress',
            data: JSON.stringify({
              completed: i + 1,
              total: tt.tracks.length,
              skipped: existingSet.has(tr.id),
              track: tr,
            }),
          });
        }
        await stream.writeSSE({
          event: 'done',
          data: JSON.stringify({
            title: tt.title,
            subtitle: tt.subtitle,
            coverUrl: tt.coverUrl,
            platform: 'tiktok',
            addedCount: fresh.length,
            skippedCount: tt.tracks.length - fresh.length,
            tracks: fresh,
          }),
        });
      } catch (err) {
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({
            message: err instanceof Error ? err.message : 'Failed to import TikTok URL',
          }),
        });
      }
      return;
    }

    // 2. YouTube / YouTube Music Playlist or Video URL SSE Sync
    try {
      const parsedUrl = new URL(rawUrl);
      const listId = parsedUrl.searchParams.get('list');
      const videoId = parsedUrl.searchParams.get('v');
      const isYtm = parsedUrl.hostname.includes('music.youtube.com');
      const platform = isYtm ? 'ytm' : 'youtube';

      if (listId) {
        const pl = await getYouTubePlaylistTracks(listId, platform);
        const total = pl.tracks.length;
        await stream.writeSSE({
          event: 'meta',
          data: JSON.stringify({
            platform,
            title: pl.title,
            subtitle: pl.subtitle,
            coverUrl: pl.coverUrl,
            total,
          }),
        });

        const newTracks: Track[] = [];
        let skippedCount = 0;

        for (let i = 0; i < pl.tracks.length; i++) {
          const tr = pl.tracks[i]!;
          if (existingSet.has(tr.id)) {
            skippedCount++;
            await stream.writeSSE({
              event: 'progress',
              data: JSON.stringify({ completed: i + 1, total, skipped: true, title: tr.title }),
            });
          } else {
            newTracks.push(tr);
            await stream.writeSSE({
              event: 'progress',
              data: JSON.stringify({ completed: i + 1, total, skipped: false, track: tr }),
            });
          }
        }

        await stream.writeSSE({
          event: 'done',
          data: JSON.stringify({
            title: pl.title,
            subtitle: pl.subtitle,
            coverUrl: pl.coverUrl,
            platform,
            addedCount: newTracks.length,
            skippedCount,
            tracks: newTracks,
          }),
        });
        return;
      }

      if (videoId) {
        const single = await getYouTubeVideoTrack(videoId, platform);
        if (single) {
          await stream.writeSSE({
            event: 'done',
            data: JSON.stringify({
              title: single.title,
              subtitle: single.artist,
              coverUrl: single.coverUrl,
              platform,
              addedCount: 1,
              skippedCount: 0,
              tracks: [single],
            }),
          });
          return;
        }
      }
    } catch {
      // Fall through
    }

    await stream.writeSSE({
      event: 'error',
      data: JSON.stringify({
        message: 'Unsupported link. Paste a public Spotify or YouTube Music playlist/album URL.',
      }),
    });
  });
});

/**
 * GET /api/sync/alternatives?title=&artist=&duration=
 * Returns candidate alternate streams for manual mismatch swapping.
 */
syncRoutes.get('/alternatives', async (c) => {
  const title = (c.req.query('title') || '').trim();
  const artist = (c.req.query('artist') || '').trim();
  const duration = Number.parseFloat(c.req.query('duration') || '200') || 200;
  if (!title) return c.json({ tracks: [] });

  const alternatives = await findAlternativeStreams(title, artist, duration);
  return c.json({ tracks: alternatives });
});

/**
 * GET /api/sync/radio?title=&artist=&bpm=&key=
 * Smart "Vibe Radio" Auto-Queue recommender ranked by Camelot Wheel harmony & BPM proximity.
 */
syncRoutes.get('/radio', async (c) => {
  const title = (c.req.query('title') || '').trim();
  const artist = (c.req.query('artist') || '').trim();
  const bpm = Number.parseFloat(c.req.query('bpm') || '122') || 122;
  const camelotKey = ((c.req.query('key') || '8A').trim() as CamelotKey) || '8A';

  const primaryArtist = artist.split(',')[0]?.trim() || 'Melodic House';
  const query =
    artist.includes('AURA // KINETIC') || artist.includes('Lumina')
      ? 'melodic house electronic mix'
      : `${primaryArtist} mix`;

  const candidates = await searchYouTubeMusic(query, 12);
  const filtered = candidates
    .filter((t) => t.title.toLowerCase() !== title.toLowerCase())
    .sort((a, b) => {
      const scoreA = camelotWheelDistance(camelotKey, a.camelotKey) * 12 + Math.abs(bpm - a.bpm);
      const scoreB = camelotWheelDistance(camelotKey, b.camelotKey) * 12 + Math.abs(bpm - b.bpm);
      return scoreA - scoreB;
    })
    .slice(0, 5);

  return c.json({ tracks: filtered });
});
