import type { Track } from '@auramix/shared';
import { estimateBpmAndKey, wrapCoverProxy } from './youtube.js';

export interface RawSpotifyTrackMeta {
  spotifyId: string;
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds
  coverUrl: string;
  externalUrl: string;
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

async function getSpotifyClientCredentialsToken(): Promise<string | null> {
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 30_000) {
    return cachedAccessToken.token;
  }

  try {
    const basic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const resp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) return null;
    cachedAccessToken = {
      token: json.access_token,
      expiresAt: Date.now() + (json.expires_in || 3600) * 1000,
    };
    return cachedAccessToken.token;
  } catch {
    return null;
  }
}

export function parseSpotifyUrl(
  rawUrl: string
): { type: 'track' | 'album' | 'playlist'; id: string } | null {
  try {
    // Handle spotify:track:xxx URIs as well as https://open.spotify.com/...
    if (rawUrl.startsWith('spotify:')) {
      const [, kind, id] = rawUrl.split(':');
      if ((kind === 'track' || kind === 'album' || kind === 'playlist') && id) {
        return { type: kind, id };
      }
    }
    const url = new URL(rawUrl);
    if (!url.hostname.includes('spotify.com')) return null;
    const cleaned = url.pathname.replace(/^\/intl-[a-z-]+\//i, '/').replace(/^\/embed\//, '/');
    const match = cleaned.match(/\/(track|album|playlist)\/([A-Za-z0-9]+)/);
    if (!match) return null;
    return {
      type: match[1] as 'track' | 'album' | 'playlist',
      id: match[2]!,
    };
  } catch {
    return null;
  }
}

const oembedCoverCache = new Map<string, string>();

/**
 * Fetches an individual Spotify track's official square album cover via Spotify's public
 * zero-config oEmbed endpoint (~60-90ms, no API keys required).
 */
export async function fetchSpotifyTrackOembedCover(spotifyId: string): Promise<string | null> {
  if (!/^[A-Za-z0-9]{22}$/.test(spotifyId)) return null;
  const cached = oembedCoverCache.get(spotifyId);
  if (cached) return cached;

  try {
    const resp = await fetch(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/track/${spotifyId}`)}`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'application/json',
        },
      }
    );
    if (!resp.ok) return null;
    const json = (await resp.json()) as { thumbnail_url?: string };
    if (json.thumbnail_url && json.thumbnail_url.startsWith('http')) {
      const proxied = wrapCoverProxy(json.thumbnail_url);
      oembedCoverCache.set(spotifyId, proxied);
      return proxied;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Zero-config Spotify metadata extractor using Spotify's public Embed __NEXT_DATA__ payload
 * (works without SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET).
 */
async function fetchSpotifyEmbedEntity(
  type: 'track' | 'album' | 'playlist',
  id: string
): Promise<{ title: string; subtitle: string; coverUrl: string; tracks: RawSpotifyTrackMeta[] } | null> {
  try {
    const embedUrl = `https://open.spotify.com/embed/${type}/${id}`;
    const resp = await fetch(embedUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const nextMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!nextMatch?.[1]) return null;

    const data = JSON.parse(nextMatch[1]) as Record<string, unknown>;
    const entity = (
      ((data.props as Record<string, unknown> | undefined)?.pageProps as Record<string, unknown> | undefined)
        ?.state as { data?: { entity?: Record<string, unknown> } } | undefined
    )?.data?.entity;
    if (!entity) return null;

    const entityTitle = String(entity.title ?? entity.name ?? 'Spotify Import');
    const entitySubtitle = String(entity.subtitle ?? 'Spotify');
    const coverSources =
      ((entity.visualIdentity as { image?: Array<{ url?: string }> } | undefined)?.image ??
        (entity.coverArt as { sources?: Array<{ url?: string }> } | undefined)?.sources ??
        []);
    const rawCover = coverSources[coverSources.length - 1]?.url || '';
    const coverUrl = wrapCoverProxy(rawCover, entityTitle);

    if (type === 'track') {
      const artistsArr = (entity.artists as Array<{ name?: string }> | undefined) ?? [];
      const artist = artistsArr.map((a) => a.name).filter(Boolean).join(', ') || entitySubtitle || 'Unknown Artist';
      const durationMs = Number(entity.duration ?? 210_000);
      return {
        title: entityTitle,
        subtitle: artist,
        coverUrl,
        tracks: [
          {
            spotifyId: id,
            title: entityTitle,
            artist,
            album: entityTitle,
            duration: Math.max(15, Math.round(durationMs / 1000)),
            coverUrl,
            externalUrl: `https://open.spotify.com/track/${id}`,
          },
        ],
      };
    }

    const trackList = (entity.trackList as Array<Record<string, unknown>> | undefined) ?? [];
    const tracks: RawSpotifyTrackMeta[] = trackList.map((item, idx) => {
      const uri = String(item.uri ?? '');
      const spId = uri.split(':').pop() || `${id}-${idx}`;
      const tTitle = String(item.title ?? 'Track');
      const tArtist = String(item.subtitle ?? entitySubtitle ?? 'Unknown Artist').replace(/\u00a0/g, ' ');
      const durationMs = Number(item.duration ?? 200_000);

      // Extract per-track image if present on row; NEVER clone the parent playlist cover onto individual tracks!
      const itemImages =
        (item.coverArt as { sources?: Array<{ url?: string }> } | undefined)?.sources ??
        (item.visualIdentity as { image?: Array<{ url?: string }> } | undefined)?.image ??
        [];
      const rawItemCover = itemImages[itemImages.length - 1]?.url || '';
      const perTrackCover =
        rawItemCover
          ? wrapCoverProxy(rawItemCover, tTitle)
          : type === 'album'
            ? coverUrl
            : '';

      const itemAlbumName = String(
        (item.album as { name?: string } | undefined)?.name ??
          (type === 'album' ? entityTitle : '')
      );

      return {
        spotifyId: spId,
        title: tTitle,
        artist: tArtist,
        album: itemAlbumName, // Empty string on playlist embed rows so Smart Matcher populates real YTM/Catalog album!
        duration: Math.max(15, Math.round(durationMs / 1000)),
        coverUrl: perTrackCover,
        externalUrl: `https://open.spotify.com/track/${spId}`,
      };
    });

    return {
      title: entityTitle,
      subtitle: `${tracks.length} tracks • Spotify`,
      coverUrl,
      tracks,
    };
  } catch {
    return null;
  }
}

export async function resolveSpotifyResource(
  type: 'track' | 'album' | 'playlist',
  id: string
): Promise<{ title: string; subtitle: string; coverUrl: string; tracks: RawSpotifyTrackMeta[] } | null> {
  const token = await getSpotifyClientCredentialsToken();
  if (token) {
    try {
      const resp = await fetch(`https://api.spotify.com/v1/${type}s/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (resp.ok) {
        const json = (await resp.json()) as Record<string, unknown>;
        if (type === 'track') {
          const title = String(json.name ?? 'Track');
          const artists = ((json.artists as Array<{ name: string }>) ?? []).map((a) => a.name).join(', ');
          const albumObj = (json.album as { name?: string; images?: Array<{ url: string }> }) ?? {};
          const coverUrl = wrapCoverProxy(albumObj.images?.[0]?.url, title);
          return {
            title,
            subtitle: artists,
            coverUrl,
            tracks: [
              {
                spotifyId: id,
                title,
                artist: artists,
                album: albumObj.name || title,
                duration: Math.round(Number(json.duration_ms ?? 200_000) / 1000),
                coverUrl,
                externalUrl: `https://open.spotify.com/track/${id}`,
              },
            ],
          };
        }

        const title = String(json.name ?? 'Spotify Collection');
        const images = (json.images as Array<{ url: string }>) ?? [];
        const coverUrl = wrapCoverProxy(images[0]?.url, title);
        const itemsContainer = (json.tracks as { items?: Array<Record<string, unknown>> })?.items ?? [];
        const tracks: RawSpotifyTrackMeta[] = [];

        for (const rawItem of itemsContainer) {
          const tr = (type === 'playlist' ? (rawItem.track as Record<string, unknown>) : rawItem) ?? null;
          if (!tr || !tr.name) continue;
          const spId = String(tr.id ?? '');
          const tTitle = String(tr.name);
          const tArtist = ((tr.artists as Array<{ name: string }>) ?? []).map((a) => a.name).join(', ');
          const tAlbumObj = (tr.album as { name?: string; images?: Array<{ url: string }> }) ?? {};
          const tCover = wrapCoverProxy(tAlbumObj.images?.[0]?.url, tTitle) || coverUrl;
          tracks.push({
            spotifyId: spId,
            title: tTitle,
            artist: tArtist || 'Unknown Artist',
            album: tAlbumObj.name || title,
            duration: Math.round(Number(tr.duration_ms ?? 200_000) / 1000),
            coverUrl: tCover,
            externalUrl: `https://open.spotify.com/track/${spId}`,
          });
        }

        return {
          title,
          subtitle: `${tracks.length} tracks • Spotify API`,
          coverUrl,
          tracks,
        };
      }
    } catch {
      // Fallback to zero-config embed parser
    }
  }

  return fetchSpotifyEmbedEntity(type, id);
}

/**
 * Searches Spotify catalog via Client Credentials API when configured, or falls back to
 * zero-config iTunes high-precision music catalog metadata (album art, exact track durations,
 * studio album names) tagged as Spotify/Catalog metadata ready for Smart Track Matcher!
 */
export async function searchSpotifyCatalog(query: string, limit = 10): Promise<RawSpotifyTrackMeta[]> {
  const token = await getSpotifyClientCredentialsToken();
  if (token) {
    try {
      const resp = await fetch(
        `https://api.spotify.com/v1/search?type=track&limit=${limit}&q=${encodeURIComponent(query)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (resp.ok) {
        const json = (await resp.json()) as {
          tracks?: { items?: Array<Record<string, unknown>> };
        };
        const items = json.tracks?.items ?? [];
        return items.map((tr) => {
          const spId = String(tr.id ?? '');
          const title = String(tr.name ?? 'Track');
          const artist = ((tr.artists as Array<{ name: string }>) ?? []).map((a) => a.name).join(', ');
          const albumObj = (tr.album as { name?: string; images?: Array<{ url: string }> }) ?? {};
          return {
            spotifyId: spId,
            title,
            artist,
            album: albumObj.name || 'Single',
            duration: Math.round(Number(tr.duration_ms ?? 200_000) / 1000),
            coverUrl: wrapCoverProxy(albumObj.images?.[0]?.url, title),
            externalUrl: `https://open.spotify.com/track/${spId}`,
          };
        });
      }
    } catch {
      // Fall through to zero-config catalog lookup
    }
  }

  // Zero-config studio music metadata lookup via public iTunes Search API
  try {
    const resp = await fetch(
      `https://itunes.apple.com/search?media=music&entity=song&limit=${limit}&term=${encodeURIComponent(query)}`
    );
    if (!resp.ok) return [];
    const json = (await resp.json()) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        trackTimeMillis?: number;
        artworkUrl100?: string;
        trackViewUrl?: string;
      }>;
    };
    return (json.results ?? []).map((item) => {
      const title = item.trackName || 'Unknown Track';
      const hiResArt = item.artworkUrl100?.replace('100x100bb', '600x600bb');
      const spId = `cat-${item.trackId ?? Math.random().toString(36).slice(2, 9)}`;
      return {
        spotifyId: spId,
        title,
        artist: item.artistName || 'Unknown Artist',
        album: item.collectionName || 'Single',
        duration: Math.round((item.trackTimeMillis || 200_000) / 1000),
        coverUrl: wrapCoverProxy(hiResArt, title),
        externalUrl: item.trackViewUrl || `https://open.spotify.com/search/${encodeURIComponent(`${title} ${item.artistName ?? ''}`)}`,
      };
    });
  } catch {
    return [];
  }
}

export function unmappedSpotifyMetaToTrack(meta: RawSpotifyTrackMeta, streamId = '', confidence = 0): Track {
  const { bpm, camelotKey } = estimateBpmAndKey(meta.title, meta.artist);
  const fallbackThumb = streamId
    ? wrapCoverProxy(`https://i.ytimg.com/vi/${streamId}/hqdefault.jpg`, meta.title)
    : wrapCoverProxy(null, meta.title);
  const cleanAlbum =
    meta.album && meta.album !== 'Spotify Playlist' && meta.album !== 'YouTube'
      ? meta.album
      : 'Single';

  return {
    id: `sp:${meta.spotifyId}`,
    streamId,
    source: 'spotify',
    title: meta.title,
    artist: meta.artist,
    album: cleanAlbum,
    duration: meta.duration,
    coverUrl: meta.coverUrl || fallbackThumb,
    bpm,
    camelotKey,
    addedAt: new Date().toISOString(),
    spotifyId: meta.spotifyId,
    externalUrl: meta.externalUrl,
    matchConfidence: confidence,
  };
}
