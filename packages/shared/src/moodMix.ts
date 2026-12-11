import { getHarmonicCompatibility, transitionCost } from './camelot.js';
import type { Track } from './types.js';

export const MOOD_CHIPS = ['Relax', 'Sleep', 'Energize', 'Sad', 'Romance', 'Feel Good', 'Workout', 'Party', 'Commute', 'Focus'] as const;
export type MoodChip = (typeof MOOD_CHIPS)[number];

const stylePatterns = [
  ['Lo-fi', /\b(?:lo fi|lofi|chillhop)\b/],
  ['Piano', /\bpiano\b/],
  ['Ambient', /\b(?:ambient|soundscape|nhac thien|rain sounds|tieng mua|white noise)\b/],
  ['Acoustic', /\b(?:acoustic|unplugged|fingerstyle)\b/],
  ['Ballad', /\b(?:ballad|piano ballad|love songs?|slow jam)\b/],
  ['House', /\b(?:house|vinahouse|tech house|disco)\b/],
  ['EDM', /\b(?:edm|techno|trance|drum and bass|drum n bass|dnb|hardstyle)\b/],
  ['Hip-hop', /\b(?:hip hop|hiphop|rap|trap|drill)\b/],
  ['Indie', /\bindie\b/],
  ['Funk & Soul', /\b(?:funk|soul|motown)\b/],
  ['City Pop', /\bcity pop\b/],
  ['Pop', /\b(?:pop|vpop|kpop|v pop|k pop|j pop|synthpop|dance pop)\b/],
  ['Instrumental', /\b(?:instrumental|khong loi|no vocals|piano solo)\b/],
] as const;

export function normalizeMusicText(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function measured(track: Track): boolean {
  return track.analyzed === true && (track.bpmConfidence ?? 0) >= 0.55 && Number.isFinite(track.bpm);
}

export function matchMoodStyle(track: Track, mood: MoodChip): string | null {
  if (track.duration > 0 && (track.duration < 45 || track.duration > (mood === 'Sleep' ? 1200 : 600))) return null;
  const text = normalizeMusicText(`${track.title} ${track.album}`);
  const style = stylePatterns.find(([, pattern]) => pattern.test(text))?.[0];
  const loud = /\b(?:hardstyle|bass boosted|nightcore|sped up|vinahouse|techno|dubstep|metal|phonk|nonstop|hard rock|club mix)\b/.test(text);
  const collection = /\b(?:podcast|audiobook|guided meditation|huong dan|news|talk show|interview|playlist|nonstop|megamix|compilation|album mix|lien khuc|tong hop)\b/.test(text);
  if (collection) return null;
  const tooLoudForCalm = loud || (/\bremix\b/.test(text) && style !== 'Lo-fi' && style !== 'Acoustic' && style !== 'Ambient');
  const hasEnergy = track.analyzed === true && typeof track.energy === 'number' && Number.isFinite(track.energy);
  const energy = hasEnergy ? track.energy! : undefined;
  const bpm = measured(track) ? track.bpm : undefined;
  const calm = style === 'Lo-fi' || style === 'Piano' || style === 'Ambient' || style === 'Acoustic' ||
    /\b(?:chillout|soft music|nhac thu gian|chill music|relaxing music)\b/.test(text);
  const sleep = /\b(?:sleep music|deep sleep|for sleep|lullab(?:y|ies)|ru ngu|nhac ngu|easy sleep|bedtime music|soft piano|gentle piano|peaceful piano)\b/.test(text);
  const focus = /\b(?:study|focus music|for focus|for studying|nhac hoc bai|nhac tap trung|instrumental|khong loi|no vocals)\b/.test(text);
  const dance = style === 'House' || style === 'EDM' ||
    /\b(?:dance pop|dance music|dance remix|party mix|club mix)\b/.test(text);
  const workout = /\b(?:workout|gym mix|gym music|running music|cardio|tap luyen)\b/.test(text);
  const sad = /\b(?:heartbreak|sad (?:song|songs|ballad)|that tinh|chia tay|het yeu|nhac buon|tam trang|melancholy)\b/.test(text);
  const romance = /\b(?:love songs?|tinh ca|tinh yeu|romantic|lang man|nhac yeu|sweet love)\b/.test(text);

  switch (mood) {
    case 'Sleep':
      return !tooLoudForCalm && (energy === undefined || energy <= 0.38) && (bpm === undefined || bpm <= 92) &&
        (sleep || style === 'Ambient' || (style === 'Piano' && energy !== undefined)) ? style ?? 'Ambient' : null;
    case 'Relax':
      return !tooLoudForCalm && calm && (energy === undefined || energy <= 0.56) &&
        (bpm === undefined || bpm <= 114) ? style ?? 'Chillout' : null;
    case 'Focus':
      return !tooLoudForCalm && (focus || style === 'Lo-fi' || style === 'Ambient') &&
        (energy === undefined || energy <= 0.53) && (bpm === undefined || bpm <= 115) ? style ?? 'Instrumental' : null;
    case 'Sad':
      return !tooLoudForCalm && sad && (energy === undefined || energy <= 0.59) ? style ?? 'Ballad' : null;
    case 'Romance':
      return !tooLoudForCalm && !sad && romance && (energy === undefined || energy <= 0.62) ? style ?? 'Ballad' : null;
    case 'Party':
      return dance && (energy === undefined || energy >= 0.44) && (bpm === undefined || bpm >= 107) ? style ?? 'Dance' : null;
    case 'Workout':
      return (workout || dance || (style === 'Hip-hop' && loud)) && (energy === undefined || energy >= 0.55) &&
        (bpm === undefined || bpm >= 113) ? style ?? 'Dance' : null;
    case 'Energize':
      return (dance || workout || (style === 'Hip-hop' && energy !== undefined && energy >= 0.57)) &&
        (energy === undefined || energy >= 0.5) && (bpm === undefined || bpm >= 108) ? style ?? 'Dance' : null;
    case 'Feel Good':
      return !loud && !sad && (style === 'Funk & Soul' || /\b(?:feel good|happy pop|upbeat|vui tuoi)\b/.test(text)) &&
        (energy === undefined || (energy >= 0.36 && energy <= 0.78)) ? style ?? 'Pop' : null;
    case 'Commute':
      return !loud && (style === 'City Pop' || style === 'Indie' || style === 'Pop' || style === 'Funk & Soul' || /\b(?:road trip|morning drive)\b/.test(text)) &&
        (energy === undefined || (energy >= 0.29 && energy <= 0.73)) ? style ?? 'Pop' : null;
  }
}

function canFollow(a: Track | undefined, b: Track): boolean {
  return !a || !measured(b) || (getHarmonicCompatibility(a.camelotKey, b.camelotKey).score >= 94 &&
    Math.min(Math.abs(a.bpm - b.bpm), Math.abs(a.bpm * 2 - b.bpm), Math.abs(a.bpm - b.bpm * 2)) <= 12 &&
    (a.energy === undefined || b.energy === undefined || Math.abs(a.energy - b.energy) <= 0.23));
}

export function buildMoodMix(tracks: Track[], mood: MoodChip, variation = 0): {
  style: string;
  tracks: Track[];
  harmonic: boolean;
} {
  const groups = new Map<string, Track[]>();
  const ids = new Set<string>();
  for (const track of tracks) {
    const style = matchMoodStyle(track, mood);
    const id = track.streamId || track.id;
    if (!style || ids.has(id)) continue;
    ids.add(id);
    const group = groups.get(style) ?? [];
    group.push(track);
    groups.set(style, group);
  }
  const mixes = [...groups].map(([style, originals]) => {
    const start = variation % originals.length;
    const remaining = [...originals.slice(start), ...originals.slice(0, start)];
    const mix: Track[] = [];
    let lastMeasured: Track | undefined;
    while (remaining.length && mix.length < 16) {
      const compatible = remaining.filter((track) => canFollow(lastMeasured, track));
      if (!compatible.length) break;
      const chosen = lastMeasured
        ? compatible.sort((a, b) => {
          const reference = lastMeasured!;
          return (measured(a) ? transitionCost(reference, a) : 1_000) - (measured(b) ? transitionCost(reference, b) : 1_000);
        })[0]!
        : compatible.find(measured) ?? compatible[0]!;
      mix.push(chosen);
      if (measured(chosen)) lastMeasured = chosen;
      remaining.splice(remaining.indexOf(chosen), 1);
    }
    return { style, tracks: mix, harmonic: mix.length > 1 && mix.every(measured) };
  }).sort((a, b) => b.tracks.length - a.tracks.length);
  const usable = mixes.filter((mix) => mix.tracks.length > 1);
  const available = usable.length ? usable : mixes;
  return available[variation % available.length] ?? { style: '', tracks: [], harmonic: false };
}
