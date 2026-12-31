import type { Track } from '@auramix/shared';
import { nativeFetch } from './bridge';
import { estimateBpmAndKey, wrapCoverProxy } from './innertube';

export interface RawSpotifyTrackMeta {
  spotifyId: string;
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds
  coverUrl: string;
  externalUrl: string;
}

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function parseSpotifyUrl(rawUrl: string): { type: 'track' | 'album' | 'playlist'; id: string } | null {
  try {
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

export async function fetchSpotifyTrackOembedCover(spotifyId: string): Promise<string | null> {
  if (!/^[A-Za-z0-9]{22}$/.test(spotifyId)) return null;
  const cached = oembedCoverCache.get(spotifyId);
  if (cached) return cached;
  try {
    const resp = await nativeFetch(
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

async function fetchSpotifyEmbedEntity(
  type: 'track' | 'album' | 'playlist',
  id: string
): Promise<{ title: string; subtitle: string; coverUrl: string; tracks: RawSpotifyTrackMeta[] } | null> {
  try {
    const embedUrl = `https://open.spotify.com/embed/${type}/${id}`;
    const resp = await nativeFetch(embedUrl, {
      headers: {
        'User-Agent': CHROME_UA,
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
      (entity.visualIdentity as { image?: Array<{ url?: string }> } | undefined)?.image ??
      (entity.coverArt as { sources?: Array<{ url?: string }> } | undefined)?.sources ??
      [];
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
      const tArtist = String(item.subtitle ?? entitySubtitle ?? 'Unknown Artist').replace(/ /g, ' ');
      const durationMs = Number(item.duration ?? 200_000);

      const itemImages =
        (item.coverArt as { sources?: Array<{ url?: string }> } | undefined)?.sources ??
        (item.visualIdentity as { image?: Array<{ url?: string }> } | undefined)?.image ??
        [];
      const rawItemCover = itemImages[itemImages.length - 1]?.url || '';
      const perTrackCover = rawItemCover
        ? wrapCoverProxy(rawItemCover, tTitle)
        : type === 'album'
          ? coverUrl
          : '';

      const itemAlbumName = String(
        (item.album as { name?: string } | undefined)?.name ?? (type === 'album' ? entityTitle : '')
      );

      return {
        spotifyId: spId,
        title: tTitle,
        artist: tArtist,
        album: itemAlbumName,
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
  return fetchSpotifyEmbedEntity(type, id);
}

export async function searchSpotifyCatalog(query: string, limit = 10): Promise<RawSpotifyTrackMeta[]> {
  try {
    const resp = await nativeFetch(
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
        externalUrl:
          item.trackViewUrl || `https://open.spotify.com/search/${encodeURIComponent(`${title} ${item.artistName ?? ''}`)}`,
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
    meta.album && meta.album !== 'Spotify Playlist' && meta.album !== 'YouTube' ? meta.album : 'Single';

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
