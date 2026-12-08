import { Hono } from 'hono';
import type { Playlist } from '@auramix/shared';
import {
  deletePlaylistById,
  getPlaylistById,
  listPlaylists,
  removeTrackFromPlaylist,
  renamePlaylistById,
  saveStreamMapping,
  upsertPlaylist,
} from '../db/sqlite.js';

export const libraryRoutes = new Hono();

libraryRoutes.get('/playlists', (c) => {
  return c.json({ playlists: listPlaylists() });
});

libraryRoutes.get('/playlists/:id', (c) => {
  const pl = getPlaylistById(c.req.param('id'));
  if (!pl) return c.json({ error: 'Not found' }, 404);
  return c.json({ playlist: pl });
});

libraryRoutes.post('/playlists', async (c) => {
  const body = (await c.req.json()) as Playlist;
  if (!body?.id || !body?.name) {
    return c.json({ error: 'Playlist id and name are required' }, 400);
  }
  upsertPlaylist(body);
  return c.json({ ok: true, playlist: body });
});

/** Inline rename / description edit */
libraryRoutes.patch('/playlists/:id', async (c) => {
  const id = c.req.param('id');
  let body: { name?: string; description?: string } = {};
  try {
    body = (await c.req.json()) as { name?: string; description?: string };
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  if (body.name !== undefined && !String(body.name).trim()) {
    return c.json({ error: 'Playlist name cannot be empty' }, 400);
  }
  const updated = renamePlaylistById(id, body.name, body.description);
  if (!updated) return c.json({ error: 'Not found' }, 404);
  return c.json({ ok: true, playlist: updated });
});

/** Delete playlist + track links + transition configs atomically */
libraryRoutes.delete('/playlists/:id', (c) => {
  const id = c.req.param('id');
  const result = deletePlaylistById(id);
  if (!result.deleted) {
    return c.json({ error: 'Not found', deletedId: id }, 404);
  }
  return c.json({
    ok: true,
    deletedId: result.deletedId,
    name: result.name,
    trackCount: result.trackCount,
    uniqueTrackIds: result.uniqueTrackIds,
    uniqueStreamIds: result.uniqueStreamIds,
    removedTransitions: result.removedTransitions,
    playlists: listPlaylists(),
  });
});

/** Remove a single track from a playlist (prunes its transitions) */
libraryRoutes.delete('/playlists/:id/tracks/:trackId', (c) => {
  const id = c.req.param('id');
  const trackId = decodeURIComponent(c.req.param('trackId'));
  const updated = removeTrackFromPlaylist(id, trackId);
  if (!updated) return c.json({ error: 'Not found' }, 404);
  return c.json({ ok: true, playlist: updated });
});

libraryRoutes.post('/mappings', async (c) => {
  const body = (await c.req.json()) as { trackKey?: string; streamId?: string; confidence?: number };
  if (!body.trackKey || !body.streamId) {
    return c.json({ error: 'trackKey and streamId required' }, 400);
  }
  saveStreamMapping(body.trackKey, body.streamId, body.confidence ?? 100);
  return c.json({ ok: true });
});
