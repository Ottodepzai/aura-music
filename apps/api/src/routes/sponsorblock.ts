import type { SponsorSegment } from '@auramix/shared';
import { Hono } from 'hono';
import { getCachedSponsorSegments, saveCachedSponsorSegments } from '../db/sqlite.js';
import { isValidYouTubeVideoId } from '../services/youtube.js';

export const sponsorBlockRoutes = new Hono();

const CATEGORIES = JSON.stringify([
  'music_offtopic',
  'sponsor',
  'selfpromo',
  'interaction',
]);

function mergeSegments(raw: SponsorSegment[]): SponsorSegment[] {
  if (raw.length <= 1) return raw;
  const sorted = [...raw].sort((a, b) => a.start - b.start);
  const merged: SponsorSegment[] = [];
  for (const seg of sorted) {
    const last = merged[merged.length - 1];
    if (last && seg.start <= last.end + 0.5) {
      last.end = Math.max(last.end, seg.end);
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

sponsorBlockRoutes.get('/:videoId', async (c) => {
  const rawId = c.req.param('videoId') || '';
  const videoId = rawId.replace(/^(ytm:|yt:|sp:)/, '').trim();

  if (!isValidYouTubeVideoId(videoId)) {
    return c.json({ videoId, segments: [] satisfies SponsorSegment[] });
  }

  const cached = getCachedSponsorSegments(videoId);
  if (cached) {
    return c.json({ videoId, segments: cached, cached: true });
  }

  try {
    const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(
      videoId
    )}&categories=${encodeURIComponent(CATEGORIES)}`;
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'AuraMixUltimate/1.0' },
      signal: AbortSignal.timeout(3500),
    });

    if (resp.status === 404) {
      saveCachedSponsorSegments(videoId, []);
      return c.json({ videoId, segments: [] satisfies SponsorSegment[] });
    }

    if (!resp.ok) {
      return c.json({ videoId, segments: [] satisfies SponsorSegment[] });
    }

    const data = (await resp.json()) as Array<{
      category?: string;
      segment?: [number, number];
      segments?: [number, number] | Array<[number, number]>;
      UUID?: string;
      actionType?: string;
    }>;

    const extracted: SponsorSegment[] = [];
    for (const item of Array.isArray(data) ? data : []) {
      if (item.actionType && item.actionType !== 'skip') continue;
      const cat = item.category || 'music_offtopic';
      const pair = Array.isArray(item.segment)
        ? item.segment
        : Array.isArray(item.segments) && typeof item.segments[0] === 'number'
          ? (item.segments as [number, number])
          : null;

      if (pair && pair.length >= 2) {
        const start = Number(pair[0]);
        const end = Number(pair[1]);
        if (Number.isFinite(start) && Number.isFinite(end) && end - start >= 1.5 && start >= 0) {
          extracted.push({
            start: Number(start.toFixed(2)),
            end: Number(end.toFixed(2)),
            category: cat,
            uuid: item.UUID,
          });
        }
      }
    }

    const merged = mergeSegments(extracted);
    saveCachedSponsorSegments(videoId, merged);
    return c.json({ videoId, segments: merged });
  } catch {
    return c.json({ videoId, segments: [] satisfies SponsorSegment[] });
  }
});
