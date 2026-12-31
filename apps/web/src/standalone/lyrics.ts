import {
  normalizeMusicText,
  parseSyncedLyrics,
  type LyricsPayload,
  type LyricSearchHit,
  type Track,
} from '@auramix/shared';
import { nativeFetch } from './bridge';
import { getYouTubeMusicLyrics, isValidYouTubeVideoId, searchStandardYouTube, searchYouTubeMusic } from './innertube';
import { getCachedLyrics, listFavoriteTracks, listPlaylists, saveCachedLyrics } from './storage';

export { getYouTubeMusicLyrics };

interface LrcCandidate {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string;
  plainLyrics?: string;
}

const versionWords = /\b(remix|mix|slowed|sped up|nightcore|acoustic|unplugged|live|karaoke|instrumental|cover|reverb|drill|edit|demo)\b/g;
const variants = (s: string) => [...new Set(normalizeMusicText(s).match(versionWords) ?? [])].sort().join(' ');
const cleanTitle = (s: string) =>
  s
    .replace(/[(\[]\s*(?:official|lyric video|lyrics|audio|music video|mv)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s*[([]?\s*\b(?:feat\.?|ft\.?)\s+.*$/i, '')
    .trim();

export const customLyricsKey = (id: string) => 'custom-lrc:' + id;

export function recordingLyricsKey(id: string, title: string, duration: number): string {
  return 'lyrics:v4:' + JSON.stringify([id, normalizeMusicText(title), Math.round(duration)]);
}

function durationDelta(candidate: LrcCandidate, title: string, artist: string, duration: number): number {
  if (
    typeof candidate.trackName !== 'string' ||
    typeof candidate.artistName !== 'string' ||
    normalizeMusicText(cleanTitle(candidate.trackName)) !== normalizeMusicText(cleanTitle(title)) ||
    variants(candidate.trackName) !== variants(title)
  ) {
    return Infinity;
  }
  const person = normalizeMusicText(artist);
  const credited = normalizeMusicText(candidate.artistName);
  if (
    !person ||
    !credited ||
    !((' ' + credited + ' ').includes(' ' + person + ' ') || (' ' + person + ' ').includes(' ' + credited + ' '))
  ) {
    return Infinity;
  }
  return typeof candidate.duration === 'number' ? Math.abs(candidate.duration - duration) : Infinity;
}

function withDeadline<T>(task: Promise<T>, fallback: T, timeout: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    task.catch(() => fallback),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), timeout);
    }),
  ]).finally(() => clearTimeout(timer));
}

type Recording = Pick<Track, 'title' | 'artist' | 'album' | 'duration'>;

export async function getLrcLibLyrics(
  { title, artist, album, duration }: Recording,
  { searchOnly = false }: { searchOnly?: boolean } = {}
): Promise<{ synced?: string; plain?: string }> {
  const mainArtist = artist.split(',')[0]?.trim() ?? '';
  if (!title || !mainArtist) return {};
  const params = new URLSearchParams({ track_name: cleanTitle(title), artist_name: mainArtist });

  async function fetchCandidates(endpoint: 'get' | 'search', query: URLSearchParams): Promise<LrcCandidate[]> {
    try {
      const timeout = searchOnly ? 2700 : 4500;
      const task = nativeFetch(`https://lrclib.net/api/${endpoint}?${query}`, {
        headers: { 'User-Agent': 'AuraMixUltimate/1.0 (https://github.com/Ottodepzai/aura-music)' },
      }).then(async (response) => {
        if (!response.ok) return [] as LrcCandidate[];
        const data = (await response.json()) as LrcCandidate | LrcCandidate[] | null;
        return Array.isArray(data) ? data : data ? [data] : [];
      });
      return await withDeadline(task, [], timeout);
    } catch {
      return [];
    }
  }

  const tolerance = Math.max(3, Math.min(6, duration * 0.025));
  const difference = (candidate: LrcCandidate) => durationDelta(candidate, title, mainArtist, duration);
  function bestSynced(candidates: LrcCandidate[]) {
    if (duration <= 0) return undefined;
    return candidates
      .filter((candidate) => candidate?.syncedLyrics && difference(candidate) <= tolerance)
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

  candidates.push(...(await fetchCandidates('search', params)));
  return {
    synced: bestSynced(candidates),
    plain: bestPlain(candidates),
  };
}

// ---------- Romanization ----------

const HANGUL_INITIALS = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const HANGUL_VOWELS = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const HANGUL_FINALS = ['', 'k', 'k', 'ks', 'n', 'nj', 'nh', 't', 'l', 'lk', 'lm', 'lb', 'ls', 'lt', 'lp', 'lh', 'm', 'p', 'ps', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];

const KANA_MAP: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', を: 'wo', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
};

export function romanizeIfNeeded(line: string): string | undefined {
  let hasNonLatin = false;
  let out = '';
  for (const ch of line) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0xac00 && code <= 0xd7a3) {
      hasNonLatin = true;
      const offset = code - 0xac00;
      const init = Math.floor(offset / 588);
      const vowel = Math.floor((offset % 588) / 28);
      const fin = offset % 28;
      out += `${HANGUL_INITIALS[init] ?? ''}${HANGUL_VOWELS[vowel] ?? ''}${HANGUL_FINALS[fin] ?? ''}`;
      continue;
    }
    const hira = code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : ch;
    if (KANA_MAP[hira]) {
      hasNonLatin = true;
      out += KANA_MAP[hira];
      continue;
    }
    out += ch;
  }
  return hasNonLatin ? out : undefined;
}

export function plainLyricsPayload(trackId: string, text: string, source: string): LyricsPayload {
  return {
    trackId,
    source,
    syncType: 'plain',
    lines: text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text) => ({ text, startTime: 0, endTime: 0, romanized: romanizeIfNeeded(text) })),
  };
}

// ---------- Resolve lyrics for a track (mimics GET /api/lyrics) ----------

export async function resolveLyricsForTrack(params: {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
}): Promise<LyricsPayload> {
  const { trackId, title, artist, album, duration } = params;
  const id = trackId || (title ? artist + ':' + title : '');
  if (!id) throw new Error('Missing id or title');

  const custom = getCachedLyrics(customLyricsKey(id));
  if (custom) return { ...custom, trackId: id };
  const key = recordingLyricsKey(id, title, duration);
  const cached = getCachedLyrics(key);
  if (cached) return { ...cached, trackId: id };
  const hit = (data: LyricsPayload): LyricsPayload => {
    saveCachedLyrics({ ...data, trackId: key });
    return data;
  };

  const lrc = await getLrcLibLyrics({ title, artist, album, duration });
  if (lrc.synced) {
    const parsed = parseSyncedLyrics(lrc.synced, duration);
    if (parsed.lines.length) {
      return hit({
        ...parsed,
        trackId: id,
        source: 'LRCLIB',
        lines: parsed.lines.map((line) => ({ ...line, romanized: romanizeIfNeeded(line.text) })),
      });
    }
  }
  if (lrc.plain) return hit(plainLyricsPayload(id, lrc.plain, 'LRCLIB'));

  const ytText = await getYouTubeMusicLyrics(trackId);
  if (ytText) return hit(plainLyricsPayload(id, ytText, 'YouTube Music'));
  return { trackId: id, syncType: 'instrumental', source: 'AuraMix', lines: [] };
}

// ---------- Translation (mimics POST /api/lyrics/translate) ----------

async function translateLinesBatch(lines: string[], targetLang: string): Promise<string[]> {
  if (lines.length === 0) return [];
  const SEP = ' ||| ';
  const chunks: Array<{ startIdx: number; items: string[] }> = [];
  let cur: string[] = [];
  let curLen = 0;
  let startIdx = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? '').replace(/\|\|\|/g, ' ').trim();
    if (cur.length > 0 && curLen + line.length + SEP.length > 1800) {
      chunks.push({ startIdx, items: cur });
      cur = [];
      curLen = 0;
      startIdx = i;
    }
    cur.push(line || '♪');
    curLen += line.length + SEP.length;
  }
  if (cur.length > 0) chunks.push({ startIdx, items: cur });

  const out = [...lines];
  for (const ch of chunks) {
    try {
      const joined = ch.items.join('\n');
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
        targetLang
      )}&dt=t&q=${encodeURIComponent(joined)}`;
      const resp = await withDeadline(
        nativeFetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 AuraMixUltimate/1.0' } }),
        null,
        6000
      );
      if (!resp || !resp.ok) continue;
      const json = (await resp.json()) as unknown[];
      const sentences = Array.isArray(json?.[0]) ? (json[0] as Array<[string, string]>) : [];
      const fullTranslated = sentences.map((s) => (Array.isArray(s) ? String(s[0] ?? '') : '')).join('');
      const splitLines = fullTranslated.split(/\r?\n/);
      for (let j = 0; j < ch.items.length; j++) {
        const tr = (splitLines[j] ?? '').trim();
        out[ch.startIdx + j] = tr && tr !== '♪' ? tr : '';
      }
    } catch {
      // keep fallback for chunk
    }
  }
  return out;
}

function fastHash(input: string): string {
  let h1 = 2166136261;
  let h2 = 5381;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 16777619);
    h2 = ((h2 << 5) + h2 + c) | 0;
  }
  return `${(h1 >>> 0).toString(16)}${(h2 >>> 0).toString(16)}`;
}

export async function translateLyrics(
  basePayload: LyricsPayload,
  targetLang: string
): Promise<LyricsPayload> {
  const lang = (targetLang || 'vi').trim().toLowerCase();
  if (!basePayload || !Array.isArray(basePayload.lines) || basePayload.lines.length === 0) {
    throw new Error('No lyrics lines to translate');
  }
  const contentHash = fastHash(JSON.stringify(basePayload.lines));
  const cacheKey = `${basePayload.trackId}:tr:${lang}:${contentHash}`;
  const cachedTranslated = getCachedLyrics(cacheKey);
  if (cachedTranslated) {
    return { ...cachedTranslated, trackId: basePayload.trackId, customLrc: basePayload.customLrc };
  }

  const sourceTexts = basePayload.lines.map((l) => l.text);
  const translated = await translateLinesBatch(sourceTexts, lang);

  const enriched: LyricsPayload = {
    ...basePayload,
    lines: basePayload.lines.map((line, i) => {
      const tr = translated[i]?.trim();
      return {
        ...line,
        translation: tr && tr.toLowerCase() !== line.text.trim().toLowerCase() ? tr : line.translation,
      };
    }),
  };
  saveCachedLyrics({ ...enriched, trackId: cacheKey });
  return enriched;
}

// ---------- Lyric search (mimics /api/search/lyrics) ----------

const tokenPattern = /[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}\p{M}]+)*/gu;
const foldToken = (text: string) => normalizeMusicText(text.replace(/['’]/g, ''));
const alternateVersion = /\b(?:cover|remix|lo[ -]?fi|sped up|slowed|nightcore|reverb|live|parody)\b/i;
const ignoredVideo = /\b(?:karaoke|instrumental|playlist|nonstop|mashup|compilation|reaction)\b/i;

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
    const before =
      left < start - 36 ? '…' + space(text.slice(start - 36, start)) : space(text.slice(left, start)).trimStart();
    const after = right > end + 36 ? space(text.slice(end, end + 36)) + '…' : space(text.slice(end, right)).trimEnd();
    return { before, match: space(text.slice(start, end)), after };
  }
  return null;
}

type VerifiedHit = LyricSearchHit & { lyricFingerprint: string };

function artistLabel(artist: string): string {
  return normalizeMusicText(artist.split(',')[0] ?? artist).replace(/\s+(?:official|vevo|topic)$/i, '');
}

function titleParts(track: Track): string[] {
  const parts = track.title.replace(/^\s*\[[^\]]*\]\s*/, '').split(/\s+(?:-|–|—|\||\/\/)\s+/);
  if (parts.length > 1 && normalizeMusicText(parts[0]!) === artistLabel(track.artist)) parts.shift();
  return parts
    .map((part) =>
      part
        .replace(/\s*\([^)]*(?:feat\.?|ft\.?|official|lyric|audio|video|mv|lofi|remix|\bver\b)[^)]*\)/gi, '')
        .replace(/\s*\[[^\]]*\]/g, '')
        .trim()
    )
    .filter(Boolean);
}

function verify(track: Track, text: string, phrase: string[], lyricSource: LyricSearchHit['lyricSource']): VerifiedHit | null {
  const excerpt = findExcerpt(text, phrase);
  if (!excerpt) return null;
  const lyricFingerprint = fastHash(normalizeMusicText(text));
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

function eligible(track: Track): boolean {
  return (
    isValidYouTubeVideoId(track.streamId) &&
    track.duration >= 45 &&
    track.duration <= 660 &&
    !ignoredVideo.test(track.title)
  );
}

function libraryMatches(phrase: string[]): VerifiedHit[] {
  const tracks = [...listFavoriteTracks(), ...listPlaylists().flatMap((playlist) => playlist.tracks)];
  const unique = new Map(tracks.map((track) => [track.streamId || track.id, track]));
  const matches: VerifiedHit[] = [];
  for (const [id, track] of unique) {
    const lyric =
      getCachedLyrics(customLyricsKey(id)) ?? getCachedLyrics(recordingLyricsKey(id, track.title, track.duration));
    const lines = lyric?.lines;
    if (!lines?.length) continue;
    const match = verify(track, lines.map((line) => line.text).join('\n'), phrase, 'library');
    if (match) matches.push(match);
    if (matches.length === 8) break;
  }
  return matches;
}

const publicLyricsCache = new Map<string, { text: string; until: number }>();

async function getPublicYouTubeLyrics(id: string): Promise<string | null> {
  const cached = publicLyricsCache.get(id);
  if (cached && cached.until > Date.now()) return cached.text;
  const text = await withDeadline(getYouTubeMusicLyrics(id), null, 5500);
  const clipped = text ? text.slice(0, 16_000) : null;
  if (clipped) {
    if (publicLyricsCache.size >= 120) {
      const firstKey = publicLyricsCache.keys().next().value;
      if (firstKey) publicLyricsCache.delete(firstKey);
    }
    publicLyricsCache.set(id, { text: clipped, until: Date.now() + 30 * 60_000 });
  }
  return clipped;
}

async function matchYouTube(track: Track, phrase: string[]): Promise<VerifiedHit | null> {
  const text = await getPublicYouTubeLyrics(track.streamId);
  return text ? verify(track, text, phrase, 'youtube') : null;
}

export async function searchLyricsStandalone(rawQuery: string): Promise<LyricSearchHit[]> {
  const query = rawQuery.trim().normalize('NFC');
  const phrase = Array.from(query.matchAll(tokenPattern), ([word]) => foldToken(word!)).filter(Boolean);
  if (phrase.length < 2) return [];
  const library = libraryMatches(phrase);
  if (library.length >= 8) return deduplicate(library);

  const quoted = `"${query.replace(/["“”]/g, '').trim()}"`;
  const hint = /[ăâđêôơưấầẩẫậắằẳẵặếềểễệốồổỗộớờởỡợứừửữựạảẹẻịọỏụủỵ]/iu.test(query)
    ? 'lời bài hát'
    : 'lyrics';
  const [literal, music, plain, withHint] = await Promise.all([
    withDeadline(searchStandardYouTube(quoted, 6), [] as Track[], 5000),
    withDeadline(searchYouTubeMusic(query, 5), [] as Track[], 5000),
    withDeadline(searchStandardYouTube(query, 5), [] as Track[], 5000),
    withDeadline(searchStandardYouTube(`${query} ${hint}`, 6), [] as Track[], 5000),
  ]);

  const candidates = new Map<string, Track>();
  for (let rank = 0; rank < 6; rank++) {
    for (const group of [literal, music, plain, withHint]) {
      const track = group[rank];
      if (track && eligible(track) && !candidates.has(track.streamId)) candidates.set(track.streamId, track);
    }
    if (candidates.size >= 8) break;
  }
  const direct = [...candidates.values()].slice(0, 8);

  const catalogTerms = new Map<string, string>();
  for (const track of [...literal, ...withHint].filter(eligible)) {
    const parts = titleParts(track);
    const title = parts[0];
    if (!title || title.length < 4) continue;
    const credit = parts[1]?.split(/\s+(?:feat\.?|ft\.?)\s+/i)[0];
    const term =
      credit && !alternateVersion.test(credit) && !/\b(?:lyrics?|official|video|audio)\b/i.test(credit)
        ? `${title} ${credit}`
        : title;
    const key = normalizeMusicText(title);
    if (!catalogTerms.has(key)) catalogTerms.set(key, term);
    if (catalogTerms.size === 2) break;
  }

  const directMatches = Promise.all(direct.map((track) => matchYouTube(track, phrase)));
  const groups = await Promise.all(
    [...catalogTerms.values()].map((term) => withDeadline(searchYouTubeMusic(term, 4), [] as Track[], 4000))
  );
  const catalog = [...new Map(groups.flat().filter(eligible).map((track) => [track.streamId, track])).values()];
  const [foundDirect, foundCatalog] = await Promise.all([
    directMatches,
    Promise.all(
      catalog.filter((track) => !candidates.has(track.streamId)).map((track) => matchYouTube(track, phrase))
    ),
  ]);

  const online = [...foundCatalog, ...foundDirect].filter((hit): hit is VerifiedHit => hit !== null);
  if (!online.some(({ track }) => !alternateVersion.test(track.title))) {
    const lookup = new Map<string, Track>();
    const leadTracks = groups.flatMap((group) => group.filter(eligible).slice(0, 1));
    for (const track of [...leadTracks, ...direct]) {
      if (!lookup.has(track.streamId)) lookup.set(track.streamId, track);
    }
    const checked = await Promise.all(
      [...lookup.values()].slice(0, 5).map(async (track) => {
        const lrc = await getLrcLibLyrics(track, { searchOnly: true });
        const text =
          lrc.plain ??
          (lrc.synced ? parseSyncedLyrics(lrc.synced, track.duration).lines.map((line) => line.text).join('\n') : '');
        return verify(track, text, phrase, 'lrclib');
      })
    );
    online.push(...checked.filter((hit): hit is VerifiedHit => hit !== null));
  }
  const quality = ({ track }: LyricSearchHit) => {
    const musicRank = music.findIndex((candidate) => candidate.streamId === track.streamId);
    const knownArtist = track.artist.trim() && artistLabel(track.artist) !== 'unknown artist';
    return (
      (track.source === 'ytm' ? 2 : 0) +
      (musicRank >= 0 ? 6 - musicRank : 0) -
      (alternateVersion.test(track.title) ? 6 : 0) -
      (knownArtist ? 0 : 8)
    );
  };
  online.sort((a, b) => quality(b) - quality(a));
  return deduplicate([...library, ...online]);
}
