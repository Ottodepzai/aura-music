import type { LyricLine, LyricsPayload, LyricWord } from './types.js';

export const MAX_LYRICS_SEARCH_LENGTH = 160;

const LRC_TIME_BODY = String.raw`\d{1,3}:[0-5]\d(?:[.,:]\d{1,3})?`;
const LRC_PREFIX_RE = new RegExp(String.raw`^(?:\[${LRC_TIME_BODY}\])+`);
const LRC_META_TAG_RE = /^\s*\[(?:ti|ar|al|au|by|offset|length|re|ve|id|tool):[^\]]*\]\s*$/i;

export function parseLrcTimestampLabel(label: string): number {
  const normalized = label.trim().replace(',', '.');
  const parts = normalized.split(':');
  if (parts.length === 3) {
    const min = Number(parts[0]);
    const sec = Number(parts[1]);
    const frac = Number(`0.${parts[2] ?? '0'}`);
    return (Number.isFinite(min) ? min : 0) * 60 + (Number.isFinite(sec) ? sec : 0) + (Number.isFinite(frac) ? frac : 0);
  }
  const [minutes, seconds] = parts.map(Number);
  return (Number.isFinite(minutes) ? minutes! : 0) * 60 + (Number.isFinite(seconds) ? seconds! : 0);
}

export function isLyricsSearchQuery(value: string): boolean {
  const normalized = value.trim().normalize('NFC');
  return normalized.length <= MAX_LYRICS_SEARCH_LENGTH &&
    (normalized.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)?.length ?? 0) >= 2;
}

export function isUnstampedLyricRow(row: string): boolean {
  const trimmed = row.trim();
  if (!trimmed || LRC_META_TAG_RE.test(trimmed)) return false;
  return !LRC_PREFIX_RE.test(trimmed);
}

export function formatLrcTimestamp(seconds: number): string {
  const cs = Math.round(Math.max(0, seconds) * 100);
  const min = Math.floor(cs / 6000);
  const sec = Math.floor(cs / 100) % 60;
  return `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}]`;
}

export function shiftLrcTimestamps(input: string, deltaSeconds: number): string {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds === 0) return input;
  const lineStampRe = new RegExp(String.raw`\[(${LRC_TIME_BODY})\]`, 'g');
  const wordStampRe = new RegExp(String.raw`<(${LRC_TIME_BODY})>`, 'g');
  return input
    .replace(lineStampRe, (_full, label: string) =>
      formatLrcTimestamp(Math.max(0, parseLrcTimestampLabel(label) + deltaSeconds))
    )
    .replace(wordStampRe, (_full, label: string) => {
      const formatted = formatLrcTimestamp(Math.max(0, parseLrcTimestampLabel(label) + deltaSeconds));
      return `<${formatted.slice(1, -1)}>`;
    });
}

export function parseSyncedLyrics(input: string, duration = 0): Pick<LyricsPayload, 'syncType' | 'lines'> {
  const offsetMs = Number(input.match(/\[offset:\s*([+-]?\d+)\s*\]/i)?.[1] ?? 0);
  const shift = Number.isFinite(offsetMs) ? offsetMs / 1000 : 0;
  const parsed = new Map<number, { raw: string; wordShift: number }>();
  const maxAllowedStart = duration > 0 ? duration + 2 : Infinity;
  for (const row of input.split(/\r?\n/).slice(0, 750)) {
    const trimmed = row.trimStart();
    const prefix = trimmed.match(LRC_PREFIX_RE)?.[0];
    if (!prefix) continue;
    const raw = trimmed.slice(prefix.length).trim();
    const times = [...prefix.matchAll(/\[([^\]]+)\]/g)].map((match) => parseLrcTimestampLabel(match[1]!));
    for (const time of times) {
      const start = Math.max(0, Number((time - shift).toFixed(3)));
      if (start >= maxAllowedStart) continue;
      if (!parsed.get(start)?.raw) parsed.set(start, { raw, wordShift: time - times[0]! - shift });
    }
  }

  const rows = [...parsed.entries()].sort(([a], [b]) => a - b);
  let enhanced = false;
  const tokenRegex = new RegExp(String.raw`<(${LRC_TIME_BODY})>([^<]*)`, 'g');
  const lines = rows.flatMap(([startTime, row], index): LyricLine[] => {
    if (!row.raw) return [];
    const effectiveEndCeiling = duration > 0 ? Math.max(duration, startTime + 1.5) : Infinity;
    const endTime = Math.min(rows[index + 1]?.[0] ?? startTime + 6, effectiveEndCeiling);
    const tokens = [...row.raw.matchAll(tokenRegex)];
    const text = row.raw.replace(tokenRegex, '$2').trim();
    if (!text || endTime <= startTime) return [];
    let words: LyricWord[] | undefined;
    if (tokens.length > 0 && !row.raw.slice(0, tokens[0]!.index).trim()) {
      words = tokens.flatMap((token, i): LyricWord[] => {
        const label = token[2]!.trim();
        const start = Math.max(startTime, parseLrcTimestampLabel(token[1]!) + row.wordShift);
        const next = tokens[i + 1];
        const end = Math.min(endTime, next ? parseLrcTimestampLabel(next[1]!) + row.wordShift : endTime);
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
