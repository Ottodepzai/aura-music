import { spawn } from 'node:child_process';
import { Hono } from 'hono';
import {
  downloadAudioToDiskCache,
  findCachedAudioFile,
  streamCachedFileResponse,
  teeStreamToDiskCache,
} from '../services/audioDiskCache.js';
import { getDemoSpec, getOrRenderDemoWav } from '../services/demoAudio.js';
import { lazyResolveVideoIdForTrack } from '../services/matcher.js';
import { getTikTokSource } from '../db/sqlite.js';
import {
  ensureTikTokAudioCached,
  extractTikTokIdFromStreamId,
  isTikTokStreamId,
} from '../services/tiktok.js';
import {
  enqueueStreamPrefetch,
  getOrBootstrapYtDlpRunner,
  getPrewarmedChunk,
  getYouTubeVideoTrack,
  invalidateCachedStreamUrl,
  isValidYouTubeVideoId,
  resolveDirectAudioUrl,
  type ResolvedStreamInfo,
} from '../services/youtube.js';

export const streamRoutes = new Hono();

// Eagerly warm up yt-dlp runner on server boot
void getOrBootstrapYtDlpRunner();

function sanitizeFilename(input: string): string {
  return input
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function buildAttachmentContentDisposition(rawFilename: string): string {
  const cleanUtf8 = sanitizeFilename(rawFilename) || 'AuraMix-Audio.m4a';
  const asciiFallback =
    cleanUtf8
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/["\\]/g, '')
      .trim() || 'AuraMix-Audio.m4a';
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(cleanUtf8)}`;
}

function parseByteRange(rangeHeader: string | undefined, totalLength: number): { start: number; end: number } | null {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.replace('bytes=', '').split(',')[0]?.trim() || '';
  const [startStr, endStr] = spec.split('-');
  let start = startStr ? Number.parseInt(startStr, 10) : 0;
  let end = endStr ? Number.parseInt(endStr, 10) : totalLength - 1;

  if (!startStr && endStr) {
    const suffixLen = Number.parseInt(endStr, 10);
    start = Math.max(0, totalLength - suffixLen);
    end = totalLength - 1;
  }

  if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= totalLength) {
    return null;
  }
  end = Math.min(totalLength - 1, Math.max(start, end));
  return { start, end };
}

function buildEffectiveUpstreamRange(
  clientRange: string | undefined,
  resolved: ResolvedStreamInfo
): string | undefined {
  if (resolved.requiresChunking) {
    if (!clientRange || !clientRange.startsWith('bytes=')) {
      const end = resolved.contentLength ? Math.min(resolved.contentLength - 1, 524287) : 524287;
      return `bytes=0-${end}`;
    }
    const spec = clientRange.replace('bytes=', '').split(',')[0]?.trim() || '0-';
    const [startStr, endStr] = spec.split('-');
    const start = Number.parseInt(startStr || '0', 10) || 0;
    if (!endStr) {
      const maxEnd = resolved.contentLength
        ? Math.min(resolved.contentLength - 1, start + 524287)
        : start + 524287;
      return `bytes=${start}-${maxEnd}`;
    }
    return clientRange;
  }
  return clientRange;
}

async function fetchUpstreamAudio(
  resolved: ResolvedStreamInfo,
  rangeHeader: string | undefined
): Promise<Response> {
  const headers: Record<string, string> = {
    ...resolved.httpHeaders,
  };
  const effectiveRange = buildEffectiveUpstreamRange(rangeHeader, resolved);
  if (effectiveRange) {
    headers.Range = effectiveRange;
  }
  return fetch(resolved.url, { headers });
}

streamRoutes.post('/prefetch', async (c) => {
  try {
    const body = (await c.req.json()) as { videoIds?: string[] };
    const list = Array.isArray(body?.videoIds) ? body.videoIds.slice(0, 3) : [];
    const queued = enqueueStreamPrefetch(list);
    return c.json({ ok: true, queued });
  } catch {
    return c.json({ ok: false, queued: [] }, 400);
  }
});

streamRoutes.get('/resolve-play', async (c) => {
  const rawId = (c.req.query('id') || '').trim();
  const title = (c.req.query('title') || '').trim();
  const artist = (c.req.query('artist') || '').trim();
  const duration = Number.parseFloat(c.req.query('duration') || '0') || undefined;

  if (rawId.startsWith('demo:')) {
    return c.json({
      ok: true,
      videoId: rawId,
      extractor: 'demo-wav',
      mimeType: 'audio/wav',
      streamUrl: `/api/stream/${encodeURIComponent(rawId)}`,
    });
  }

  if (isTikTokStreamId(rawId)) {
    const cached = await ensureTikTokAudioCached(rawId);
    if (!cached) {
      return c.json({ ok: false, error: 'Could not extract TikTok audio stream' }, 502);
    }
    return c.json({
      ok: true,
      videoId: rawId,
      extractor: 'tiktok-audio',
      mimeType: cached.mimeType,
      contentLength: cached.totalBytes,
      streamUrl: `/api/stream/${encodeURIComponent(rawId)}`,
    });
  }

  const videoId = await lazyResolveVideoIdForTrack({ rawId, title, artist, duration });
  if (!videoId) {
    return c.json({ ok: false, error: 'Could not find a matching playable YouTube audio track' }, 404);
  }

  const cachedDisk = findCachedAudioFile(videoId);
  if (cachedDisk) {
    return c.json({
      ok: true,
      videoId,
      extractor: 'yt-dlp-disk-cache',
      mimeType: cachedDisk.mimeType,
      contentLength: cachedDisk.totalBytes,
      streamUrl: `/api/stream/${encodeURIComponent(videoId)}`,
    });
  }

  const resolved = await resolveDirectAudioUrl(videoId);
  if (!resolved) {
    const runner = await getOrBootstrapYtDlpRunner();
    if (runner) {
      const diskFallback = await downloadAudioToDiskCache(videoId, runner);
      if (diskFallback) {
        return c.json({
          ok: true,
          videoId,
          extractor: 'yt-dlp-disk-cache',
          mimeType: diskFallback.mimeType,
          contentLength: diskFallback.totalBytes,
          streamUrl: `/api/stream/${encodeURIComponent(videoId)}`,
        });
      }
    }
    return c.json({ ok: false, error: `Extractor failed to resolve audio URL for ${videoId}` }, 502);
  }

  return c.json({
    ok: true,
    videoId,
    extractor: resolved.extractor,
    mimeType: resolved.mimeType,
    contentLength: resolved.contentLength,
    streamUrl: `/api/stream/${encodeURIComponent(videoId)}`,
  });
});

/**
 * GET /api/stream/:id
 * Self-healing 3-tier stream pipeline:
 *  Tier 0: Instant local LRU disk cache hit (`apps/api/.cache/audio/<videoId>.*`)
 *  Tier 1: `yt-dlp -j` direct CDN URL proxy (cached 30 min) with Range forwarding
 *  Tier 2: Automatic `yt-dlp -o` disk-cache download + HTTP 206 file streamer if YouTube returns 403 or HLS m3u8
 */
streamRoutes.get('/:id', async (c) => {
  const rawId = decodeURIComponent(c.req.param('id'));
  const rangeHeader = c.req.header('range') ?? c.req.header('Range');
  const titleHint = c.req.query('title') || undefined;
  const artistHint = c.req.query('artist') || undefined;
  const durationHint = c.req.query('duration') ? Number.parseFloat(c.req.query('duration')!) : undefined;
  const trackIdHint = c.req.query('trackId') || rawId;
  // ?full=1 => background analysis / Offline Vault: NEVER serve bounded 512KB chunks
  const wantFull = c.req.query('full') === '1';

  try {
    // 1. Studio Demo WAV Track with exact HTTP 206 Range slicing
    if (rawId.startsWith('demo:')) {
      const wavBuf = getOrRenderDemoWav(rawId);
      if (!wavBuf) {
        return c.json({ error: 'Demo track not found', videoId: rawId }, 404);
      }
      const total = wavBuf.byteLength;
      const range = parseByteRange(rangeHeader, total);

      if (range) {
        const chunk = wavBuf.subarray(range.start, range.end + 1);
        return new Response(new Uint8Array(chunk), {
          status: 206,
          headers: {
            'Content-Type': 'audio/wav',
            'Content-Length': String(chunk.byteLength),
            'Content-Range': `bytes ${range.start}-${range.end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Expose-Headers':
              'Content-Range, Accept-Ranges, Content-Length, X-Resolved-Video-Id, X-Audio-Extractor',
            'X-Resolved-Video-Id': rawId,
            'X-Audio-Extractor': 'demo-wav',
            'Cache-Control': 'public, max-age=3600',
          },
        });
      }

      return new Response(new Uint8Array(wavBuf), {
        status: 200,
        headers: {
          'Content-Type': 'audio/wav',
          'Content-Length': String(total),
          'Accept-Ranges': 'bytes',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers':
            'Content-Range, Accept-Ranges, Content-Length, X-Resolved-Video-Id, X-Audio-Extractor',
          'X-Resolved-Video-Id': rawId,
          'X-Audio-Extractor': 'demo-wav',
          'Cache-Control': 'public, max-age=3600',
        },
      });
    }

    // 1b. Direct TikTok Audio Stream (`tt:<tiktokId>`) with HTTP 206 Range seeking
    if (isTikTokStreamId(rawId) || isTikTokStreamId(trackIdHint)) {
      const targetTt = isTikTokStreamId(rawId) ? rawId : trackIdHint;
      const ttCached = await ensureTikTokAudioCached(targetTt);
      if (!ttCached) {
        return c.json({ error: 'Unable to extract TikTok audio stream', rawId }, 502);
      }
      return streamCachedFileResponse(ttCached, rangeHeader, targetTt, 'tiktok-audio');
    }

    // 2. Resolve or verify 11-character YouTube videoId
    const stripped = rawId.replace(/^(ytm:|yt:|sp:|tiktok:)/, '');
    let videoId: string | null =
      !rawId.startsWith('sp:') && isValidYouTubeVideoId(stripped) ? stripped : null;

    if (!videoId) {
      videoId = await lazyResolveVideoIdForTrack({
        rawId: trackIdHint,
        title: titleHint,
        artist: artistHint,
        duration: durationHint,
      });
    }

    if (!videoId) {
      const msg = `Could not resolve a YouTube videoId for "${titleHint || rawId}"`;
      console.error(`[StreamAPI] ${msg}`);
      return c.json({ error: msg, rawId }, 404);
    }

    // Tier 0: Serve immediately (< 5ms) from local LRU disk cache if already cached
    const existingDiskFile = findCachedAudioFile(videoId);
    if (existingDiskFile) {
      return streamCachedFileResponse(existingDiskFile, rangeHeader, videoId);
    }

    // Tier 0.5: Serve initial bounded Range requests from RAM prewarmed 512KB chunk ONLY when client
    // explicitly asks for a bounded sub-range <= 512KB. For open-ended `Range: bytes=0-` (<audio> streaming),
    // stream the full unbroken yt-dlp upstream response (and tee to disk cache!) so <audio> never stalls
    // or reconnects at the 512KB boundary during playback or DJ crossfades!
    const prewarmed = wantFull ? undefined : getPrewarmedChunk(videoId);
    if (
      prewarmed &&
      prewarmed.totalLength &&
      rangeHeader?.startsWith('bytes=0-') &&
      rangeHeader.trim() !== 'bytes=0-'
    ) {
      const parsedReq = parseByteRange(rangeHeader, prewarmed.totalLength);
      const reqEnd = rangeHeader.trim() === 'bytes=0-'
        ? prewarmed.data.byteLength - 1
        : parsedReq
          ? parsedReq.end
          : -1;

      if (reqEnd >= 0 && reqEnd < prewarmed.data.byteLength) {
        const slice = prewarmed.data.subarray(0, reqEnd + 1);
        return new Response(slice, {
          status: 206,
          headers: {
            'Content-Type': prewarmed.mimeType,
            'Content-Length': String(slice.byteLength),
            'Content-Range': `bytes 0-${reqEnd}/${prewarmed.totalLength}`,
            'Accept-Ranges': 'bytes',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'Range, Content-Type, Accept',
            'Access-Control-Expose-Headers':
              'Content-Range, Accept-Ranges, Content-Length, X-Resolved-Video-Id, X-Audio-Extractor',
            'X-Resolved-Video-Id': videoId,
            'X-Audio-Extractor': 'ram-prefetch',
          },
        });
      }
    }

    // Tier 1: Fast-first URL extraction (races in-process Innertube <=1.5s against yt-dlp -g)
    //  - full mode demands an unrestricted yt-dlp URL (no SABR 512KB chunking)
    let resolved = wantFull
      ? await resolveDirectAudioUrl(videoId, false, true)
      : await resolveDirectAudioUrl(videoId);

    if (wantFull && resolved?.requiresChunking) {
      resolved = null; // never hand a truncated chunk to the full-duration analyzer
    }

    if (!resolved && wantFull) {
      // Full-file guarantee: download to disk cache and serve the complete file
      const runnerFull = await getOrBootstrapYtDlpRunner();
      if (runnerFull) {
        const diskFull = await downloadAudioToDiskCache(videoId, runnerFull);
        if (diskFull) return streamCachedFileResponse(diskFull, rangeHeader, videoId);
      }
    }

    if (!resolved && titleHint) {
      const rematchedId = await lazyResolveVideoIdForTrack({
        rawId: trackIdHint,
        title: titleHint,
        artist: artistHint,
        duration: durationHint,
        forceRefresh: true,
      });
      if (rematchedId && rematchedId !== videoId) {
        videoId = rematchedId;
        resolved = await resolveDirectAudioUrl(videoId, false, wantFull);
      }
    }

    if (resolved) {
      let upstream = await fetchUpstreamAudio(resolved, rangeHeader);

      if (upstream.status === 403 || upstream.status === 401 || upstream.status === 410) {
        console.warn(
          `[StreamAPI] Upstream ${upstream.status} on ${resolved.extractor} URL for ${videoId}; upgrading to fresh yt-dlp URL...`
        );
        await upstream.body?.cancel().catch(() => {});
        invalidateCachedStreamUrl(videoId);
        // Upgrade straight to full yt-dlp URL if Innertube hit SABR 403 past 512KB!
        const refreshed = await resolveDirectAudioUrl(videoId, true, true);
        if (refreshed) {
          resolved = refreshed;
          upstream = await fetchUpstreamAudio(resolved, rangeHeader);
        }
      }

      const contentType = upstream.headers.get('content-type') || resolved.mimeType || 'audio/mp4';
      const validAudioStatus = upstream.ok || upstream.status === 206;
      const validAudioMime = !contentType.includes('text/html') && !contentType.includes('text/plain');

      if (validAudioStatus && validAudioMime) {
        const responseHeaders = new Headers();
        responseHeaders.set('Content-Type', contentType);
        responseHeaders.set('Accept-Ranges', 'bytes');
        responseHeaders.set('Access-Control-Allow-Origin', '*');
        responseHeaders.set('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
        responseHeaders.set(
          'Access-Control-Expose-Headers',
          'Content-Range, Accept-Ranges, Content-Length, X-Resolved-Video-Id, X-Audio-Extractor'
        );
        responseHeaders.set('X-Resolved-Video-Id', videoId);
        responseHeaders.set('X-Audio-Extractor', resolved.extractor);

        const contentLength = upstream.headers.get('content-length');
        if (contentLength) responseHeaders.set('Content-Length', contentLength);

        const contentRange = upstream.headers.get('content-range');
        if (contentRange) responseHeaders.set('Content-Range', contentRange);

        const isFullStartStream =
          resolved.extractor === 'yt-dlp' &&
          (!rangeHeader || rangeHeader.trim() === 'bytes=0-') &&
          Boolean(upstream.body);
        const totalExpected = contentLength ? Number.parseInt(contentLength, 10) : resolved.contentLength;
        const bodyStream =
          isFullStartStream && upstream.body
            ? teeStreamToDiskCache(upstream.body, videoId, contentType, totalExpected)
            : upstream.body;

        return new Response(bodyStream, {
          status: upstream.status,
          headers: responseHeaders,
        });
      }

      console.warn(
        `[StreamAPI] Direct upstream failed for ${videoId} (status=${upstream.status}, type=${contentType}); falling back to yt-dlp disk cache!`
      );
      await upstream.body?.cancel().catch(() => {});
    }

    // Tier 2: Self-Healing Disk Cache Fallback (`yt-dlp -o apps/api/.cache/audio/<videoId>.%(ext)s`)
    const runner = await getOrBootstrapYtDlpRunner();
    if (runner) {
      const diskCached = await downloadAudioToDiskCache(videoId, runner);
      if (diskCached) {
        return streamCachedFileResponse(diskCached, rangeHeader, videoId);
      }
    }

    const reason = !runner
      ? 'Neither yt-dlp binary nor youtubei.js could extract stream (yt-dlp missing)'
      : `All extractors (direct URL & yt-dlp disk cache) failed for videoId=${videoId}`;
    console.error(`[StreamAPI] 502 Error: ${reason}`);
    return c.json({ error: reason, videoId, ytDlpAvailable: Boolean(runner) }, 502);
  } catch (err) {
    const stackOrMsg = err instanceof Error ? err.stack || err.message : String(err);
    console.error(`[StreamAPI] Unhandled exception streaming ${rawId}:`, stackOrMsg);
    return c.json(
      {
        error: err instanceof Error ? err.message : 'Unexpected stream proxy error',
        detail: stackOrMsg,
        rawId,
      },
      502
    );
  }
});

let ffmpegChecked = false;
let ffmpegAvailable = false;

async function hasFfmpeg(): Promise<boolean> {
  if (ffmpegChecked) return ffmpegAvailable;
  ffmpegChecked = true;
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', ['-version']);
    proc.on('error', () => {
      ffmpegAvailable = false;
      resolve(false);
    });
    proc.on('close', (code) => {
      ffmpegAvailable = code === 0;
      resolve(ffmpegAvailable);
    });
  });
}

export const downloadRoutes = new Hono();

downloadRoutes.get('/:id', async (c) => {
  const rawId = decodeURIComponent(c.req.param('id'));
  let title = c.req.query('title') || '';
  let artist = c.req.query('artist') || '';
  const album = c.req.query('album') || 'AuraMix';
  const requestedFormat = (c.req.query('format') || 'm4a').toLowerCase();

  if (rawId.startsWith('demo:')) {
    const spec = getDemoSpec(rawId);
    const wav = getOrRenderDemoWav(rawId);
    if (!spec || !wav) return c.json({ error: 'Demo track not found' }, 404);
    const filename = sanitizeFilename(`${spec.artist} - ${spec.title}.wav`);
    return new Response(new Uint8Array(wav), {
      status: 200,
      headers: {
        'Content-Type': 'audio/wav',
        'Content-Length': String(wav.byteLength),
        'Content-Disposition': buildAttachmentContentDisposition(filename),
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  if (isTikTokStreamId(rawId)) {
    const ttId = extractTikTokIdFromStreamId(rawId);
    const meta = getTikTokSource(ttId);
    const ttCached = await ensureTikTokAudioCached(ttId);
    if (!ttCached) {
      return c.json({ error: 'Could not download TikTok audio file' }, 502);
    }
    const finalTitle = title || meta?.title || `TikTok_${ttId}`;
    const finalArtist = artist || meta?.artist || 'TikTok';
    const ext = ttCached.mimeType.includes('mpeg') ? 'mp3' : 'm4a';
    const filename = sanitizeFilename(`${finalArtist} - ${finalTitle}.${ext}`);
    const resp = streamCachedFileResponse(ttCached, undefined, rawId, 'tiktok-audio');
    resp.headers.set('Content-Disposition', buildAttachmentContentDisposition(filename));
    return resp;
  }

  let videoId = rawId.replace(/^(ytm:|yt:|sp:|tiktok:)/, '');
  if (rawId.startsWith('sp:') || !isValidYouTubeVideoId(videoId)) {
    const lazy = await lazyResolveVideoIdForTrack({ rawId, title, artist });
    if (lazy) videoId = lazy;
  }
  if (!isValidYouTubeVideoId(videoId)) {
    return c.json({ error: 'Could not resolve a downloadable audio track' }, 404);
  }

  if (!title || !artist) {
    const meta = await getYouTubeVideoTrack(videoId);
    if (meta) {
      title = title || meta.title;
      artist = artist || meta.artist;
    }
  }
  title = title || videoId;
  artist = artist || 'AuraMix';

  // Tier 0: Serve immediately from local disk cache if already cached
  const diskCached = findCachedAudioFile(videoId);
  if (diskCached && requestedFormat !== 'mp3') {
    const ext = diskCached.mimeType.includes('webm') ? 'webm' : 'm4a';
    const filename = sanitizeFilename(`${artist} - ${title}.${ext}`);
    const resp = streamCachedFileResponse(diskCached, undefined, videoId);
    resp.headers.set('Content-Disposition', buildAttachmentContentDisposition(filename));
    return resp;
  }

  // Primary High-Speed Full Download: use yt-dlp chunked downloader (--http-chunk-size 10M) to bypass
  // YouTube CDN single-connection throttling (~40KB/s -> full line speed in ~1.2s!) and cache permanently!
  const runner = await getOrBootstrapYtDlpRunner();
  if (runner && requestedFormat !== 'mp3') {
    const downloaded = await downloadAudioToDiskCache(videoId, runner);
    if (downloaded) {
      const ext = downloaded.mimeType.includes('webm') ? 'webm' : 'm4a';
      const filename = sanitizeFilename(`${artist} - ${title}.${ext}`);
      const resp = streamCachedFileResponse(downloaded, undefined, videoId);
      resp.headers.set('Content-Disposition', buildAttachmentContentDisposition(filename));
      return resp;
    }
  }

  // Secondary / MP3 transcode fallback via direct yt-dlp URL
  let resolved = await resolveDirectAudioUrl(videoId, false, true);
  if (resolved?.requiresChunking) {
    resolved = null;
  }

  const canTranscode = await hasFfmpeg();
  if (resolved && canTranscode && requestedFormat === 'mp3') {
    const filename = sanitizeFilename(`${artist} - ${title}.mp3`);
    const ff = spawn('ffmpeg', [
      '-i',
      resolved.url,
      '-vn',
      '-acodec',
      'libmp3lame',
      '-q:a',
      '2',
      '-metadata',
      `title=${title}`,
      '-metadata',
      `artist=${artist}`,
      '-metadata',
      `album=${album}`,
      '-f',
      'mp3',
      'pipe:1',
    ]);

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        ff.stdout.on('data', (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
        ff.stdout.on('end', () => controller.close());
        ff.on('error', (err) => controller.error(err));
      },
      cancel() {
        ff.kill();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Content-Disposition': buildAttachmentContentDisposition(filename),
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  if (resolved) {
    try {
      let upstream = await fetch(resolved.url, {
        headers: resolved.httpHeaders,
      });
      if (upstream.status === 403 || upstream.status === 401 || upstream.status === 410) {
        await upstream.body?.cancel().catch(() => {});
        invalidateCachedStreamUrl(videoId);
        const refreshed = await resolveDirectAudioUrl(videoId, true, true);
        if (refreshed) {
          resolved = refreshed;
          upstream = await fetch(resolved.url, { headers: resolved.httpHeaders });
        }
      }

      const ct = upstream.headers.get('content-type') || resolved.mimeType || 'audio/mp4';
      const clRaw = upstream.headers.get('content-length');
      const clBytes = clRaw ? Number.parseInt(clRaw, 10) : (resolved.contentLength ?? 0);
      const validBody =
        upstream.ok &&
        Boolean(upstream.body) &&
        !ct.includes('text/html') &&
        !ct.includes('text/plain') &&
        clBytes > 16384;

      if (validBody && upstream.body) {
        const ext = ct.includes('webm') ? 'webm' : 'm4a';
        const filename = sanitizeFilename(`${artist} - ${title}.${ext}`);
        const headers = new Headers({
          'Content-Type': ct,
          'Content-Length': String(clBytes),
          'Content-Disposition': buildAttachmentContentDisposition(filename),
          'Access-Control-Allow-Origin': '*',
        });
        const teedBody = teeStreamToDiskCache(upstream.body, videoId, ct, clBytes);
        return new Response(teedBody, {
          status: 200,
          headers,
        });
      }
      await upstream.body?.cancel().catch(() => {});
    } catch {
      // Fall through to Tier 2 yt-dlp direct disk download
    }
  }

  return c.json({ error: 'Could not download audio stream for this track' }, 502);
});
