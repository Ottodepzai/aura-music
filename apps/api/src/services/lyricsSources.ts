import { normalizeMusicText, type Track } from '@auramix/shared';
import { getInnertube, isValidYouTubeVideoId } from './youtube.js';

interface LrcCandidate {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string;
  plainLyrics?: string;
}
const versionWords = /\b(remix|mix|slowed|sped up|nightcore|acoustic|unplugged|live|karaoke|instrumental|cover|reverb|drill|edit|demo)\b/g;
const variants = (s: string) => [...new Set(normalizeMusicText(s).match(versionWords) ?? [])].sort().join(' ');
const cleanTitle = (s: string) => s.replace(/[(\[]\s*(?:official|lyric video|lyrics|audio|music video|mv)\b[^)\]]*[)\]]/gi, '')
  .replace(/\s*[([]?\s*\b(?:feat\.?|ft\.?)\s+.*$/i, '').trim();

function durationDelta(candidate: LrcCandidate, title: string, artist: string, duration: number): number {
  if (typeof candidate.trackName !== 'string' || typeof candidate.artistName !== 'string' ||
      normalizeMusicText(cleanTitle(candidate.trackName)) !== normalizeMusicText(cleanTitle(title)) ||
      variants(candidate.trackName) !== variants(title)) return Infinity;
  const person = normalizeMusicText(artist);
  const credited = normalizeMusicText(candidate.artistName);
  if (!person || !credited || !((' ' + credited + ' ').includes(' ' + person + ' ') ||
      (' ' + person + ' ').includes(' ' + credited + ' '))) return Infinity;
  return typeof candidate.duration === 'number' ? Math.abs(candidate.duration - duration) : Infinity;
}

export const customLyricsKey = (id: string) => 'custom-lrc:' + id;

export function recordingLyricsKey(id: string, title: string, duration: number): string {
  return 'lyrics:v4:' + JSON.stringify([id, normalizeMusicText(title), Math.round(duration)]);
}

export async function getYouTubeMusicLyrics(id: string): Promise<string | null> {
  if (!isValidYouTubeVideoId(id)) return null;
  try {
    const youtube = await getInnertube();
    const result = await youtube.music.getLyrics(id);
    return result?.description?.text || null;
  } catch {
    return null;
  }
}

type Recording = Pick<Track, 'title' | 'artist' | 'album' | 'duration'>;

export async function getLrcLibLyrics(
  { title, artist, album, duration }: Recording,
  { searchOnly = false, signal }: { searchOnly?: boolean; signal?: AbortSignal } = {},
): Promise<{ synced?: string; plain?: string }> {
  const mainArtist = artist.split(',')[0]?.trim() ?? '';
  if (!title || !mainArtist) return {};
  const params = new URLSearchParams({ track_name: cleanTitle(title), artist_name: mainArtist });

  async function fetchCandidates(endpoint: 'get' | 'search', query: URLSearchParams): Promise<LrcCandidate[]> {
    try {
      const timeout = AbortSignal.timeout(searchOnly ? 2700 : 4500);
      const response = await fetch(`https://lrclib.net/api/${endpoint}?${query}`, {
        headers: { 'User-Agent': 'AuraMixUltimate/1.0 (https://github.com/Ottodepzai/aura-music)' },
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      });
      if (!response.ok) return [];
      const data = await response.json() as LrcCandidate | LrcCandidate[] | null;
      return Array.isArray(data) ? data : data ? [data] : [];
    } catch {
      return [];
    }
  }

  const tolerance = Math.max(3, Math.min(6, duration * 0.025));
  const difference = (candidate: LrcCandidate) => durationDelta(candidate, title, mainArtist, duration);
  function bestSynced(candidates: LrcCandidate[]) {
    if (duration <= 0) return;
    return candidates.filter((candidate) => candidate?.syncedLyrics && difference(candidate) <= tolerance)
      .sort((a, b) => difference(a) - difference(b))[0]?.syncedLyrics;
  }
  const bestPlain = (candidates: LrcCandidate[]) =>
    candidates.find((candidate) => candidate?.plainLyrics && difference(candidate) <= tolerance)?.plainLyrics;

  const exact = new URLSearchParams(params);
  if (album && album !== 'Single' && album !== 'YouTube') exact.set('album_name', album);
  if (duration > 0) exact.set('duration', String(Math.round(duration)));
  const candidates = searchOnly ? [] : await fetchCandidates('get', exact);
  const exactSynced = bestSynced(candidates);
  if (exactSynced) return { synced: exactSynced, plain: bestPlain(candidates) };

  candidates.push(...await fetchCandidates('search', params));
  return {
    synced: bestSynced(candidates),
    plain: bestPlain(candidates),
  };
}
