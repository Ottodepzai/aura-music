import type { PlayHistoryEntry, ReplayMixResponse, ReplayMixTrack } from '@auramix/shared';
import { Hono } from 'hono';
import {
  clearPlayHistory,
  computeWrappedStats,
  listPlayHistorySince,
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
  const rawDays = c.req.query('days');
  const parsed = rawDays ? Number.parseInt(rawDays, 10) : NaN;
  const days = Number.isFinite(parsed) && parsed > 0 ? Math.min(3650, parsed) : undefined;
  const stats = computeWrappedStats(days);
  return c.json(stats);
});

statsRoutes.get('/replay', (c) => {
  const parsed = Number.parseInt(c.req.query('days') || '30', 10);
  const days = Number.isFinite(parsed) ? Math.min(90, Math.max(1, parsed)) : 30;
  const now = Date.now();
  const since = new Date(now - days * 86_400_000).toISOString();
  const entries = listPlayHistorySince(since);

  const byTrack = new Map<string, ReplayMixTrack & { score: number }>();
  for (const entry of entries) {
    const playedMs = Date.parse(entry.playedAt);
    const ageDays = Number.isFinite(playedMs) ? Math.max(0, (now - playedMs) / 86_400_000) : days;
    const weight = 1 + Math.max(0, 1 - ageDays / days);
    const existing = byTrack.get(entry.trackId);
    if (existing) {
      existing.playCount += 1;
      existing.totalSeconds += entry.secondsPlayed || 0;
      existing.score += weight;
    } else {
      byTrack.set(entry.trackId, {
        ...entry,
        id: undefined,
        playCount: 1,
        totalSeconds: entry.secondsPlayed || 0,
        lastPlayedAt: entry.playedAt,
        score: weight,
      });
    }
  }

  const tracks = [...byTrack.values()]
    .sort((a, b) => b.score - a.score || b.playCount - a.playCount)
    .slice(0, 30)
    .map(({ score: _score, ...track }) => track);

  const response: ReplayMixResponse = {
    days,
    generatedAt: new Date(now).toISOString(),
    totalPlays: entries.length,
    tracks,
  };
  return c.json(response);
});

statsRoutes.get('/recent', (c) => {
  const limit = Number.parseInt(c.req.query('limit') || '40', 10) || 40;
  return c.json({ history: listRecentPlayHistory(limit) });
});

statsRoutes.delete('/recent', (c) => {
  const deleted = clearPlayHistory();
  return c.json({ ok: true, deleted });
});
