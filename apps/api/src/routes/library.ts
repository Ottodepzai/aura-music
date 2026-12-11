import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Playlist, Track } from '@auramix/shared';
import {
  deletePlaylistById,
  getPlaylistById,
  listPlaylists,
  removeTrackFromPlaylist,
  renamePlaylistById,
  saveStreamMapping,
  saveTrackInPlaylist,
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

libraryRoutes.post('/playlists/:id/tracks', bodyLimit({ maxSize: 128_000 }), async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json<{ track?: Track; newName?: string; duplicateId?: string }>().catch(() => null);
  const track = body?.track;
  if (!track || typeof track.id !== 'string' || !track.id.trim() ||
      typeof track.title !== 'string' || !track.title.trim() ||
      typeof track.streamId !== 'string' || !track.streamId.trim() ||
      typeof track.artist !== 'string' || typeof track.album !== 'string' ||
      (track.originalTrackId !== undefined && (typeof track.originalTrackId !== 'string' || !track.originalTrackId.trim())) ||
      typeof track.coverUrl !== 'string' || !Number.isFinite(track.duration) || track.duration < 0 ||
      !Number.isFinite(track.bpm) || !/^(?:[1-9]|1[0-2])[AB]$/.test(track.camelotKey) ||
      !['ytm', 'youtube', 'spotify', 'tiktok', 'demo', 'local'].includes(track.source)) {
    return c.json({ error: 'Valid track object is required' }, 400);
  }
  const newName = body?.newName;
  if (newName !== undefined && (typeof newName !== 'string' || !newName.trim() || newName.trim().length > 120)) {
    return c.json({ error: 'Playlist name must contain 1–120 characters' }, 400);
  }
  const duplicateId = body?.duplicateId;
  if (duplicateId !== undefined && (typeof duplicateId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(duplicateId))) {
    return c.json({ error: 'Invalid duplicate confirmation ID' }, 400);
  }
  if (id === 'pl-local-files') return c.json({ error: 'Playlist is not editable through this route' }, 404);
  const result = saveTrackInPlaylist(id, track, newName?.trim(), duplicateId);
  if (!result) return c.json({ error: 'Playlist not found' }, 404);
  return c.json(result);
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
