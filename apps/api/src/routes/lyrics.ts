import type { LyricLine, LyricsPayload, LyricWord } from '@auramix/shared';
import { Hono } from 'hono';
import { getCachedLyrics, saveCachedLyrics } from '../db/sqlite.js';
import { getDemoSpec } from '../services/demoAudio.js';
import { getInnertube } from '../services/youtube.js';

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

function parseTimestamp(mm: string, ss: string): number {
  return Number.parseInt(mm, 10) * 60 + Number.parseFloat(ss);
}

function parseLrcOrElrc(syncedText: string, totalDuration = 210): { syncType: 'syllable' | 'line'; lines: LyricLine[] } {
  const rawRows = syncedText.split(/\r?\n/);
  const parsed: Array<{ time: number; rawContent: string }> = [];

  for (const row of rawRows) {
    const match = row.match(/^\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\](.*)$/);
    if (!match) continue;
    const time = parseTimestamp(match[1]!, match[2]!);
    const content = (match[3] ?? '').trim();
    if (!content) continue;
    parsed.push({ time, rawContent: content });
  }

  parsed.sort((a, b) => a.time - b.time);

  let hasWordTimestamps = false;
  const lines: LyricLine[] = parsed.map((item, idx) => {
    const nextTime = parsed[idx + 1]?.time ?? Math.max(item.time + 4.5, totalDuration);
    const wordTagRegex = /<(\d{1,3}):(\d{2}(?:\.\d{1,3})?)>([^<]+)/g;
    const wordMatches = [...item.rawContent.matchAll(wordTagRegex)];

    if (wordMatches.length > 0) {
      hasWordTimestamps = true;
      const words: LyricWord[] = wordMatches.map((wm, wIdx) => {
        const wStart = parseTimestamp(wm[1]!, wm[2]!);
        const nextWm = wordMatches[wIdx + 1];
        const wEnd = nextWm ? parseTimestamp(nextWm[1]!, nextWm[2]!) : nextTime;
        return {
          text: (wm[3] ?? '').trim(),
          startTime: wStart,
          endTime: Math.max(wStart + 0.08, wEnd),
        };
      }).filter((w) => Boolean(w.text));

      const cleanText = words.map((w) => w.text).join(' ');
      return {
        startTime: item.time,
        endTime: nextTime,
        text: cleanText,
        romanized: romanizeIfNeeded(cleanText),
        words,
      };
    }

    const cleanText = item.rawContent.replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim();
    return {
      startTime: item.time,
      endTime: nextTime,
      text: cleanText,
      romanized: romanizeIfNeeded(cleanText),
      words: buildProportionalWords(cleanText, item.time, nextTime),
    };
  });

  return {
    syncType: hasWordTimestamps ? 'syllable' : 'line',
    lines,
  };
}

lyricsRoutes.get('/', async (c) => {
  const trackId = (c.req.query('id') || '').trim();
  const title = (c.req.query('title') || '').trim();
  const artist = (c.req.query('artist') || '').trim();
  const album = (c.req.query('album') || '').trim();
  const duration = Number.parseFloat(c.req.query('duration') || '210') || 210;

  const cacheKey = trackId || `${artist}:${title}`;
  if (!cacheKey) {
    return c.json({ error: 'Missing id or title' }, 400);
  }

  const cached = getCachedLyrics(cacheKey);
  if (cached) {
    return c.json(cached);
  }

  // 1. Studio Demo Track Syllable-Synced Bilingual Lyrics
  if (trackId.startsWith('demo:')) {
    const spec = getDemoSpec(trackId);
    if (spec) {
      const payload: LyricsPayload = {
        trackId: cacheKey,
        syncType: 'syllable',
        source: 'AuraMix Studio ELRC',
        lines: spec.lyrics.map((l) => ({
          ...l,
          romanized: romanizeIfNeeded(l.text),
          words: buildProportionalWords(l.text, l.startTime, l.endTime),
        })),
      };
      saveCachedLyrics(payload);
      return c.json(payload);
    }
  }

  // 2. Query LRCLIB (exact match -> search fallback)
  if (title) {
    try {
      const cleanTitle = title.replace(/\((official|lyric|audio|video)[^)]*\)/gi, '').trim();
      const primaryArtist = artist.split(',')[0]?.trim() || artist;

      const getUrl = new URL('https://lrclib.net/api/get');
      getUrl.searchParams.set('track_name', cleanTitle);
      getUrl.searchParams.set('artist_name', primaryArtist);
      if (album && album !== 'Single' && album !== 'YouTube') {
        getUrl.searchParams.set('album_name', album);
      }
      getUrl.searchParams.set('duration', String(Math.round(duration)));

      let lrcItem: { syncedLyrics?: string; plainLyrics?: string; instrumental?: boolean } | null = null;
      const exactResp = await fetch(getUrl.toString(), {
        headers: { 'User-Agent': 'AuraMixUltimate/1.0 (https://localhost)' },
      });
      if (exactResp.ok) {
        lrcItem = (await exactResp.json()) as { syncedLyrics?: string; plainLyrics?: string; instrumental?: boolean };
      } else {
        const searchResp = await fetch(
          `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${primaryArtist}`)}`,
          { headers: { 'User-Agent': 'AuraMixUltimate/1.0 (https://localhost)' } }
        );
        if (searchResp.ok) {
          const arr = (await searchResp.json()) as Array<{
            syncedLyrics?: string;
            plainLyrics?: string;
            instrumental?: boolean;
          }>;
          lrcItem = arr.find((x) => Boolean(x.syncedLyrics)) ?? arr[0] ?? null;
        }
      }

      if (lrcItem?.syncedLyrics) {
        const parsed = parseLrcOrElrc(lrcItem.syncedLyrics, duration);
        if (parsed.lines.length > 0) {
          const payload: LyricsPayload = {
            trackId: cacheKey,
            syncType: parsed.syncType,
            source: 'LRCLIB Synced',
            lines: parsed.lines,
          };
          saveCachedLyrics(payload);
          return c.json(payload);
        }
      }

      if (lrcItem?.plainLyrics) {
        const rawLines = lrcItem.plainLyrics
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        const step = duration / Math.max(1, rawLines.length);
        const lines: LyricLine[] = rawLines.map((txt, i) => ({
          startTime: Number((i * step).toFixed(2)),
          endTime: Number(((i + 1) * step).toFixed(2)),
          text: txt,
          romanized: romanizeIfNeeded(txt),
          words: buildProportionalWords(txt, i * step, (i + 1) * step),
        }));
        const payload: LyricsPayload = {
          trackId: cacheKey,
          syncType: 'plain',
          source: 'LRCLIB',
          lines,
        };
        saveCachedLyrics(payload);
        return c.json(payload);
      }
    } catch {
      // Fall through to YouTube Music lyrics
    }
  }

  // 3. YouTube Music Innertube Lyrics Fallback
  const videoId = trackId.replace(/^(ytm:|yt:|sp:)/, '');
  if (videoId && !videoId.startsWith('local:')) {
    try {
      const yt = await getInnertube();
      const ytmLyrics = await yt.music.getLyrics(videoId);
      const text = ytmLyrics?.description?.text || '';
      if (text) {
        const rawLines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        const step = duration / Math.max(1, rawLines.length);
        const payload: LyricsPayload = {
          trackId: cacheKey,
          syncType: 'plain',
          source: 'YouTube Music',
          lines: rawLines.map((txt, i) => ({
            startTime: Number((i * step).toFixed(2)),
            endTime: Number(((i + 1) * step).toFixed(2)),
            text: txt,
            romanized: romanizeIfNeeded(txt),
            words: buildProportionalWords(txt, i * step, (i + 1) * step),
          })),
        };
        saveCachedLyrics(payload);
        return c.json(payload);
      }
    } catch {
      // Instrumental / unavailable
    }
  }

  return c.json({
    trackId: cacheKey,
    syncType: 'instrumental',
    source: 'AuraMix',
    lines: [
      {
        startTime: 0,
        endTime: duration,
        text: '♪ Instrumental / Pure Audio Groove ♪',
      },
    ],
  } satisfies LyricsPayload);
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

    const cacheKey = `${basePayload.trackId}:tr:${targetLang}`;
    const cachedTranslated = getCachedLyrics(cacheKey);
    if (cachedTranslated) {
      return c.json(cachedTranslated);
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

    saveCachedLyrics( { ...enriched, trackId: cacheKey } );
    if (targetLang === 'vi' && basePayload.trackId) {
      saveCachedLyrics(enriched);
    }

    return c.json(enriched);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Lyrics translation failed' },
      500
    );
  }
});
