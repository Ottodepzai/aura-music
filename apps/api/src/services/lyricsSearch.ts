import { normalizeMusicText, parseSyncedLyrics, type LyricSearchHit, type Track } from '@auramix/shared';
import { createHash } from 'node:crypto';
import { getCachedLyrics, listFavoriteTracks, listPlaylists } from '../db/sqlite.js';
import { getDemoSpec } from './demoAudio.js';
import { customLyricsKey, getLrcLibLyrics, getYouTubeMusicLyrics, recordingLyricsKey } from './lyricsSources.js';
import { isValidYouTubeVideoId, searchStandardYouTube, searchYouTubeMusic } from './youtube.js';

const tokenPattern = /[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}\p{M}]+)*/gu;
const foldToken = (text: string) => normalizeMusicText(text.replace(/['’]/g, ''));
const alternateVersion = /\b(?:cover|remix|lo[ -]?fi|sped up|slowed|nightcore|reverb|live|parody)\b/i;
const ignoredVideo = /\b(?:karaoke|instrumental|playlist|nonstop|mashup|compilation|reaction)\b/i;
type VerifiedHit = LyricSearchHit & { lyricFingerprint: string };

function findExcerpt(text: string, phrase: string[]): LyricSearchHit['excerpt'] | null {
  const tokens = Array.from(text.matchAll(tokenPattern));
  const normalized = tokens.map(([word]) => foldToken(word!));
  for (let i = 0; i <= normalized.length - phrase.length; i++) {
    if (!phrase.every((word, index) => word === normalized[i + index])) continue;
    const first = tokens[i]!;
    const last = tokens[i + phrase.length - 1]!;
    const start = first.index;
    const end = last.index + last[0].length;
    const left = text.lastIndexOf('\n', start - 1) + 1;
    const nextLine = text.indexOf('\n', end);
    const right = nextLine === -1 ? text.length : nextLine;
    const space = (value: string) => value.replace(/\s+/g, ' ');
    const before = left < start - 36 ? '…' + space(text.slice(start - 36, start)) : space(text.slice(left, start)).trimStart();
    const after = right > end + 36 ? space(text.slice(end, end + 36)) + '…' : space(text.slice(end, right)).trimEnd();
    return { before, match: space(text.slice(start, end)), after };
  }
  return null;
}

async function withDeadline<T>(task: Promise<T>, fallback: T, timeout: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([task, new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), timeout); })]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

const publicLyrics = new Map<string, { text: string; until: number }>();
const pendingLyrics = new Map<string, Promise<string | null>>();

function getPublicYouTubeLyrics(id: string): Promise<string | null> {
  const cached = publicLyrics.get(id);
  if (cached && cached.until > Date.now()) return Promise.resolve(cached.text);
  const pending = pendingLyrics.get(id);
  if (pending) return pending;
  const task = withDeadline(getYouTubeMusicLyrics(id), null, 3600).then((text) => {
    if (text) {
      if (publicLyrics.size >= 240) publicLyrics.delete(publicLyrics.keys().next().value!);
      publicLyrics.set(id, { text: text.slice(0, 16_000), until: Date.now() + 30 * 60_000 });
    }
    return text?.slice(0, 16_000) ?? null;
  }).finally(() => pendingLyrics.delete(id));
  pendingLyrics.set(id, task);
  return task;
}

function artistLabel(artist: string): string {
  return normalizeMusicText(artist.split(',')[0] ?? artist).replace(/\s+(?:official|vevo|topic)$/i, '');
}

function titleParts(track: Track): string[] {
  const parts = track.title.replace(/^\s*\[[^\]]*\]\s*/, '').split(/\s+(?:-|–|—|\||\/\/)\s+/);
  if (parts.length > 1 && normalizeMusicText(parts[0]!) === artistLabel(track.artist)) parts.shift();
  return parts.map((part) => part.replace(/\s*\([^)]*(?:feat\.?|ft\.?|official|lyric|audio|video|mv|lofi|remix|\bver\b)[^)]*\)/gi, '')
    .replace(/\s*\[[^\]]*\]/g, '').trim()).filter(Boolean);
}

function verify(track: Track, text: string, phrase: string[], lyricSource: LyricSearchHit['lyricSource']): VerifiedHit | null {
  const excerpt = findExcerpt(text, phrase);
  if (!excerpt) return null;
  const lyricFingerprint = createHash('sha256').update(normalizeMusicText(text)).digest('base64url');
  return { track, excerpt, lyricSource, lyricFingerprint };
}

function deduplicate(hits: VerifiedHit[]): LyricSearchHit[] {
  const ids = new Set<string>();
  const songs = new Set<string>();
  const lyrics = new Set<string>();
  const result: LyricSearchHit[] = [];
  for (const { track, lyricSource, excerpt, lyricFingerprint } of hits) {
    const id = track.streamId || track.id;
    const song = JSON.stringify([normalizeMusicText(titleParts(track)[0] || track.title), artistLabel(track.artist)]);
    if (ids.has(id) || songs.has(song) || lyrics.has(lyricFingerprint)) continue;
    ids.add(id);
    songs.add(song);
    lyrics.add(lyricFingerprint);
    result.push({ track, lyricSource, excerpt });
    if (result.length === 8) break;
  }
  return result;
}

function libraryMatches(phrase: string[]): VerifiedHit[] {
  const tracks = [...listFavoriteTracks(), ...listPlaylists().flatMap((playlist) => playlist.tracks)];
  const unique = new Map(tracks.map((track) => [track.streamId || track.id, track]));
  const matches: VerifiedHit[] = [];
  for (const [id, track] of unique) {
    const lyric = getCachedLyrics(customLyricsKey(id)) ?? getCachedLyrics(recordingLyricsKey(id, track.title, track.duration));
    const lines = lyric?.lines ?? getDemoSpec(id)?.lyrics;
    if (!lines?.length) continue;
    const match = verify(track, lines.map((line) => line.text).join('\n'), phrase, 'library');
    if (match) matches.push(match);
    if (matches.length === 8) break;
  }
  return matches;
}

function eligible(track: Track): boolean {
  return isValidYouTubeVideoId(track.streamId) && track.duration >= 45 && track.duration <= 660 && !ignoredVideo.test(track.title);
}

async function matchYouTube(track: Track, phrase: string[]): Promise<VerifiedHit | null> {
  const text = await getPublicYouTubeLyrics(track.streamId);
  return text ? verify(track, text, phrase, 'youtube') : null;
}

export async function searchLyrics(rawQuery: string, signal: AbortSignal): Promise<LyricSearchHit[]> {
  const query = rawQuery.trim().normalize('NFC');
  const phrase = Array.from(query.matchAll(tokenPattern), ([word]) => foldToken(word!)).filter(Boolean);
  if (phrase.length < 2) return [];
  const library = libraryMatches(phrase);
  if (library.length >= 8 || signal.aborted) return deduplicate(library);

  const quoted = `"${query.replace(/["“”]/g, '').trim()}"`;
  const hint = /[ăâđêôơưấầẩẫậắằẳẵặếềểễệốồổỗộớờởỡợứừửữựạảẹẻịọỏụủỵ]/iu.test(query) ? 'lời bài hát' : 'lyrics';
  const [literal, music, plain, withHint] = await Promise.all([
    withDeadline(searchStandardYouTube(quoted, 6), [], 4300),
    withDeadline(searchYouTubeMusic(query, 5), [], 4300),
    withDeadline(searchStandardYouTube(query, 5), [], 4300),
    withDeadline(searchStandardYouTube(`${query} ${hint}`, 6), [], 4300),
  ]);
  if (signal.aborted) return deduplicate(library);

  const candidates = new Map<string, Track>();
  for (let rank = 0; rank < 6; rank++) {
    for (const group of [literal, music, plain, withHint]) {
      const track = group[rank];
      if (track && eligible(track) && !candidates.has(track.streamId)) candidates.set(track.streamId, track);
    }
    if (candidates.size >= 12) break;
  }
  const direct = [...candidates.values()].slice(0, 14);

  // A lyric line can surface a re-upload or a remix. Resolve the displayed song title to catalog audio too.
  const catalogTerms = new Map<string, string>();
  for (const track of [...literal, ...withHint].filter(eligible)) {
    const parts = titleParts(track);
    const title = parts[0];
    if (!title || title.length < 4) continue;
    const credit = parts[1]?.split(/\s+(?:feat\.?|ft\.?)\s+/i)[0];
    const term = credit && !alternateVersion.test(credit) && !/\b(?:lyrics?|official|video|audio)\b/i.test(credit)
      ? `${title} ${credit}` : title;
    const key = normalizeMusicText(title);
    if (!catalogTerms.has(key)) catalogTerms.set(key, term);
    if (catalogTerms.size === 3) break;
  }

  const directMatches = Promise.all(direct.map((track) => matchYouTube(track, phrase)));
  const groups = await Promise.all([...catalogTerms.values()].map((term) => withDeadline(searchYouTubeMusic(term, 4), [], 3200)));
  if (signal.aborted) return deduplicate(library);
  const catalog = [...new Map(groups.flat().filter(eligible).map((track) => [track.streamId, track])).values()];
  const [foundDirect, foundCatalog] = await Promise.all([directMatches, Promise.all(catalog
    .filter((track) => !candidates.has(track.streamId)).map((track) => matchYouTube(track, phrase)))]);

  const online = [...foundCatalog, ...foundDirect].filter((hit): hit is VerifiedHit => hit !== null);
  if (!online.some(({ track }) => !alternateVersion.test(track.title)) && !signal.aborted) {
    const lookup = new Map<string, Track>();
    // Start with the leading catalog recording for each title, then the original search hits.
    const leadTracks = groups.flatMap((group) => group.filter(eligible).slice(0, 2));
    for (const track of [...leadTracks, ...direct]) {
      if (!lookup.has(track.streamId)) lookup.set(track.streamId, track);
    }
    const checked = await Promise.all([...lookup.values()].slice(0, 9).map(async (track) => {
      const lrc = await getLrcLibLyrics(track, { searchOnly: true, signal });
      const text = lrc.plain ?? (lrc.synced ? parseSyncedLyrics(lrc.synced, track.duration).lines.map((line) => line.text).join('\n') : '');
      return verify(track, text, phrase, 'lrclib');
    }));
    online.push(...checked.filter((hit): hit is VerifiedHit => hit !== null));
  }
  const quality = ({ track }: LyricSearchHit) => {
    const musicRank = music.findIndex((candidate) => candidate.streamId === track.streamId);
    const knownArtist = track.artist.trim() && artistLabel(track.artist) !== 'unknown artist';
    return (track.source === 'ytm' ? 2 : 0) + (musicRank >= 0 ? 6 - musicRank : 0) -
      (alternateVersion.test(track.title) ? 6 : 0) - (knownArtist ? 0 : 8);
  };
  online.sort((a, b) => quality(b) - quality(a));
  return deduplicate([...library, ...online]);
}
