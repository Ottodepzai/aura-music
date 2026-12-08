import { Hono } from 'hono';
import { resolveOfficialSquareArtwork, upgradeToHighResSquareUrl } from '../services/artwork.js';

export const coverRoutes = new Hono();

interface CachedImage {
  data: Uint8Array;
  contentType: string;
  expiresAt: number;
}

const imageCache = new Map<string, CachedImage>();
const MAX_CACHE_ITEMS = 240;

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildFallbackSvg(
  title: string,
  artist: string,
  c0 = '#6D5BFF',
  c1 = '#080B18',
  c2 = '#38BDF8'
): string {
  const safeTitle = escapeXml(title.slice(0, 28));
  const safeArtist = escapeXml(artist.slice(0, 32));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${escapeXml(c0)}"/>
      <stop offset="52%" stop-color="${escapeXml(c1)}"/>
      <stop offset="100%" stop-color="${escapeXml(c2)}"/>
    </linearGradient>
    <radialGradient id="glow" cx="72%" cy="28%" r="60%">
      <stop offset="0%" stop-color="${escapeXml(c2)}" stop-opacity="0.65"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <rect width="512" height="512" fill="url(#glow)"/>
  <circle cx="256" cy="224" r="126" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="2"/>
  <circle cx="256" cy="224" r="92" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="1.5"/>
  <circle cx="256" cy="224" r="46" fill="rgba(0,0,0,0.38)" stroke="rgba(255,255,255,0.25)" stroke-width="2"/>
  <circle cx="256" cy="224" r="10" fill="#ffffff" fill-opacity="0.85"/>
  <text x="36" y="428" fill="#ffffff" font-family="Syne, Outfit, system-ui, sans-serif" font-weight="800" font-size="28" letter-spacing="-0.5">${safeTitle}</text>
  <text x="36" y="464" fill="rgba(255,255,255,0.76)" font-family="Plus Jakarta Sans, system-ui, sans-serif" font-weight="500" font-size="18">${safeArtist}</text>
</svg>`;
}

/**
 * Wraps a 4:3/16:9 YouTube thumbnail buffer in an inline 512x512 1:1 square SVG crop
 * that trims both top/bottom `hqdefault` letterbox black bars (12.5%) and left/right 16:9 wings,
 * while staying 100% CORS-clean for WebGL2 / Canvas `getImageData` color extraction.
 */
function buildSquareCroppedYoutubeSvg(bytes: Uint8Array, mimeType: string): Uint8Array {
  const b64 = Buffer.from(bytes).toString('base64');
  const safeMime = mimeType.includes('webp')
    ? 'image/webp'
    : mimeType.includes('png')
      ? 'image/png'
      : 'image/jpeg';
  // 480x360 hqdefault has active 16:9 content in 480x270 (45px black bars top/bottom).
  // Scaling 270px -> 512px => full image 910x683 centered at (256, 256) => (-199, -85.5).
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <image href="data:${safeMime};base64,${b64}" x="-199" y="-86" width="910" height="684" preserveAspectRatio="none"/>
</svg>`;
  return new TextEncoder().encode(svg);
}

coverRoutes.get('/artwork', (c) => {
  const title = c.req.query('title') || 'AuraMix';
  const artist = c.req.query('artist') || 'Aether Studio';
  const c0 = c.req.query('c0') || '#6D5BFF';
  const c1 = c.req.query('c1') || '#080B18';
  const c2 = c.req.query('c2') || '#38BDF8';
  const svg = buildFallbackSvg(title, artist, c0, c1, c2);

  return new Response(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'public, max-age=86400',
    },
  });
});

/** On-demand official square artwork resolver endpoint */
coverRoutes.get('/resolve', async (c) => {
  const id = c.req.query('id') || '';
  const title = c.req.query('title') || '';
  const artist = c.req.query('artist') || '';
  const spotifyId = c.req.query('spotifyId') || undefined;
  const streamId = c.req.query('streamId') || '';
  const resolved = await resolveOfficialSquareArtwork({
    id: id || `tmp:${title}`,
    streamId,
    spotifyId,
    source: spotifyId ? 'spotify' : 'ytm',
    title,
    artist,
    album: '',
    duration: 210,
    coverUrl: '',
    bpm: 120,
    camelotKey: '8A',
    addedAt: '',
  });
  return c.json(resolved);
});

coverRoutes.get('/', async (c) => {
  const rawParam = c.req.query('url');
  const forceSquare = c.req.query('square') === '1';

  if (!rawParam || !/^https?:\/\//i.test(rawParam)) {
    const svg = buildFallbackSvg('AuraMix', 'Aetherial Audio');
    return new Response(svg, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      },
    });
  }

  const rawUrl = upgradeToHighResSquareUrl(rawParam);
  const isYoutubeFrame = /ytimg\.com|img\.youtube\.com/i.test(rawUrl);
  const cacheKey = `${rawUrl}::sq=${forceSquare && isYoutubeFrame ? 1 : 0}`;

  const now = Date.now();
  const cached = imageCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return new Response(cached.data, {
      status: 200,
      headers: {
        'Content-Type': cached.contentType,
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  }

  try {
    const upstream = await fetch(rawUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(4500),
    });

    if (!upstream.ok) {
      throw new Error(`Upstream image status ${upstream.status}`);
    }

    const arrayBuffer = await upstream.arrayBuffer();
    const rawBytes = new Uint8Array(arrayBuffer);
    const upstreamType = upstream.headers.get('content-type') || 'image/jpeg';

    const shouldCropYt = forceSquare && isYoutubeFrame;
    const outBytes = shouldCropYt ? buildSquareCroppedYoutubeSvg(rawBytes, upstreamType) : rawBytes;
    const outType = shouldCropYt ? 'image/svg+xml; charset=utf-8' : upstreamType;

    if (imageCache.size >= MAX_CACHE_ITEMS) {
      const oldestKey = imageCache.keys().next().value;
      if (oldestKey) imageCache.delete(oldestKey);
    }
    imageCache.set(cacheKey, {
      data: outBytes,
      contentType: outType,
      expiresAt: now + 24 * 3600_000,
    });

    return new Response(outBytes, {
      status: 200,
      headers: {
        'Content-Type': outType,
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  } catch {
    const svg = buildFallbackSvg('AuraMix', 'Album Cover');
    return new Response(svg, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      },
    });
  }
});
