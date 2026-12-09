import fs from 'node:fs';
import { Readable } from 'node:stream';
import { Hono } from 'hono';
import { getTikTokSource } from '../db/sqlite.js';
import {
  downloadTikTokVideoFile,
  ensureTikTokAudioCached,
  extractTikTokIdFromStreamId,
  isTikTokUrl,
  resolveTikTokResource,
  searchTikTokMusic,
} from '../services/tiktok.js';

export const tiktokRoutes = new Hono();

function sanitizeFilename(input: string): string {
  return input
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 110);
}

function buildAttachmentContentDisposition(rawFilename: string): string {
  const cleanUtf8 = sanitizeFilename(rawFilename) || 'AuraMix-TikTok.m4a';
  const asciiFallback =
    cleanUtf8
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/["\\]/g, '')
      .trim() || 'AuraMix-TikTok.m4a';
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(cleanUtf8)}`;
}

/**
 * POST /api/tiktok/resolve
 * Resolves any TikTok video, shortlink (vt.tiktok.com / vm.tiktok.com), sound, or @creator profile URL.
 */
tiktokRoutes.post('/resolve', async (c) => {
  try {
    const body = (await c.req.json()) as { url?: string };
    const url = (body?.url || '').trim();
    if (!url || !isTikTokUrl(url)) {
      return c.json(
        { error: 'Vui lòng dán đường dẫn TikTok hợp lệ (tiktok.com, vt.tiktok.com, vm.tiktok.com)' },
        400
      );
    }
    const resource = await resolveTikTokResource(url);
    if (!resource || resource.tracks.length === 0) {
      return c.json({ error: 'Không thể trích xuất âm thanh từ liên kết TikTok này' }, 404);
    }
    return c.json({ ok: true, resource });
  } catch (err) {
    return c.json(
      {
        error: err instanceof Error ? err.message : 'Trích xuất liên kết TikTok thất bại',
      },
      502
    );
  }
});

/**
 * GET /api/tiktok/trending
 * Returns viral TikTok music & remixes ready for instant 1-click Live DJ Mix.
 */
tiktokRoutes.get('/trending', async (c) => {
  const q = (c.req.query('q') || 'nhạc hot trend tiktok việt nam remix mới nhất').trim();
  const tracks = await searchTikTokMusic(q, 16);
  return c.json({ tracks });
});

/**
 * GET /api/tiktok/download-audio/:ttId
 * Downloads pure extracted TikTok audio (.m4a) with clean Artist - Title filename.
 */
tiktokRoutes.get('/download-audio/:ttId', async (c) => {
  const rawId = decodeURIComponent(c.req.param('ttId'));
  const ttId = extractTikTokIdFromStreamId(rawId);
  const meta = getTikTokSource(ttId);
  const urlHint = c.req.query('url') || meta?.sourceUrl;

  const cached = await ensureTikTokAudioCached(ttId, urlHint);
  if (!cached) {
    return c.json({ error: 'Không thể tải file âm thanh TikTok' }, 502);
  }

  const title = c.req.query('title') || meta?.title || `TikTok_${ttId}`;
  const artist = c.req.query('artist') || meta?.artist || 'TikTok';
  const ext = cached.mimeType.includes('mpeg') ? 'mp3' : 'm4a';
  const filename = sanitizeFilename(`${artist} - ${title}.${ext}`);

  const nodeStream = fs.createReadStream(cached.filePath);
  nodeStream.on('error', () => {});
  const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
  return new Response(webStream, {
    status: 200,
    headers: {
      'Content-Type': cached.mimeType,
      'Content-Length': String(cached.totalBytes),
      'Content-Disposition': buildAttachmentContentDisposition(filename),
      'Access-Control-Allow-Origin': '*',
    },
  });
});

/**
 * GET /api/tiktok/download-video/:ttId
 * Downloads full HD MP4 TikTok video to the user's PC!
 */
tiktokRoutes.get('/download-video/:ttId', async (c) => {
  const rawId = decodeURIComponent(c.req.param('ttId'));
  const ttId = extractTikTokIdFromStreamId(rawId);
  const meta = getTikTokSource(ttId);
  const urlHint = c.req.query('url') || meta?.sourceUrl;

  const mp4Path = await downloadTikTokVideoFile(ttId, urlHint);
  if (!mp4Path || !fs.existsSync(mp4Path)) {
    return c.json({ error: 'Không thể tải video TikTok lúc này' }, 502);
  }

  const stat = fs.statSync(mp4Path);
  const title = c.req.query('title') || meta?.title || `TikTok_${ttId}`;
  const artist = c.req.query('artist') || meta?.artist || 'TikTok';
  const filename = sanitizeFilename(`${artist} - ${title} (TikTok HD).mp4`);

  const nodeStream = fs.createReadStream(mp4Path);
  nodeStream.on('error', () => {});
  const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
  return new Response(webStream, {
    status: 200,
    headers: {
      'Content-Type': 'video/mp4',
      'Content-Length': String(stat.size),
      'Content-Disposition': buildAttachmentContentDisposition(filename),
      'Access-Control-Allow-Origin': '*',
    },
  });
});
