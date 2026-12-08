import type { Track } from '@auramix/shared';
import { getStreamMapping, listPlaylists, saveStreamMapping, upsertPlaylist } from '../db/sqlite.js';
import { resolveOfficialSquareArtwork } from './artwork.js';
import {
  fetchSpotifyTrackOembedCover,
  unmappedSpotifyMetaToTrack,
  type RawSpotifyTrackMeta,
} from './spotify.js';
import { isValidYouTubeVideoId, searchStandardYouTube, searchYouTubeMusic, wrapCoverProxy } from './youtube.js';

const PENALTY_KEYWORDS = [
  'live',
  'cover',
  'karaoke',
  'instrumental',
  'remix',
  'sped up',
  'nightcore',
  'slowed',
  'reverb',
  '8d',
  'tribute',
  'reaction',
];

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFC')
    .replace(/\(feat\.?[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSimilarity(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.9;

  const setA = new Set(na.split(' '));
  const setB = new Set(nb.split(' '));
  let inter = 0;
  for (const tok of setA) {
    if (setB.has(tok)) inter++;
  }
  return (2 * inter) / (setA.size + setB.size);
}

export function scoreCandidateMatch(target: RawSpotifyTrackMeta, candidate: Track): number {
  const targetTitleLower = target.title.toLowerCase();
  const candCombinedLower = `${candidate.title} ${candidate.artist}`.toLowerCase();

  // 1. Title similarity (up to 48 pts)
  const titleSim = tokenSimilarity(target.title, candidate.title);
  let score = titleSim * 48;

  // 2. Artist similarity (up to 30 pts)
  const primaryArtist = target.artist.split(',')[0]?.trim() || target.artist;
  const artistSim = Math.max(
    tokenSimilarity(target.artist, candidate.artist),
    tokenSimilarity(primaryArtist, candidate.artist),
    candCombinedLower.includes(normalizeText(primaryArtist)) ? 0.88 : 0
  );
  score += artistSim * 30;

  // 3. Duration delta scoring (up to 22 pts — strong bonus for <= 5s delta)
  const deltaSec = Math.abs((target.duration || 200) - (candidate.duration || 200));
  if (deltaSec <= 2) {
    score += 22;
  } else if (deltaSec <= 5) {
    score += 19;
  } else if (deltaSec <= 12) {
    score += 10;
  } else if (deltaSec > 25) {
    score -= Math.min(30, (deltaSec - 20) * 0.8);
  }

  // 4. Official audio / YouTube Music source priority
  if (candidate.source === 'ytm') score += 6;
  if (/official audio|provided to youtube|auto-generated/i.test(candCombinedLower)) {
    score += 5;
  }

  // 5. Penalize "live", "cover", "remix", "sped up", etc. UNLESS present in target title
  for (const kw of PENALTY_KEYWORDS) {
    if (candCombinedLower.includes(kw) && !targetTitleLower.includes(kw)) {
      score -= 24;
    }
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

export async function matchSpotifyTrackToStream(
  meta: RawSpotifyTrackMeta,
  forceRefresh = false
): Promise<{ track: Track; alternatives: Track[] }> {
  const cacheKey = `sp:${meta.spotifyId}`;
  if (!forceRefresh) {
    const existing = getStreamMapping(cacheKey);
    if (existing && isValidYouTubeVideoId(existing.streamId) && existing.confidence >= 45) {
      let trackCover = meta.coverUrl;
      if (!trackCover) {
        const draftTrack = unmappedSpotifyMetaToTrack(meta, existing.streamId, existing.confidence);
        const art = await resolveOfficialSquareArtwork(draftTrack);
        trackCover = art.coverUrl;
      }
      return {
        track: unmappedSpotifyMetaToTrack(
          { ...meta, coverUrl: trackCover },
          existing.streamId,
          existing.confidence
        ),
        alternatives: [],
      };
    }
  }

  const query = `${meta.title} ${meta.artist}`;
  const [ytmCandidates, spOembedCover] = await Promise.all([
    searchYouTubeMusic(query, 8),
    meta.coverUrl ? Promise.resolve(meta.coverUrl) : fetchSpotifyTrackOembedCover(meta.spotifyId),
  ]);

  let pool = ytmCandidates.filter((c) => c.source !== 'demo' && isValidYouTubeVideoId(c.streamId));
  let scored = pool
    .map((candidate) => ({
      candidate,
      confidence: scoreCandidateMatch(meta, candidate),
    }))
    .sort((a, b) => b.confidence - a.confidence);

  // If YTM song shelf had weak/missing matches (common for regional indie/lofi edits), also search standard YouTube!
  if (!scored[0] || scored[0].confidence < 65) {
    const ytCandidates = await searchStandardYouTube(`${query} audio`, 8);
    const seen = new Set(pool.map((c) => c.streamId));
    for (const yc of ytCandidates) {
      if (yc.source !== 'demo' && isValidYouTubeVideoId(yc.streamId) && !seen.has(yc.streamId)) {
        pool.push(yc);
        seen.add(yc.streamId);
      }
    }
    scored = pool
      .map((candidate) => ({
        candidate,
        confidence: scoreCandidateMatch(meta, candidate),
      }))
      .sort((a, b) => b.confidence - a.confidence);
  }

  const best = scored[0];
  if (!best) {
    return {
      track: unmappedSpotifyMetaToTrack(meta, '', 0),
      alternatives: [],
    };
  }

  saveStreamMapping(cacheKey, best.candidate.streamId, best.confidence);

  // Merge individual track cover art (Spotify oEmbed square cover -> YTM square cover -> YT HQ thumb)
  const resolvedCover =
    meta.coverUrl ||
    spOembedCover ||
    best.candidate.coverUrl ||
    wrapCoverProxy(`https://i.ytimg.com/vi/${best.candidate.streamId}/hqdefault.jpg`, meta.title);

  // Merge real album name (Spotify API album -> YTM album -> 'Single')
  const candidateAlbum =
    best.candidate.album &&
    best.candidate.album !== 'YouTube' &&
    best.candidate.album !== 'Spotify Playlist'
      ? best.candidate.album
      : 'Single';
  const resolvedAlbum =
    meta.album && meta.album !== 'Spotify Playlist' ? meta.album : candidateAlbum;

  const matchedTrackDraft: Track = {
    ...unmappedSpotifyMetaToTrack(
      {
        ...meta,
        coverUrl: resolvedCover,
        album: resolvedAlbum,
      },
      best.candidate.streamId,
      best.confidence
    ),
    duration: meta.duration || best.candidate.duration,
  };
  const squareArt = await resolveOfficialSquareArtwork(matchedTrackDraft);
  const matchedTrack: Track = {
    ...matchedTrackDraft,
    coverUrl: squareArt.coverUrl,
    album:
      matchedTrackDraft.album && matchedTrackDraft.album !== 'Single'
        ? matchedTrackDraft.album
        : squareArt.albumName || matchedTrackDraft.album,
  };

  return {
    track: matchedTrack,
    alternatives: scored.slice(0, 6).map((s) => ({
      ...s.candidate,
      matchConfidence: s.confidence,
    })),
  };
}

/**
 * On-demand lazy resolver for unmapped or broken Spotify / playlist tracks.
 * Looks up metadata from query params or saved SQLite playlists, resolves a verified
 * 11-char YouTube `videoId`, persists it to SQLite, and returns it immediately.
 */
export async function lazyResolveVideoIdForTrack(params: {
  rawId: string;
  title?: string;
  artist?: string;
  duration?: number;
  forceRefresh?: boolean;
}): Promise<string | null> {
  const { rawId, forceRefresh = false } = params;
  let { title, artist, duration } = params;

  const stripped = rawId.replace(/^(ytm:|yt:|sp:)/, '');
  if (!forceRefresh && !rawId.startsWith('sp:') && isValidYouTubeVideoId(stripped)) {
    return stripped;
  }

  const trackKey = rawId.startsWith('sp:') ? rawId : `sp:${stripped}`;
  if (!forceRefresh) {
    const mapped = getStreamMapping(trackKey);
    if (mapped && isValidYouTubeVideoId(mapped.streamId) && mapped.confidence >= 45) {
      return mapped.streamId;
    }
  }

  // Look up track metadata in SQLite playlists if title/artist weren't passed in query string
  if (!title) {
    const allPlaylists = listPlaylists();
    for (const pl of allPlaylists) {
      const found = pl.tracks.find((t) => t.id === rawId || t.spotifyId === stripped || t.streamId === stripped);
      if (found) {
        title = found.title;
        artist = found.artist;
        duration = duration || found.duration;
        break;
      }
    }
  }

  if (!title) return isValidYouTubeVideoId(stripped) ? stripped : null;

  const matched = await matchSpotifyTrackToStream(
    {
      spotifyId: stripped,
      title,
      artist: artist || '',
      album: '',
      duration: duration || 210,
      coverUrl: '',
      externalUrl: '',
    },
    true
  );

  if (!isValidYouTubeVideoId(matched.track.streamId)) {
    return null;
  }

  const verifiedVideoId = matched.track.streamId;

  // Persist resolved streamId back into any playlist containing this track
  const allPlaylists = listPlaylists();
  for (const pl of allPlaylists) {
    let changed = false;
    const nextTracks = pl.tracks.map((t) => {
      if (t.id === rawId || t.spotifyId === stripped) {
        changed = true;
        return { ...t, streamId: verifiedVideoId, matchConfidence: matched.track.matchConfidence };
      }
      return t;
    });
    if (changed) {
      upsertPlaylist({ ...pl, tracks: nextTracks });
    }
  }

  return verifiedVideoId;
}

export async function findAlternativeStreams(title: string, artist: string, duration = 200): Promise<Track[]> {
  const query = `${title} ${artist}`;
  const [ytm, yt] = await Promise.all([
    searchYouTubeMusic(query, 6),
    searchStandardYouTube(query, 6),
  ]);

  const seen = new Set<string>();
  const merged: Track[] = [];
  for (const item of [...ytm, ...yt]) {
    if (item.source === 'demo' || !isValidYouTubeVideoId(item.streamId) || seen.has(item.streamId)) continue;
    seen.add(item.streamId);
    const confidence = scoreCandidateMatch(
      {
        spotifyId: 'alt',
        title,
        artist,
        album: '',
        duration,
        coverUrl: '',
        externalUrl: '',
      },
      item
    );
    merged.push({ ...item, matchConfidence: confidence });
  }

  return merged.sort((a, b) => (b.matchConfidence ?? 0) - (a.matchConfidence ?? 0));
}
