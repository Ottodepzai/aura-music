import type { PlayHistoryEntry } from '@auramix/shared';
import { Hono } from 'hono';
import {
  clearPlayHistory,
  computeWrappedStats,
  listRecentPlayHistory,
  recordPlayHistory,
} from '../db/sqlite.js';

export const statsRoutes = new Hono();

statsRoutes.post('/play', async (c) => {
  const body = (await c.req.json()) as PlayHistoryEntry;
  if (!body?.trackId || !body?.title) {
    return c.json({ error: 'Invalid play entry' }, 400);
  }
  recordPlayHistory(body);
  return c.json({ ok: true });
});

statsRoutes.get('/wrapped', (c) => {
  const stats = computeWrappedStats();
  return c.json(stats);
});

statsRoutes.get('/recent', (c) => {
  const limit = Number.parseInt(c.req.query('limit') || '40', 10) || 40;
  return c.json({ history: listRecentPlayHistory(limit) });
});

statsRoutes.delete('/recent', (c) => {
  const deleted = clearPlayHistory();
  return c.json({ ok: true, deleted });
});
