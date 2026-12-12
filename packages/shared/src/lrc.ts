import type { LyricLine, LyricsPayload, LyricWord } from './types.js';

export const MAX_LYRICS_SEARCH_LENGTH = 160;

export function isLyricsSearchQuery(value: string): boolean {
  return value.length <= MAX_LYRICS_SEARCH_LENGTH &&
    (value.normalize('NFC').match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)?.length ?? 0) >= 2;
}

export function formatLrcTimestamp(seconds: number): string {
  const cs = Math.round(Math.max(0, seconds) * 100);
  const min = Math.floor(cs / 6000);
  const sec = Math.floor(cs / 100) % 60;
  return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}]`;
}

export function parseSyncedLyrics(input: string, duration = 0): Pick<LyricsPayload, 'syncType' | 'lines'> {
  const timestamp = (label: string) => {
    const [minutes, seconds] = label.split(':').map(Number);
    return minutes! * 60 + seconds!;
  };
  const offsetMs = Number(input.match(/\[offset:\s*([+-]?\d+)\s*\]/i)?.[1] ?? 0);
  const shift = Number.isFinite(offsetMs) ? offsetMs / 1000 : 0;
  const parsed = new Map<number, { raw: string; wordShift: number }>();
  for (const row of input.split(/\r?\n/).slice(0, 750)) {
    const prefix = row.trimStart().match(/^(?:\[\d{1,3}:[0-5]\d(?:\.\d{1,3})?\])+/)?.[0];
    if (!prefix) continue;
    const raw = row.trimStart().slice(prefix.length).trim();
    const times = [...prefix.matchAll(/\[([^\]]+)\]/g)].map((match) => timestamp(match[1]!));
    for (const time of times) {
      const start = Math.max(0, time - shift);
      if (duration > 0 && start >= duration) continue;
      if (!parsed.get(start)?.raw) parsed.set(start, { raw, wordShift: time - times[0]! - shift });
    }
  }

  const rows = [...parsed.entries()].sort(([a], [b]) => a - b);
  let enhanced = false;
  const lines = rows.flatMap(([startTime, row], index): LyricLine[] => {
    if (!row.raw) return [];
    const endTime = Math.min(rows[index + 1]?.[0] ?? startTime + 6, duration > 0 ? duration : Infinity);
    const tokenPattern = /<(\d{1,3}:[0-5]\d(?:\.\d{1,3})?)>([^<]*)/g;
    const tokens = [...row.raw.matchAll(tokenPattern)];
    const text = row.raw.replace(tokenPattern, '$2').trim();
    if (!text || endTime <= startTime) return [];
    let words: LyricWord[] | undefined;
    if (tokens.length > 0 && !row.raw.slice(0, tokens[0]!.index).trim()) {
      words = tokens.flatMap((token, i): LyricWord[] => {
        const label = token[2]!.trim();
        const start = Math.max(startTime, timestamp(token[1]!) + row.wordShift);
        const next = tokens[i + 1];
        const end = Math.min(endTime, next ? timestamp(next[1]!) + row.wordShift : endTime);
        return label && end > start ? [{ text: label, startTime: start, endTime: end }] : [];
      });
      if (words.map((word) => word.text).join(' ') !== text.replace(/\s+/g, ' ')) words = undefined;
      if (words?.length) enhanced = true;
    }
    return [{ startTime, endTime, text, ...(words?.length ? { words } : {}) }];
  });
  return { syncType: enhanced ? 'syllable' : 'line', lines };
}

export function findActiveLyricLine(lines: LyricLine[], time: number): number {
  let left = 0;
  let right = lines.length;
  while (left < right) {
    const mid = Math.floor((left + right) / 2);
    if (lines[mid]!.startTime <= time) left = mid + 1;
    else right = mid;
  }
  return left > 0 && time < lines[left - 1]!.endTime ? left - 1 : -1;
}
