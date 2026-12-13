import type {
  AlchemyRecipe,
  CamelotKey,
  DjSetArcId,
  Track,
  TransitionConfig,
  TransitionPreset,
} from './types.js';

export interface CamelotMeta {
  key: CamelotKey;
  musicalName: string;
  bg: string;
  text: string;
  border: string;
}

export const CAMELOT_WHEEL: Record<CamelotKey, CamelotMeta> = {
  '1A': { key: '1A', musicalName: 'A♭ Minor', bg: 'rgba(86, 240, 212, 0.15)', text: '#56F0D4', border: 'rgba(86, 240, 212, 0.38)' },
  '1B': { key: '1B', musicalName: 'B Major', bg: 'rgba(42, 232, 198, 0.19)', text: '#2AE8C6', border: 'rgba(42, 232, 198, 0.44)' },
  '2A': { key: '2A', musicalName: 'E♭ Minor', bg: 'rgba(126, 242, 157, 0.15)', text: '#7EF29D', border: 'rgba(126, 242, 157, 0.38)' },
  '2B': { key: '2B', musicalName: 'F♯ Major', bg: 'rgba(89, 230, 127, 0.19)', text: '#59E67F', border: 'rgba(89, 230, 127, 0.44)' },
  '3A': { key: '3A', musicalName: 'B♭ Minor', bg: 'rgba(176, 242, 114, 0.15)', text: '#B0F272', border: 'rgba(176, 242, 114, 0.38)' },
  '3B': { key: '3B', musicalName: 'D♭ Major', bg: 'rgba(153, 232, 79, 0.19)', text: '#99E84F', border: 'rgba(153, 232, 79, 0.44)' },
  '4A': { key: '4A', musicalName: 'F Minor', bg: 'rgba(235, 224, 107, 0.15)', text: '#EBE06B', border: 'rgba(235, 224, 107, 0.38)' },
  '4B': { key: '4B', musicalName: 'A♭ Major', bg: 'rgba(245, 213, 71, 0.19)', text: '#F5D547', border: 'rgba(245, 213, 71, 0.44)' },
  '5A': { key: '5A', musicalName: 'C Minor', bg: 'rgba(255, 179, 102, 0.15)', text: '#FFB366', border: 'rgba(255, 179, 102, 0.38)' },
  '5B': { key: '5B', musicalName: 'E♭ Major', bg: 'rgba(255, 158, 68, 0.19)', text: '#FF9E44', border: 'rgba(255, 158, 68, 0.44)' },
  '6A': { key: '6A', musicalName: 'G Minor', bg: 'rgba(255, 133, 122, 0.15)', text: '#FF857A', border: 'rgba(255, 133, 122, 0.38)' },
  '6B': { key: '6B', musicalName: 'B♭ Major', bg: 'rgba(255, 107, 94, 0.19)', text: '#FF6B5E', border: 'rgba(255, 107, 94, 0.44)' },
  '7A': { key: '7A', musicalName: 'D Minor', bg: 'rgba(255, 117, 160, 0.15)', text: '#FF75A0', border: 'rgba(255, 117, 160, 0.38)' },
  '7B': { key: '7B', musicalName: 'F Major', bg: 'rgba(247, 89, 139, 0.19)', text: '#F7598B', border: 'rgba(247, 89, 139, 0.44)' },
  '8A': { key: '8A', musicalName: 'A Minor', bg: 'rgba(238, 130, 238, 0.15)', text: '#EE82EE', border: 'rgba(238, 130, 238, 0.38)' },
  '8B': { key: '8B', musicalName: 'C Major', bg: 'rgba(226, 99, 237, 0.19)', text: '#E263ED', border: 'rgba(226, 99, 237, 0.44)' },
  '9A': { key: '9A', musicalName: 'E Minor', bg: 'rgba(187, 134, 252, 0.15)', text: '#BB86FC', border: 'rgba(187, 134, 252, 0.38)' },
  '9B': { key: '9B', musicalName: 'G Major', bg: 'rgba(167, 107, 250, 0.19)', text: '#A76BFA', border: 'rgba(167, 107, 250, 0.44)' },
  '10A': { key: '10A', musicalName: 'B Minor', bg: 'rgba(130, 160, 255, 0.15)', text: '#82A0FF', border: 'rgba(130, 160, 255, 0.38)' },
  '10B': { key: '10B', musicalName: 'D Major', bg: 'rgba(99, 138, 255, 0.19)', text: '#638AFF', border: 'rgba(99, 138, 255, 0.44)' },
  '11A': { key: '11A', musicalName: 'F♯ Minor', bg: 'rgba(96, 205, 255, 0.15)', text: '#60CDFF', border: 'rgba(96, 205, 255, 0.38)' },
  '11B': { key: '11B', musicalName: 'A Major', bg: 'rgba(56, 189, 248, 0.19)', text: '#38BDF8', border: 'rgba(56, 189, 248, 0.44)' },
  '12A': { key: '12A', musicalName: 'D♭ Minor', bg: 'rgba(80, 227, 232, 0.15)', text: '#50E3E8', border: 'rgba(80, 227, 232, 0.38)' },
  '12B': { key: '12B', musicalName: 'E Major', bg: 'rgba(34, 211, 238, 0.19)', text: '#22D3EE', border: 'rgba(34, 211, 238, 0.44)' },
};

export const ALL_CAMELOT_KEYS = Object.keys(CAMELOT_WHEEL) as CamelotKey[];

export const ALCHEMY_RECIPE_META: Record<
  AlchemyRecipe,
  { title: string; badge: string; shortDesc: string }
> = {
  velvet_ethereal_wash: {
    title: 'Velvet Ethereal Wash',
    badge: 'Velvet Wash',
    shortDesc: '4.5kHz warm veil + <=20% 3.2kHz-damped velvet reverb (Zero vocal clash)',
  },
  liquid_harmonic_morph: {
    title: 'Liquid Harmonic Morph',
    badge: 'Liquid Morph',
    shortDesc: '256-pt equal-power S-curve + <=110Hz -10dB silky sub handoff',
  },
  cosmic_dub_tail: {
    title: 'Cosmic Stereo Dub-Tail',
    badge: 'Cosmic Dub',
    shortDesc: '3/8 dotted ping-pong stereo delay across tempo/genre jump',
  },
  air_bridge_lift: {
    title: 'Air-Bridge Lift',
    badge: 'Air-Bridge',
    shortDesc: '320Hz Q=0.707 warm high-pass lift while incoming bass slides underneath',
  },
  vinyl_brake_drop: {
    title: 'Vinyl Brake & Drop',
    badge: 'Vinyl Brake',
    shortDesc: 'Analog tape filter power-down snapping cleanly into Beat-1 drop',
  },
  dreamscape_ambient_bridge: {
    title: 'Dreamscape Ambient Bridge',
    badge: 'Dreamscape',
    shortDesc: '-24dB warm harmonic bloom across 5s late-night golden bridge',
  },
};

export const DJ_SET_ARCS: Array<{
  id: DjSetArcId;
  name: string;
  subtitle: string;
}> = [
  {
    id: 'harmonic_silk_flow',
    name: 'Harmonic Silk Flow',
    subtitle: 'Maximum Camelot Wheel smoothness + minimal BPM jumps',
  },
  {
    id: 'midnight_emotional_arc',
    name: 'Midnight Emotional Arc',
    subtitle: 'Warm opening -> emotional centerpiece climax -> velvet cool-down',
  },
  {
    id: 'peak_hour_escalation',
    name: 'Peak-Hour Escalation',
    subtitle: 'Progressive BPM & energy climb from warm-up to club peak',
  },
  {
    id: 'sunset_lofi_drift',
    name: 'Sunset Lo-Fi Drift',
    subtitle: 'Dreamy late-night flow with Velvet Wash & Dreamscape bridges',
  },
];

export function parseCamelot(key: CamelotKey): { num: number; mode: 'A' | 'B' } {
  const mode = key.endsWith('B') ? 'B' : 'A';
  const num = Number.parseInt(key.slice(0, -1), 10) || 8;
  return { num: Math.min(12, Math.max(1, num)), mode };
}

export function camelotWheelDistance(a: CamelotKey, b: CamelotKey): number {
  const pa = parseCamelot(a);
  const pb = parseCamelot(b);
  const diff = Math.abs(pa.num - pb.num);
  const ringSteps = Math.min(diff, 12 - diff);

  if (ringSteps === 0 && pa.mode === pb.mode) return 0; // Exact same key
  if (ringSteps === 0 && pa.mode !== pb.mode) return 0.5; // Relative Major/Minor (e.g. 8A <-> 8B)
  if (ringSteps === 1 && pa.mode === pb.mode) return 0.75; // Adjacent fifth (+1 / -1 step)
  if (ringSteps === 2 && pa.mode === pb.mode) return 1.8; // Energy boost (+2 step)
  if (ringSteps === 1 && pa.mode !== pb.mode) return 1.6; // Diagonal harmonic mix
  return ringSteps + (pa.mode === pb.mode ? 0 : 1.2);
}

export function getHarmonicCompatibility(a: CamelotKey, b: CamelotKey): {
  score: number;
  label: 'Perfect Lock' | 'Harmonic' | 'Energy Boost' | 'Clash Risk';
} {
  const d = camelotWheelDistance(a, b);
  if (d === 0) return { score: 100, label: 'Perfect Lock' };
  if (d <= 0.8) return { score: 94, label: 'Harmonic' };
  if (d <= 2.0) return { score: 76, label: 'Energy Boost' };
  return { score: Math.max(25, Math.round(100 - d * 14)), label: 'Clash Risk' };
}

export function transitionCost(a: Track, b: Track): number {
  const bpmA = a.bpm || 120;
  const bpmB = b.bpm || 120;
  const directDelta = Math.abs(bpmA - bpmB);
  const halfDoubleDelta = Math.min(Math.abs(bpmA * 2 - bpmB), Math.abs(bpmA - bpmB * 2));
  const bpmDelta = Math.min(directDelta, halfDoubleDelta + 4);
  const keyDist = camelotWheelDistance(a.camelotKey, b.camelotKey);
  return keyDist * 14 + bpmDelta * 1.45;
}

export function buildAlchemyRecipeConfig(
  playlistId: string,
  fromTrack: Track,
  toTrack: Track,
  recipe: AlchemyRecipe,
  presetLabel: TransitionPreset = 'Auto'
): TransitionConfig {
  const pairKey = `${playlistId}:${fromTrack.id}->${toTrack.id}`;
  const bpmA = fromTrack.bpm || 120;
  const bpmB = toTrack.bpm || 120;
  const cueInOffset = Number(Math.max(0, Math.min(12, toTrack.cueIn ?? 0)).toFixed(2));

  switch (recipe) {
    case 'liquid_harmonic_morph': {
      const avgBpm = (bpmA + bpmB) / 2;
      const barSec = (60 / Math.max(82, Math.min(165, avgBpm))) * 4;
      const overlapSeconds = Number(Math.min(8.4, Math.max(5.8, barSec * 2.5)).toFixed(1));
      return {
        pairKey,
        fromTrackId: fromTrack.id,
        toTrackId: toTrack.id,
        preset: presetLabel,
        recipe,
        overlapSeconds,
        offsetSeconds: cueInOffset,
        snapToBeat: true,
        volumeCurve: 'smooth',
        eqMode: 'center_bass_swap', // <=110 Hz gentle -10 dB handoff in engine
        filterMode: 'none',
        fxMode: 'none',
        loopMode: 'none',
        beatmatch: false, // Locked 1.0x by default to prevent <audio> timestretch crackle
      };
    }

    case 'cosmic_dub_tail': {
      const sixBeats = (60 / Math.max(74, Math.min(168, bpmA))) * 6;
      const overlapSeconds = Number(Math.min(4.6, Math.max(3.6, sixBeats)).toFixed(1));
      return {
        pairKey,
        fromTrackId: fromTrack.id,
        toTrackId: toTrack.id,
        preset: presetLabel,
        recipe,
        overlapSeconds,
        offsetSeconds: cueInOffset,
        snapToBeat: false,
        volumeCurve: 'fast_cut',
        eqMode: 'none', // NEVER sub-swap on Clash Risk / large BPM jumps!
        filterMode: 'low_pass_out',
        fxMode: 'ping_pong_dub',
        loopMode: 'none',
        beatmatch: false,
      };
    }

    case 'air_bridge_lift': {
      const barSec = (60 / Math.max(85, Math.min(165, bpmA))) * 4;
      const overlapSeconds = Number(Math.min(6.6, Math.max(5.0, barSec * 2.4)).toFixed(1));
      return {
        pairKey,
        fromTrackId: fromTrack.id,
        toTrackId: toTrack.id,
        preset: presetLabel,
        recipe,
        overlapSeconds,
        offsetSeconds: cueInOffset,
        snapToBeat: true,
        volumeCurve: 'smooth',
        eqMode: 'smooth_bass_fade',
        filterMode: 'band_sweep', // Outgoing 20Hz -> 300Hz warm lift
        fxMode: 'reverb_wash',
        loopMode: 'none',
        beatmatch: false,
      };
    }

    case 'vinyl_brake_drop': {
      return {
        pairKey,
        fromTrackId: fromTrack.id,
        toTrackId: toTrack.id,
        preset: presetLabel,
        recipe,
        overlapSeconds: 2.4,
        offsetSeconds: cueInOffset,
        snapToBeat: true,
        volumeCurve: 'fast_cut',
        eqMode: 'none',
        filterMode: 'none',
        fxMode: 'vinyl_brake',
        loopMode: 'none',
        beatmatch: false,
      };
    }

    case 'dreamscape_ambient_bridge': {
      const barSec = (60 / Math.max(66, Math.min(132, bpmA))) * 4;
      const overlapSeconds = Number(Math.min(6.4, Math.max(5.0, barSec * 1.8)).toFixed(1));
      return {
        pairKey,
        fromTrackId: fromTrack.id,
        toTrackId: toTrack.id,
        preset: presetLabel,
        recipe,
        overlapSeconds,
        offsetSeconds: cueInOffset,
        snapToBeat: false,
        volumeCurve: 'smooth',
        eqMode: 'none',
        filterMode: 'low_pass_out',
        fxMode: 'dreamscape_pad',
        loopMode: 'none',
        beatmatch: false,
      };
    }

    case 'velvet_ethereal_wash':
    default: {
      // Slow ballads/lofi (~72 BPM) get a lush ~5.5s wash; brisk pop (~122 BPM) gets a tight 4.4s wash
      const barSec = (60 / Math.max(66, Math.min(150, bpmA))) * 4;
      const overlapSeconds = Number(Math.min(5.8, Math.max(4.4, barSec * 1.65)).toFixed(1));
      return {
        pairKey,
        fromTrackId: fromTrack.id,
        toTrackId: toTrack.id,
        preset: presetLabel,
        recipe: 'velvet_ethereal_wash',
        overlapSeconds,
        offsetSeconds: cueInOffset,
        snapToBeat: false,
        volumeCurve: 'smooth',
        eqMode: 'none', // Zero vocal/midrange scooping and zero bass swap!
        filterMode: 'low_pass_out', // 18kHz -> 4.5kHz Q=0.707 warm veil
        fxMode: 'shimmer_wash', // Schroeder-diffused warm stereo velvet wash
        loopMode: 'none',
        beatmatch: false,
      };
    }
  }
}

export function createPresetTransition(
  playlistId: string,
  fromTrack: Track,
  toTrack: Track,
  preset: TransitionPreset = 'Auto'
): TransitionConfig {
  // Explicit Alchemy Preset selections
  if (preset === 'Velvet Wash' || preset === 'Fade') {
    return buildAlchemyRecipeConfig(playlistId, fromTrack, toTrack, 'velvet_ethereal_wash', preset);
  }
  if (preset === 'Liquid Morph' || preset === 'Blend') {
    return buildAlchemyRecipeConfig(playlistId, fromTrack, toTrack, 'liquid_harmonic_morph', preset);
  }
  if (preset === 'Cosmic Dub') {
    return buildAlchemyRecipeConfig(playlistId, fromTrack, toTrack, 'cosmic_dub_tail', preset);
  }
  if (preset === 'Air-Bridge' || preset === 'Rise') {
    return buildAlchemyRecipeConfig(playlistId, fromTrack, toTrack, 'air_bridge_lift', preset);
  }
  if (preset === 'Vinyl Brake') {
    return buildAlchemyRecipeConfig(playlistId, fromTrack, toTrack, 'vinyl_brake_drop', preset);
  }
  if (preset === 'Dreamscape') {
    return buildAlchemyRecipeConfig(playlistId, fromTrack, toTrack, 'dreamscape_ambient_bridge', preset);
  }

  // Intelligent 'Auto' AuraMix Alchemy Selector
  const harm = getHarmonicCompatibility(fromTrack.camelotKey, toTrack.camelotKey);
  const bpmA = fromTrack.bpm || 120;
  const bpmB = toTrack.bpm || 120;
  const bpmRelDelta = Math.abs(bpmA - bpmB) / Math.max(60, bpmA);
  const combinedText = `${fromTrack.title} ${toTrack.title} ${fromTrack.artist} ${toTrack.artist}`.toLowerCase();

  const isLofiOrAmbient = /lofi|lo-fi|ambient|rain|chill|sleep|study|dream/.test(combinedText);
  const isBalladOrVocal =
    isLofiOrAmbient ||
    /ballad|acoustic|piano|ost|slow|guitar|unplugged|buồn|mưa|tình|yêu|nhớ|em/.test(combinedText) ||
    Math.min(bpmA, bpmB) < 98 ||
    (fromTrack.energy !== undefined && fromTrack.energy < 0.42) ||
    (toTrack.energy !== undefined && toTrack.energy < 0.42);

  // HARD INVARIANT: Clash Risk pairs NEVER receive Sub Swap or long harmonic overlaps!
  if (harm.label === 'Clash Risk') {
    const clashRecipe: AlchemyRecipe =
      bpmRelDelta > 0.12 && !isBalladOrVocal ? 'cosmic_dub_tail' : 'velvet_ethereal_wash';
    return buildAlchemyRecipeConfig(
      playlistId,
      fromTrack,
      toTrack,
      clashRecipe,
      preset === 'Custom' ? 'Custom' : 'Auto'
    );
  }

  // Large BPM Jump (> 12%): Cosmic Stereo Dub-Tail (or Velvet Wash for gentle ballads)
  if (bpmRelDelta > 0.12) {
    const jumpRecipe: AlchemyRecipe = isBalladOrVocal ? 'velvet_ethereal_wash' : 'cosmic_dub_tail';
    return buildAlchemyRecipeConfig(
      playlistId,
      fromTrack,
      toTrack,
      jumpRecipe,
      preset === 'Custom' ? 'Custom' : 'Auto'
    );
  }

  // Ultra-chill Lo-Fi / Ambient harmonic bridge
  if (isLofiOrAmbient && harm.score >= 90) {
    return buildAlchemyRecipeConfig(
      playlistId,
      fromTrack,
      toTrack,
      'dreamscape_ambient_bridge',
      preset === 'Custom' ? 'Custom' : 'Auto'
    );
  }

  // Ballads / V-Pop / Vocal-focused songs: Velvet Ethereal Wash (goosebump smoothness, zero vocal overlap!)
  if (isBalladOrVocal) {
    return buildAlchemyRecipeConfig(
      playlistId,
      fromTrack,
      toTrack,
      'velvet_ethereal_wash',
      preset === 'Custom' ? 'Custom' : 'Auto'
    );
  }

  // Perfect Lock / Harmonic + Close BPM (<= 6%) -> Liquid Harmonic Morph!
  if ((harm.label === 'Perfect Lock' || harm.label === 'Harmonic') && bpmRelDelta <= 0.06) {
    return buildAlchemyRecipeConfig(
      playlistId,
      fromTrack,
      toTrack,
      'liquid_harmonic_morph',
      preset === 'Custom' ? 'Custom' : 'Auto'
    );
  }

  // Mid-tempo upbeat / Energy Boost (6% - 12% BPM delta, non-clash) -> Air-Bridge Lift!
  return buildAlchemyRecipeConfig(
    playlistId,
    fromTrack,
    toTrack,
    'air_bridge_lift',
    preset === 'Custom' ? 'Custom' : 'Auto'
  );
}

/**
 * Nearest-neighbor + 2-opt Camelot/BPM path solver.
 * When `anchorTrack` is provided (e.g. sorting the live queue behind the currently playing track),
 * the path optimizes harmonic & BPM continuity starting directly from `anchorTrack`.
 */
export function smartDjSortTracks(tracks: Track[], anchorTrack?: Track | null): Track[] {
  if (tracks.length === 0) return [];
  if (tracks.length === 1) return [...tracks];
  if (!anchorTrack && tracks.length <= 2) return [...tracks];

  const pool = [...tracks].sort((a, b) => a.bpm - b.bpm);
  let startTrack: Track;
  let remaining: Set<Track>;

  if (anchorTrack) {
    let bestFirst = pool[0]!;
    let bestFirstCost = Number.POSITIVE_INFINITY;
    for (const candidate of pool) {
      const c = transitionCost(anchorTrack, candidate);
      if (c < bestFirstCost) {
        bestFirstCost = c;
        bestFirst = candidate;
      }
    }
    startTrack = bestFirst;
    remaining = new Set(pool.filter((t) => t !== bestFirst));
  } else {
    startTrack = pool[0]!;
    remaining = new Set(pool.slice(1));
  }

  const route: Track[] = [startTrack];

  while (remaining.size > 0) {
    const current = route[route.length - 1]!;
    let bestNext: Track | null = null;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const candidate of remaining) {
      const c = transitionCost(current, candidate);
      if (c < bestCost) {
        bestCost = c;
        bestNext = candidate;
      }
    }
    if (bestNext) {
      route.push(bestNext);
      remaining.delete(bestNext);
    } else {
      break;
    }
  }

  const pathCost = (arr: Track[]): number => {
    let sum = anchorTrack && arr[0] ? transitionCost(anchorTrack, arr[0]) : 0;
    for (let i = 0; i < arr.length - 1; i++) {
      sum += transitionCost(arr[i]!, arr[i + 1]!);
    }
    return sum;
  };

  let improved = true;
  let guard = 0;
  const startSwapIdx = anchorTrack ? 0 : 1;
  while (improved && guard < 40) {
    improved = false;
    guard++;
    for (let i = startSwapIdx; i < route.length - 1; i++) {
      for (let k = i + 1; k < route.length; k++) {
        if (!anchorTrack && k >= route.length - 1) continue;
        const candidate = [
          ...route.slice(0, i),
          ...route.slice(i, k + 1).reverse(),
          ...route.slice(k + 1),
        ];
        if (pathCost(candidate) + 0.01 < pathCost(route)) {
          route.splice(0, route.length, ...candidate);
          improved = true;
        }
      }
    }
  }

  return route;
}

/**
 * Crafts a complete DJ Set Journey (reordering tracks + assigning bespoke AuraMix Alchemy
 * transition recipes) according to one of the 4 signature DJ Set Arcs.
 */
export function craftSignatureMixSet(
  playlistId: string,
  tracks: Track[],
  arc: DjSetArcId
): { tracks: Track[]; transitions: Record<string, TransitionConfig> } {
  if (tracks.length <= 1) {
    return { tracks: [...tracks], transitions: {} };
  }

  let ordered: Track[] = [];

  if (arc === 'harmonic_silk_flow') {
    ordered = smartDjSortTracks(tracks);
  } else if (arc === 'peak_hour_escalation') {
    // Progressive BPM & energy climb with local Camelot smoothing within ±4 BPM bands
    const byEnergy = [...tracks].sort(
      (a, b) => (a.bpm + (a.energy ?? 0.5) * 18) - (b.bpm + (b.energy ?? 0.5) * 18)
    );
    const remaining = [...byEnergy];
    ordered.push(remaining.shift()!);
    while (remaining.length > 0) {
      const prev = ordered[ordered.length - 1]!;
      // Look ahead across the next 5 tempo-sorted tracks for best Camelot lock
      const windowLen = Math.min(5, remaining.length);
      let bestIdx = 0;
      let bestScore = Infinity;
      for (let i = 0; i < windowLen; i++) {
        const cand = remaining[i]!;
        const s = camelotWheelDistance(prev.camelotKey, cand.camelotKey) * 10 + i * 2.5;
        if (s < bestScore) {
          bestScore = s;
          bestIdx = i;
        }
      }
      ordered.push(remaining.splice(bestIdx, 1)[0]!);
    }
  } else if (arc === 'midnight_emotional_arc') {
    // Bell-curve arc: gentle opening -> emotional high-energy centerpiece -> velvet afterhours landing
    const sortedByIntensity = [...tracks].sort(
      (a, b) => (a.bpm + (a.energy ?? 0.5) * 20) - (b.bpm + (b.energy ?? 0.5) * 20)
    );
    const leftSlope: Track[] = [];
    const rightSlope: Track[] = [];
    sortedByIntensity.forEach((tr, idx) => {
      if (idx % 2 === 0) leftSlope.push(tr);
      else rightSlope.unshift(tr);
    });
    ordered = [...leftSlope, ...rightSlope];
  } else {
    // sunset_lofi_drift: mellow-first harmonic drift
    const mellowFirst = [...tracks].sort((a, b) => a.bpm - b.bpm);
    ordered = smartDjSortTracks(mellowFirst);
  }

  const transitions: Record<string, TransitionConfig> = {};
  for (let i = 0; i < ordered.length - 1; i++) {
    const a = ordered[i]!;
    const b = ordered[i + 1]!;
    const key = `${a.id}->${b.id}`;
    const harm = getHarmonicCompatibility(a.camelotKey, b.camelotKey);

    if (arc === 'sunset_lofi_drift') {
      const recipe: AlchemyRecipe =
        harm.label === 'Clash Risk' ? 'velvet_ethereal_wash' : 'dreamscape_ambient_bridge';
      transitions[key] = buildAlchemyRecipeConfig(
        playlistId,
        a,
        b,
        recipe,
        recipe === 'dreamscape_ambient_bridge' ? 'Dreamscape' : 'Velvet Wash'
      );
    } else if (arc === 'peak_hour_escalation' && i === ordered.length - 2 && ordered.length >= 4) {
      // Signature turntable brake drop right into the peak finale track!
      transitions[key] = buildAlchemyRecipeConfig(playlistId, a, b, 'vinyl_brake_drop', 'Vinyl Brake');
    } else {
      transitions[key] = createPresetTransition(playlistId, a, b, 'Auto');
    }
  }

  return { tracks: ordered, transitions };
}
