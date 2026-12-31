import type { Track } from '@auramix/shared';
import { nativeFetch } from './bridge';
import { isValidYouTubeVideoId, wrapCoverProxy } from './innertube';
import { fetchSpotifyTrackOembedCover } from './spotify';

export interface ResolvedTrackArtwork {
  coverUrl: string;
  rawSquareUrl: string;
  provider: 'spotify' | 'itunes' | 'deezer' | 'ytm-square' | 'yt-cropped' | 'svg';
  albumName?: string;
}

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

export function upgradeToHighResSquareUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  return rawUrl
    .replace(/100x100bb/g, '600x600bb')
    .replace(/=w\d+-h\d+[^&]*/, '=w544-h544-l90-rj');
}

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

function providerFor(rawUrl: string): ResolvedTrackArtwork['provider'] {
  if (/scdn\.co|spotifycdn/i.test(rawUrl)) return 'spotify';
  if (/mzstatic/i.test(rawUrl)) return 'itunes';
  if (/dzcdn/i.test(rawUrl)) return 'deezer';
  return 'ytm-square';
}

function normalizeMatchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\((?:official|lyric|audio|mv|video|lofi|remix|ver|version|live)[^)]*\)/gi, '')
    .replace(/\[(?:official|lyric|audio|mv|video|lofi|remix|ver|version|live)[^\]]*\]/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanSearchTerms(title: string, artist: string): { cleanTitle: string; primaryArtist: string; query: string } {
  const cleanTitle =
    title
      .replace(/\s*\((?:feat\.?|ft\.?|official|lofi|orinn|remix|ver\.?|version|live)[^)]*\)/gi, '')
      .replace(/\s*\[[^\]]*\]/g, '')
      .replace(/\s+-\s+(?:official|lyric|lofi|mv).*$/i, '')
      .trim() || title.trim();
  const primaryArtist = artist.split(/,|&|\bfeat\.?\b|\bft\.?\b|\bx\b/i)[0]?.trim() || artist.trim();
  return { cleanTitle, primaryArtist, query: `${cleanTitle} ${primaryArtist}`.trim() };
}

function scoreCatalogMatch(wantTitle: string, wantArtist: string, gotTitle?: string, gotArtist?: string): number {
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

async function queryItunesSquareArtwork(
  title: string,
  artist: string
): Promise<{ squareUrl: string; albumName?: string; score: number } | null> {
  const { cleanTitle, primaryArtist, query } = cleanSearchTerms(title, artist);
  if (!query) return null;
  try {
    const resp = await nativeFetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=5`,
      { headers: { Accept: 'application/json' } }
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

export async function resolveOfficialSquareArtwork(
  track: Track,
  playlistCoverUrl?: string
): Promise<ResolvedTrackArtwork> {
  const rawPlaylistCover = upgradeToHighResSquareUrl(unwrapCoverProxyUrl(playlistCoverUrl));

  const currentRaw = upgradeToHighResSquareUrl(unwrapCoverProxyUrl(track.coverUrl));
  if (currentRaw && currentRaw !== rawPlaylistCover && isOfficialSquareAlbumUrl(currentRaw)) {
    return {
      coverUrl: wrapCoverProxy(currentRaw, track.title),
      rawSquareUrl: currentRaw,
      provider: providerFor(currentRaw),
      albumName: track.album,
    };
  }

  const spId = track.spotifyId || (track.id.startsWith('sp:') ? track.id.slice(3) : '');
  const [spCover, itunesHit] = await Promise.all([
    spId && /^[A-Za-z0-9]{22}$/.test(spId) ? fetchSpotifyTrackOembedCover(spId) : Promise.resolve(null),
    track.title && track.artist ? queryItunesSquareArtwork(track.title, track.artist) : Promise.resolve(null),
  ]);

  const resolvedAlbum =
    itunesHit?.albumName || (track.album && track.album !== 'Spotify Playlist' ? track.album : undefined);

  if (spCover) {
    const rawSp = unwrapCoverProxyUrl(spCover);
    if (rawSp && rawSp !== rawPlaylistCover) {
      return {
        coverUrl: spCover,
        rawSquareUrl: rawSp,
        provider: 'spotify',
        albumName: resolvedAlbum,
      };
    }
  }
  if (itunesHit && itunesHit.squareUrl !== rawPlaylistCover) {
    return {
      coverUrl: wrapCoverProxy(itunesHit.squareUrl, track.title),
      rawSquareUrl: itunesHit.squareUrl,
      provider: 'itunes',
      albumName: itunesHit.albumName || resolvedAlbum,
    };
  }

  const videoId = track.streamId?.replace(/^(ytm:|yt:|sp:)/, '') || '';
  if (isValidYouTubeVideoId(videoId)) {
    const ytThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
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
