import { cueOutGuardFloor, type CamelotKey, type TrackAnalysis } from '@auramix/shared';
import { Hono } from 'hono';
import { propagateRealAnalysisToPlaylists, saveCachedAnalysis } from '../db/sqlite.js';
import { analyzeTrackById } from '../services/analyzer.js';

export const analyzeRoutes = new Hono();

analyzeRoutes.get('/:id', async (c) => {
  const id = decodeURIComponent(c.req.param('id'));
  const title = c.req.query('title');
  const artist = c.req.query('artist');
  const bpm = c.req.query('bpm') ? Number.parseFloat(c.req.query('bpm')!) : undefined;
  const camelotKey = c.req.query('key') as CamelotKey | undefined;
  const duration = c.req.query('duration') ? Number.parseFloat(c.req.query('duration')!) : undefined;

  const analysis = await analyzeTrackById(id, {
    title,
    artist,
    bpm,
    camelotKey,
    duration,
  });

  return c.json(analysis);
});

/**
 * POST /api/analyze/:id
 * Persists real browser Web Audio PCM analysis (cueIn, cueOut, BPM, Camelot Key, waveform peaks)
 * into SQLite and updates saved playlist track metadata permanently.
 */
analyzeRoutes.post('/:id', async (c) => {
  const id = decodeURIComponent(c.req.param('id'));
  const body = (await c.req.json()) as Partial<TrackAnalysis>;
  if (!body.bpm || !body.camelotKey) {
    return c.json({ error: 'Invalid analysis payload' }, 400);
  }

  const cleanStreamId = id.replace(/^(ytm:|yt:|sp:)/, '');
  const duration = body.duration || 210;

  // Defense in depth: refuse analyses decoded from a truncated chunk.
  const expectedDuration = Number.parseFloat(c.req.query('expectedDuration') || '0') || 0;
  if (expectedDuration > 0 && duration < expectedDuration * 0.88) {
    return c.json(
      { error: `Analysis covers ${duration}s of ${expectedDuration}s - partial audio rejected` },
      422
    );
  }
  const exitFloor = cueOutGuardFloor(duration);
  const rawCueOut = body.cueOut ?? Math.max(0, duration - 2);
  const safeCueOut = Number(Math.min(duration, Math.max(exitFloor, rawCueOut)).toFixed(2));

  const saved: TrackAnalysis = {
    id: cleanStreamId,
    bpm: Math.round(body.bpm),
    camelotKey: body.camelotKey,
    beatOffset: body.beatOffset ?? body.cueIn ?? 0,
    duration,
    cueIn: body.cueIn ?? 0,
    cueOut: safeCueOut,
    realEnd: body.realEnd,
    bpmConfidence: body.bpmConfidence ?? 0.8,
    energy: body.energy ?? 0.55,
    analyzed: true,
    peaks: Array.isArray(body.peaks) && body.peaks.length > 0 ? body.peaks : Array.from({ length: 240 }, () => 0.5),
    introPeaks: Array.isArray(body.introPeaks) && body.introPeaks.length > 0 ? body.introPeaks : Array.from({ length: 160 }, () => 0.5),
    outroPeaks: Array.isArray(body.outroPeaks) && body.outroPeaks.length > 0 ? body.outroPeaks : Array.from({ length: 160 }, () => 0.5),
  };

  saveCachedAnalysis(saved);
  propagateRealAnalysisToPlaylists(cleanStreamId, saved);

  return c.json({ ok: true, analysis: saved });
});
