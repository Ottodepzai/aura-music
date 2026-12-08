import type { Track } from '@auramix/shared';
import { Hono } from 'hono';
import { listFavoriteTracks, toggleFavoriteTrack } from '../db/sqlite.js';

export const favoritesRoutes = new Hono();

favoritesRoutes.get('/', (c) => {
  return c.json({ favorites: listFavoriteTracks() });
});

favoritesRoutes.post('/toggle', async (c) => {
  try {
    const body = (await c.req.json()) as { track?: Track };
    const track = body?.track;
    if (!track || !track.id || !track.title) {
      return c.json({ error: 'Valid track object is required' }, 400);
    }
    const result = toggleFavoriteTrack(track);
    return c.json({
      ok: true,
      liked: result.liked,
      favorites: result.favorites,
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Failed to toggle favorite' },
      500
    );
  }
});
