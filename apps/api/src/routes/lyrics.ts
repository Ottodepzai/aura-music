import { createHash } from 'node:crypto';
import { parseSyncedLyrics, type LyricsPayload, type LyricWord } from '@auramix/shared';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCachedLyrics, getCachedLyrics, saveCachedLyrics } from '../db/sqlite.js';
import { getDemoSpec } from '../services/demoAudio.js';
import { getInnertube, isValidYouTubeVideoId } from '../services/youtube.js';

export const lyricsRoutes = new Hono();

// Lightweight Hangul & Kana romanizer for K-Pop / J-Pop tracks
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

function romanizeIfNeeded(line: string): string | undefined {
  let hasNonLatin = false;
  let out = '';

  for (const ch of line) {
    const code = ch.codePointAt(0) ?? 0;
    // Hangul syllable block
    if (code >= 0xac00 && code <= 0xd7a3) {
      hasNonLatin = true;
      const offset = code - 0xac00;
      const init = Math.floor(offset / 588);
      const vowel = Math.floor((offset % 588) / 28);
      const fin = offset % 28;
      out += `${HANGUL_INITIALS[init] ?? ''}${HANGUL_VOWELS[vowel] ?? ''}${HANGUL_FINALS[fin] ?? ''}`;
      continue;
    }
    // Hiragana / Katakana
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

function buildProportionalWords(text: string, startTime: number, endTime: number): LyricWord[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const activeSpan = Math.max(0.4, (endTime - startTime) * 0.92);
  const weights = tokens.map((w) => Math.max(1.5, w.length));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  let cursor = startTime;
  return tokens.map((tok, idx) => {
    const dur = (weights[idx]! / totalWeight) * activeSpan;
    const word: LyricWord = {
      text: tok,
      startTime: Number(cursor.toFixed(3)),
      endTime: Number((cursor + dur).toFixed(3)),
    };
    cursor += dur;
    return word;
  });
}

function plainLyrics(trackId: string, text: string, source: string): LyricsPayload {
  return {
    trackId, source, syncType: 'plain',
    lines: text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((text) =>
      ({ text, startTime: 0, endTime: 0, romanized: romanizeIfNeeded(text) })),
  };
}

interface LrcCandidate {
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string;
  plainLyrics?: string;
}

const normalize = (str: string) => str.normalize('NFD').toLowerCase()
  .replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const versionWords = /\b(remix|mix|slowed|sped up|nightcore|acoustic|unplugged|live|karaoke|instrumental|cover|reverb|drill|edit|demo)\b/g;
const variants = (s: string) => [...new Set(normalize(s).match(versionWords) ?? [])].sort().join(' ');
const cleanTitle = (s: string) => s.replace(/[(\[]\s*(?:official|lyric video|lyrics|audio|music video|mv)\b[^)\]]*[)\]]/gi, '')
  .replace(/\s*[([]?\s*\b(?:feat\.?|ft\.?)\s+.*$/i, '').trim();

function durationDelta(candidate: LrcCandidate, title: string, artist: string, duration: number): number {
  if (typeof candidate.trackName !== 'string' || typeof candidate.artistName !== 'string' ||
      normalize(cleanTitle(candidate.trackName)) !== normalize(cleanTitle(title)) ||
      variants(candidate.trackName) !== variants(title)) return Infinity;
  const person = normalize(artist);
  const credited = normalize(candidate.artistName);
  if (!person || !credited || !((' ' + credited + ' ').includes(' ' + person + ' ') ||
      (' ' + person + ' ').includes(' ' + credited + ' '))) return Infinity;
  return typeof candidate.duration === 'number' ? Math.abs(candidate.duration - duration) : Infinity;
}

const customKey = (id: string) => 'custom-lrc:' + id;
lyricsRoutes.use('/custom', bodyLimit({ maxSize: 140_000 }));
lyricsRoutes.put('/custom', async (c) => {
  const body = await c.req.json().catch(() => null);
  const id = body?.id;
  const lrc = body?.lrc;
  const duration = Number(body?.duration) || 0;
  if (typeof id !== 'string' || !id.trim() || id.length > 160 ||
      typeof lrc !== 'string' || !lrc.trim() || lrc.length > 120_000) {
    return c.json({ error: 'Invalid LRC' }, 400);
  }
  const parsed = parseSyncedLyrics(lrc, duration);
  if (!parsed.lines.length) return c.json({ error: 'No valid timestamps' }, 400);
  const payload: LyricsPayload = { ...parsed, trackId: id, customLrc: lrc, source: 'AuraMix Lyric Studio' };
  saveCachedLyrics({ ...payload, trackId: customKey(id) });
  return c.json(payload);
});

lyricsRoutes.delete('/custom', (c) => {
  const id = (c.req.query('id') || '').trim();
  if (!id || id.length > 160) return c.json({ error: 'Invalid track id' }, 400);
  deleteCachedLyrics(customKey(id));
  return c.json({ ok: true });
});

lyricsRoutes.get('/', async (c) => {
  const trackId = (c.req.query('id') || '').trim();
  const title = (c.req.query('title') || '').trim();
  const artist = (c.req.query('artist') || '').trim();
  const album = (c.req.query('album') || '').trim();
  const duration = Math.max(0, Number(c.req.query('duration')) || 0);
  const id = trackId || (title ? artist + ':' + title : '');
  if (!id) return c.json({ error: 'Missing id or title' }, 400);

  const custom = getCachedLyrics(customKey(id));
  if (custom) return c.json({ ...custom, trackId: id });
  const key = 'lyrics:v4:' + JSON.stringify([id, normalize(title), Math.round(duration)]);
  const cached = getCachedLyrics(key);
  if (cached) return c.json({ ...cached, trackId: id });
  const hit = (data: LyricsPayload) => {
    saveCachedLyrics({ ...data, trackId: key });
    return c.json(data);
  };

  if (trackId.startsWith('demo:')) {
    const spec = getDemoSpec(trackId);
    if (spec) return hit({
      trackId: id, syncType: 'syllable', source: 'AuraMix Studio ELRC',
      lines: spec.lyrics.map((l) => ({ ...l, words: buildProportionalWords(l.text, l.startTime, l.endTime) })),
    });
  }

  const mainArtist = artist.split(',')[0]?.trim() ?? '';
  const options = {
    headers: { 'User-Agent': 'AuraMixUltimate/1.0 (https://github.com/Ottodepzai/aura-music)' },
    signal: AbortSignal.timeout(4500),
  };
  if (title && mainArtist) {
    const get = new URL('https://lrclib.net/api/get');
    get.searchParams.set('track_name', cleanTitle(title));
    get.searchParams.set('artist_name', mainArtist);
    if (album && album !== 'Single' && album !== 'YouTube') get.searchParams.set('album_name', album);
    if (duration > 0) get.searchParams.set('duration', String(Math.round(duration)));
    const search = new URL('https://lrclib.net/api/search');
    search.searchParams.set('track_name', cleanTitle(title));
    search.searchParams.set('artist_name', mainArtist);

    const candidates: LrcCandidate[] = [];
    try {
      const res = await fetch(get, options);
      if (res.ok) candidates.push(await res.json() as LrcCandidate);
    } catch { /* use search or direct YouTube metadata */ }
    const tolerance = Math.max(3, Math.min(6, duration * 0.025));
    const bestSynced = () => candidates
      .filter((item) => item?.syncedLyrics && duration > 0 && durationDelta(item, title, mainArtist, duration) <= tolerance)
      .sort((a, b) => durationDelta(a, title, mainArtist, duration) - durationDelta(b, title, mainArtist, duration))[0];
    if (!bestSynced()) {
      try {
        const res = await fetch(search, { ...options, signal: AbortSignal.timeout(4500) });
        if (res.ok) candidates.push(...await res.json() as LrcCandidate[]);
      } catch { /* use direct YouTube metadata */ }
    }
    const synced = bestSynced();
    if (synced?.syncedLyrics) {
      const parsed = parseSyncedLyrics(synced.syncedLyrics, duration);
      if (parsed.lines.length) return hit({
        ...parsed, trackId: id, source: 'LRCLIB',
        lines: parsed.lines.map((line) => ({ ...line, romanized: romanizeIfNeeded(line.text) })),
      });
    }
    const plain = candidates.find((item) => item?.plainLyrics &&
      durationDelta(item, title, mainArtist, duration) <= tolerance);
    if (plain?.plainLyrics) return hit(plainLyrics(id, plain.plainLyrics, 'LRCLIB'));
  }

  if (isValidYouTubeVideoId(trackId)) {
    try {
      const yt = await getInnertube();
      const result = await yt.music.getLyrics(trackId);
      const text = result?.description?.text;
      if (text) return hit(plainLyrics(id, text, 'YouTube Music'));
    } catch { /* no lyrics available */ }
  }
  return c.json({ trackId: id, syncType: 'instrumental', source: 'AuraMix', lines: [] } satisfies LyricsPayload);
});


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
  if (cur.length > 0) {
    chunks.push({ startIdx, items: cur });
  }

  const out = [...lines];
  for (const ch of chunks) {
    try {
      const joined = ch.items.join('\n');
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
        targetLang
      )}&dt=t&q=${encodeURIComponent(joined)}`;
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 AuraMixUltimate/1.0' },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) continue;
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

lyricsRoutes.post('/translate', async (c) => {
  try {
    const body = (await c.req.json()) as {
      trackId?: string;
      targetLang?: string;
      payload?: LyricsPayload;
    };
    const targetLang = (body.targetLang || 'vi').trim().toLowerCase();
    const trackId = (body.trackId || body.payload?.trackId || '').trim();
    const basePayload = body.payload || (trackId ? getCachedLyrics(trackId) : null);

    if (!basePayload || !Array.isArray(basePayload.lines) || basePayload.lines.length === 0) {
      return c.json({ error: 'No lyrics lines to translate' }, 400);
    }

    const contentHash = createHash('sha256').update(JSON.stringify(basePayload.lines)).digest('hex');
    const cacheKey = `${basePayload.trackId}:tr:${targetLang}:${contentHash}`;
    const cachedTranslated = getCachedLyrics(cacheKey);
    if (cachedTranslated) {
      return c.json({ ...cachedTranslated, trackId: basePayload.trackId, customLrc: basePayload.customLrc });
    }

    const sourceTexts = basePayload.lines.map((l) => l.text);
    const translated = await translateLinesBatch(sourceTexts, targetLang);

    const enriched: LyricsPayload = {
      ...basePayload,
      lines: basePayload.lines.map((line, i) => {
        const tr = translated[i]?.trim();
        return {
          ...line,
          translation:
            tr && tr.toLowerCase() !== line.text.trim().toLowerCase()
              ? tr
              : line.translation,
        };
      }),
    };

    saveCachedLyrics({ ...enriched, trackId: cacheKey });

    return c.json(enriched);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Lyrics translation failed' },
      500
    );
  }
});
