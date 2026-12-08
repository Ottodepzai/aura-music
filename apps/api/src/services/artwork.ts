import type { Track } from '@auramix/shared';
import { getCachedArtwork, saveCachedArtwork } from '../db/sqlite.js';
import { isValidYouTubeVideoId, wrapCoverProxy } from './youtube.js';

export interface ResolvedTrackArtwork {
  coverUrl: string; // CORS-proxied /api/cover?... URL ready for <img> & WebGL/Canvas
  rawSquareUrl: string; // Upstream high-res 1:1 square image URL
  provider: 'spotify' | 'itunes' | 'deezer' | 'ytm-square' | 'yt-cropped' | 'svg';
  albumName?: string;
}

/** Extracts the raw upstream HTTP URL from a `/api/cover?url=...` proxy string */
export function unwrapCoverProxyUrl(url?: string | null): string {
  if (!url) return '';
  if (!url.startsWith('/api/cover')) return url;
  try {
    const parsed = new URL(url, 'http://localhost');
    return parsed.searchParams.get('url') || '';
  } catch {
    return '';
  }
}

/** Upgrades upstream artwork URLs to their crisp high-resolution square variants */
export function upgradeToHighResSquareUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  return rawUrl
    .replace(/100x100bb/g, '600x600bb')
    .replace(/=w\d+-h\d+[^&]*/, '=w544-h544-l90-rj');
}

/** True ONLY for verified 1:1 official music catalog square album covers (never 16:9 ytimg video frames) */
export function isOfficialSquareAlbumUrl(rawUrl: string): boolean {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return false;
  if (/ytimg\.com|img\.youtube\.com/i.test(rawUrl)) return false;
  return (
    /scdn\.co|spotifycdn\.com/i.test(rawUrl) ||
    /mzstatic\.com/i.test(rawUrl) ||
    /dzcdn\.net/i.test(rawUrl) ||
    /lh3\.googleusercontent\.com/i.test(rawUrl)
  );
}

function normalizeMatchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\((?:official|lyric|audio|mv|video|lofi|remix|ver|version|live)[^)]*\)/gi, '')
    .replace(/\[(?:official|lyric|audio|mv|video|lofi|remix|ver|version|live)[^\]]*\]/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanSearchTerms(title: string, artist: string): { cleanTitle: string; primaryArtist: string; query: string } {
  const cleanTitle = title
    .replace(/\s*\((?:feat\.?|ft\.?|official|lofi|orinn|remix|ver\.?|version|live)[^)]*\)/gi, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s+-\s+(?:official|lyric|lofi|mv).*$/i, '')
    .trim() || title.trim();
  const primaryArtist =
    artist
      .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0]
      ?.trim() || artist.trim();
  return {
    cleanTitle,
    primaryArtist,
    query: `${cleanTitle} ${primaryArtist}`.trim(),
  };
}

function scoreCatalogMatch(
  wantTitle: string,
  wantArtist: string,
  gotTitle?: string,
  gotArtist?: string
): number {
  const wt = normalizeMatchText(wantTitle);
  const wa = normalizeMatchText(wantArtist);
  const gt = normalizeMatchText(gotTitle || '');
  const ga = normalizeMatchText(gotArtist || '');
  if (!gt) return 0;

  let score = 0;
  if (gt === wt) score += 65;
  else if (gt.includes(wt) || wt.includes(gt)) score += 45;
  else {
    const tokens = wt.split(' ').filter((w) => w.length >= 2);
    const hits = tokens.filter((tok) => gt.includes(tok)).length;
    if (tokens.length > 0) score += (hits / tokens.length) * 38;
  }

  if (wa && ga) {
    if (ga === wa || ga.includes(wa) || wa.includes(ga)) score += 35;
  }
  return score;
}

async function querySpotifyTrackOembedRaw(
  spotifyId: string,
  timeoutMs = 2000
): Promise<string | null> {
  if (!/^[A-Za-z0-9]{22}$/.test(spotifyId)) return null;
  try {
    const resp = await fetch(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${spotifyId}`)}`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as { thumbnail_url?: string };
    if (json.thumbnail_url && /^https?:\/\//i.test(json.thumbnail_url)) {
      return upgradeToHighResSquareUrl(json.thumbnail_url);
    }
  } catch {
    // timeout or network failure
  }
  return null;
}

async function queryItunesSquareArtwork(
  title: string,
  artist: string,
  timeoutMs = 2000
): Promise<{ squareUrl: string; albumName?: string; score: number } | null> {
  const { cleanTitle, primaryArtist, query } = cleanSearchTerms(title, artist);
  if (!query) return null;
  try {
    const resp = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=5`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
      }>;
    };
    let best: { squareUrl: string; albumName?: string; score: number } | null = null;
    for (const item of json.results ?? []) {
      if (!item.artworkUrl100) continue;
      const sc = scoreCatalogMatch(cleanTitle, primaryArtist, item.trackName, item.artistName);
      if (sc >= 38 && (!best || sc > best.score)) {
        best = {
          squareUrl: item.artworkUrl100.replace(/100x100bb/g, '600x600bb'),
          albumName: item.collectionName,
          score: sc,
        };
      }
    }
    return best;
  } catch {
    return null;
  }
}

async function queryDeezerSquareArtwork(
  title: string,
  artist: string,
  timeoutMs = 2000
): Promise<{ squareUrl: string; albumName?: string; score: number } | null> {
  const { cleanTitle, primaryArtist, query } = cleanSearchTerms(title, artist);
  if (!query) return null;
  try {
    const resp = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=5`,
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as {
      data?: Array<{
        title?: string;
        artist?: { name?: string };
        album?: { title?: string; cover_xl?: string; cover_big?: string };
      }>;
    };
    let best: { squareUrl: string; albumName?: string; score: number } | null = null;
    for (const item of json.data ?? []) {
      const art = item.album?.cover_xl || item.album?.cover_big;
      if (!art) continue;
      const sc = scoreCatalogMatch(cleanTitle, primaryArtist, item.title, item.artist?.name);
      if (sc >= 38 && (!best || sc > best.score)) {
        best = {
          squareUrl: art,
          albumName: item.album?.title,
          score: sc,
        };
      }
    }
    return best;
  } catch {
    return null;
  }
}

function buildTrackCacheKey(track: Pick<Track, 'id' | 'spotifyId' | 'title' | 'artist'>): string {
  const spId = track.spotifyId || (track.id.startsWith('sp:') ? track.id.slice(3) : '');
  if (/^[A-Za-z0-9]{22}$/.test(spId)) return `sp:${spId}`;
  if (track.id && !track.id.startsWith('local:')) return `id:${track.id}`;
  return `meta:${normalizeMatchText(track.title)}::${normalizeMatchText(track.artist)}`;
}

/**
 * Resolves a razor-sharp 1:1 official square album avatar for ANY track:
 *  1. Existing distinct official Spotify / Apple / Deezer / YTM square artwork
 *  2. Parallel 2s-timeout race across Spotify Track oEmbed, iTunes 600x600bb, and Deezer cover_xl/cover_big
 *  3. Fallback to YTM w544-h544 square thumbnail or center-cropped 1:1 YouTube `/api/cover?square=1`
 * Permanently cached in SQLite `artwork_cache`.
 */
export async function resolveOfficialSquareArtwork(
  track: Track,
  playlistCoverUrl?: string
): Promise<ResolvedTrackArtwork> {
  if (track.source === 'demo' || track.source === 'local') {
    return {
      coverUrl: track.coverUrl,
      rawSquareUrl: track.coverUrl,
      provider: 'svg',
      albumName: track.album,
    };
  }

  const rawPlaylistCover = upgradeToHighResSquareUrl(unwrapCoverProxyUrl(playlistCoverUrl));
  const cacheKey = buildTrackCacheKey(track);

  // 0. Check permanent SQLite artwork_cache
  const cached = getCachedArtwork(cacheKey);
  if (
    cached &&
    cached.squareUrl &&
    cached.squareUrl !== rawPlaylistCover &&
    (isOfficialSquareAlbumUrl(cached.squareUrl) || cached.provider === 'yt-cropped')
  ) {
    return {
      coverUrl: wrapCoverProxy(cached.squareUrl, track.title),
      rawSquareUrl: cached.squareUrl,
      provider: (cached.provider as ResolvedTrackArtwork['provider']) || 'spotify',
      albumName: cached.albumName,
    };
  }

  // 1. Keep existing official square track artwork if already distinct from playlist cover
  const currentRaw = upgradeToHighResSquareUrl(unwrapCoverProxyUrl(track.coverUrl));
  if (currentRaw && currentRaw !== rawPlaylistCover && isOfficialSquareAlbumUrl(currentRaw)) {
    const provider: ResolvedTrackArtwork['provider'] = /scdn\.co|spotifycdn/i.test(currentRaw)
      ? 'spotify'
      : /mzstatic/i.test(currentRaw)
        ? 'itunes'
        : /dzcdn/i.test(currentRaw)
          ? 'deezer'
          : 'ytm-square';
    saveCachedArtwork({
      cacheKey,
      squareUrl: currentRaw,
      provider,
      albumName: track.album && track.album !== 'Spotify Playlist' ? track.album : undefined,
    });
    return {
      coverUrl: wrapCoverProxy(currentRaw, track.title),
      rawSquareUrl: currentRaw,
      provider,
      albumName: track.album,
    };
  }

  // 2. Parallel official zero-key square artwork queries (2s timeout)
  const spId = track.spotifyId || (track.id.startsWith('sp:') ? track.id.slice(3) : '');
  const [spUrl, itunesHit, deezerHit] = await Promise.all([
    spId ? querySpotifyTrackOembedRaw(spId, 2000) : Promise.resolve(null),
    queryItunesSquareArtwork(track.title, track.artist, 2000),
    queryDeezerSquareArtwork(track.title, track.artist, 2000),
  ]);

  const resolvedAlbum =
    itunesHit?.albumName ||
    deezerHit?.albumName ||
    (track.album && track.album !== 'Spotify Playlist' ? track.album : undefined);

  if (spUrl && spUrl !== rawPlaylistCover) {
    saveCachedArtwork({
      cacheKey,
      squareUrl: spUrl,
      provider: 'spotify',
      albumName: resolvedAlbum,
    });
    return {
      coverUrl: wrapCoverProxy(spUrl, track.title),
      rawSquareUrl: spUrl,
      provider: 'spotify',
      albumName: resolvedAlbum,
    };
  }

  // Pick higher-scoring match between iTunes 600x600bb and Deezer cover_xl/cover_big
  const catalogCandidates: Array<{
    url: string;
    provider: 'itunes' | 'deezer';
    score: number;
    album?: string;
  }> = [];
  if (itunesHit && itunesHit.squareUrl !== rawPlaylistCover) {
    catalogCandidates.push({
      url: itunesHit.squareUrl,
      provider: 'itunes',
      score: itunesHit.score + 3, // slight tie-breaker preference for iTunes 600x600bb
      album: itunesHit.albumName,
    });
  }
  if (deezerHit && deezerHit.squareUrl !== rawPlaylistCover) {
    catalogCandidates.push({
      url: deezerHit.squareUrl,
      provider: 'deezer',
      score: deezerHit.score,
      album: deezerHit.albumName,
    });
  }
  catalogCandidates.sort((a, b) => b.score - a.score);

  if (catalogCandidates[0]) {
    const win = catalogCandidates[0];
    saveCachedArtwork({
      cacheKey,
      squareUrl: win.url,
      provider: win.provider,
      albumName: win.album || resolvedAlbum,
    });
    return {
      coverUrl: wrapCoverProxy(win.url, track.title),
      rawSquareUrl: win.url,
      provider: win.provider,
      albumName: win.album || resolvedAlbum,
    };
  }

  // 3. Fallback: Smart center-cropped 1:1 square YouTube artwork via `/api/cover?square=1`
  const videoId = track.streamId?.replace(/^(ytm:|yt:|sp:)/, '') || '';
  if (isValidYouTubeVideoId(videoId)) {
    const ytThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    saveCachedArtwork({
      cacheKey,
      squareUrl: ytThumb,
      provider: 'yt-cropped',
      albumName: resolvedAlbum,
    });
    return {
      coverUrl: `/api/cover?url=${encodeURIComponent(ytThumb)}&square=1`,
      rawSquareUrl: ytThumb,
      provider: 'yt-cropped',
      albumName: resolvedAlbum,
    };
  }

  const fallbackSvg = `/api/cover/artwork?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}&c0=%236D5BFF&c1=%2303040A&c2=%2338BDF8`;
  return {
    coverUrl: fallbackSvg,
    rawSquareUrl: fallbackSvg,
    provider: 'svg',
    albumName: resolvedAlbum,
  };
}
