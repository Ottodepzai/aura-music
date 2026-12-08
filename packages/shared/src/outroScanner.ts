/**
 * AuraMix Intelligent Per-Track Structural Outro & Fade-Sweet-Spot Scanner
 * ------------------------------------------------------------------------
 * Shared by the Node analyzer and the browser Web Worker analyzer.
 *
 * Goals:
 *  1. NEVER cut prematurely during a mid-song quiet bridge (e.g., 3:30 on a 4:43 ballad).
 *  2. NEVER wait until the song has faded to dead silence / YouTube end-card air ("hết bài rồi
 *     chẳng có gì mới chuyển") — trim quiet tails below -32 dBFS (`audibleEnd`) and place
 *     `smartCueOut` so Deck B blends in right as the final chorus hands off into the musical outro!
 */

export const DBFS_48 = 0.00398; // 10^(-48/20)
export const DBFS_38 = 0.01259; // 10^(-38/20) — crisp musical intro transient threshold
export const DBFS_32 = 0.02512; // 10^(-32/20) — audible musical outro body floor (trims dead fade tails)

export interface StructuralCueResult {
  duration: number;
  realEnd: number;
  cueIn: number;
  cueOut: number;
  /** earliest moment the engine may START a transition for this track */
  guardFloor: number;
  windowStart: number;
  /** time vocal-band presence subsided (null = vocals strong to the end) */
  vocalSubsideAt: number | null;
  /** time overall energy fade passed the musical mix-out sweet spot */
  fadeStartAt: number | null;
  reason: 'vocal_subside' | 'energy_fade' | 'loud_to_end' | 'short_track';
}

/**
 * Earliest moment a transition may START on Deck A.
 * Protects 100% of mid-song quiet bridges (e.g. 74%-77% mark) while allowing songs with long
 * YouTube end-screens or 15s fade-outs to mix while music is still warm and present.
 */
export function transitionGuardFloor(duration: number, audibleEnd?: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const end = audibleEnd && audibleEnd > 0 ? Math.min(duration, audibleEnd) : duration;
  return duration > 90 ? Math.max(duration * 0.79, end - 26) : duration * 0.72;
}

/** Minimum smartCueOut (the point where Deck A finishes fading out). */
export function cueOutGuardFloor(duration: number, audibleEnd?: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const end = audibleEnd && audibleEnd > 0 ? Math.min(duration, audibleEnd) : duration;
  return duration > 90 ? Math.max(duration * 0.82, end - 21) : duration * 0.78;
}

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function rbjBiquad(
  type: 'lowpass' | 'highpass',
  freq: number,
  sampleRate: number,
  q = 0.7071
): Biquad {
  const f = Math.min(freq, sampleRate * 0.49);
  const w0 = (2 * Math.PI * f) / sampleRate;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  if (type === 'lowpass') {
    return {
      b0: (1 - cos) / 2 / a0,
      b1: (1 - cos) / a0,
      b2: (1 - cos) / 2 / a0,
      a1: (-2 * cos) / a0,
      a2: (1 - alpha) / a0,
    };
  }
  return {
    b0: (1 + cos) / 2 / a0,
    b1: -(1 + cos) / a0,
    b2: (1 + cos) / 2 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function vocalBandFilter(
  samples: Float32Array,
  i0: number,
  i1: number,
  sampleRate: number
): Float32Array {
  const out = new Float32Array(Math.max(0, i1 - i0));
  for (let i = i0; i < i1; i++) out[i - i0] = samples[i] ?? 0;
  const stages = [
    rbjBiquad('highpass', 300, sampleRate),
    rbjBiquad('highpass', 300, sampleRate),
    rbjBiquad('lowpass', 3500, sampleRate),
    rbjBiquad('lowpass', 3500, sampleRate),
  ];
  for (const s of stages) {
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let n = 0; n < out.length; n++) {
      const x0 = out[n]!;
      const y0 = s.b0 * x0 + s.b1 * x1 + s.b2 * x2 - s.a1 * y1 - s.a2 * y2;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
      out[n] = y0;
    }
  }
  return out;
}

function frameRms(samples: Float32Array, start: number, end: number): number {
  let sum = 0;
  let cnt = 0;
  const stride = Math.max(1, Math.floor((end - start) / 400));
  for (let i = start; i < end; i += stride) {
    const s = samples[i] ?? 0;
    sum += s * s;
    cnt++;
  }
  return cnt > 0 ? Math.sqrt(sum / cnt) : 0;
}

function movingAverage(arr: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(arr.length);
  for (let i = 0; i < arr.length; i++) {
    let sum = 0;
    let cnt = 0;
    for (let k = Math.max(0, i - radius); k <= Math.min(arr.length - 1, i + radius); k++) {
      sum += arr[k]!;
      cnt++;
    }
    out[i] = cnt > 0 ? sum / cnt : 0;
  }
  return out;
}

function earliestSustainedBelow(
  series: Float32Array,
  threshold: number,
  minRunFrames: number
): number | null {
  let candidate: number | null = null;
  let over = 0;
  for (let i = series.length - 1; i >= 0; i--) {
    const v = series[i]!;
    const remaining = series.length - i;
    if (v < threshold) {
      candidate = i;
    } else if (v < threshold * 1.22 && over + 1 <= remaining * 0.22) {
      over++;
      candidate = i;
    } else {
      break;
    }
  }
  if (candidate === null) return null;
  return series.length - candidate >= minRunFrames ? candidate : null;
}

export function scanStructuralCues(samples: Float32Array, sampleRate: number): StructuralCueResult {
  const duration = samples.length / sampleRate;
  const frame = Math.max(1, Math.floor(sampleRate * 0.1));
  const numFrames = Math.max(1, Math.floor(samples.length / frame));

  // 1. smartCueIn: first crisp musical transient > -38 dBFS within first 14s, minus 80ms pre-roll
  //    (eliminates dead intro air on Track B so incoming mixes never start with silence!)
  let cueIn = 0;
  const cueInLimitFrames = Math.min(numFrames, Math.ceil(14 / 0.1));
  for (let f = 0; f < cueInLimitFrames; f++) {
    if (frameRms(samples, f * frame, Math.min(samples.length, (f + 1) * frame)) > DBFS_38) {
      cueIn = Math.max(0, f * 0.1 - 0.08);
      break;
    }
  }
  cueIn = Number(Math.min(cueIn, 14, duration * 0.18).toFixed(2));

  // 2. Compute song reference peak RMS (across 40%..85% body) so quiet acoustic tracks and
  //    loud mastered club tracks both get an accurate adaptive audible-end threshold!
  let bodyPeakRms = 0;
  const bodyStartF = Math.floor(numFrames * 0.35);
  const bodyEndF = Math.max(bodyStartF + 1, Math.floor(numFrames * 0.85));
  for (let f = bodyStartF; f < bodyEndF; f += 3) {
    const r = frameRms(samples, f * frame, Math.min(samples.length, (f + 1) * frame));
    if (r > bodyPeakRms) bodyPeakRms = r;
  }
  // Adaptive audible floor: max(-36 dBFS, 14% of song's body peak, capped at -28 dBFS)
  // Anything quieter than 14% (-17 dB) of the song's body is fading whisper / YouTube end-card!
  const audibleFloor = Math.max(0.0158, Math.min(0.0398, bodyPeakRms > 0 ? bodyPeakRms * 0.14 : DBFS_32));

  // Trim up to 28s of quiet fade-out whisper / YouTube trailing silence from the end
  let realEnd = duration;
  const minRealEnd = duration > 90 ? Math.max(duration * 0.80, duration - 28) : Math.max(0, duration - 10);
  for (let f = numFrames - 1; f >= 0; f--) {
    const t = (f + 1) * 0.1;
    if (t < minRealEnd) {
      realEnd = minRealEnd;
      break;
    }
    if (frameRms(samples, f * frame, Math.min(samples.length, (f + 1) * frame)) > audibleFloor) {
      realEnd = Math.min(duration, t);
      break;
    }
  }

  const guardFloor = transitionGuardFloor(duration, realEnd);
  const exitFloor = cueOutGuardFloor(duration, realEnd);

  if (duration < 30) {
    const cueOut = Number(Math.max(exitFloor, realEnd - 0.4).toFixed(2));
    return {
      duration: Number(duration.toFixed(2)),
      realEnd: Number(realEnd.toFixed(2)),
      cueIn,
      cueOut,
      guardFloor: Number(guardFloor.toFixed(2)),
      windowStart: Number(guardFloor.toFixed(2)),
      vocalSubsideAt: null,
      fadeStartAt: null,
      reason: 'short_track',
    };
  }

  // 3. Outro phrase window: [max(guardFloor, realEnd - 22s), realEnd]
  const windowStart = Math.max(guardFloor, realEnd - 22);
  const warmup = 1.0;
  const i0 = Math.max(0, Math.floor((windowStart - warmup) * sampleRate));
  const i1 = Math.min(samples.length, Math.ceil(realEnd * sampleRate));
  const band = vocalBandFilter(samples, i0, i1, sampleRate);
  const skip = Math.floor(windowStart * sampleRate - i0);

  const wFrames = Math.max(1, Math.floor((band.length - skip) / frame));
  const vocal = new Float32Array(wFrames);
  const overall = new Float32Array(wFrames);
  for (let f = 0; f < wFrames; f++) {
    const b0 = skip + f * frame;
    const b1 = Math.min(band.length, b0 + frame);
    let vs = 0;
    for (let i = b0; i < b1; i++) vs += band[i]! * band[i]!;
    vocal[f] = Math.sqrt(vs / Math.max(1, b1 - b0));
    const s0 = i0 + b0;
    overall[f] = frameRms(samples, s0, Math.min(samples.length, s0 + frame));
  }

  const vocalS = movingAverage(vocal, 5);
  const overallS = movingAverage(overall, 5);

  const peakSpan = Math.max(1, Math.floor(wFrames * 0.65));
  let vocalPeak = 0;
  let overallPeak = Math.max(bodyPeakRms * 0.85, 0);
  for (let f = 0; f < peakSpan; f++) {
    vocalPeak = Math.max(vocalPeak, vocalS[f]!);
    overallPeak = Math.max(overallPeak, overallS[f]!);
  }

  const minRun = 13; // sustained >= 1.3s
  // Vocal handoff: vocal band drops below 44% of final chorus peak
  const vIdx = vocalPeak > DBFS_48 ? earliestSustainedBelow(vocalS, vocalPeak * 0.44, minRun) : null;
  // Musical fade sweet spot: overall energy drops below 50% (-6 dB) of chorus peak (still warm & audible!)
  const fIdx = overallPeak > DBFS_48 ? earliestSustainedBelow(overallS, overallPeak * 0.50, minRun) : null;

  const vocalSubsideAt = vIdx !== null && vIdx > 0 ? windowStart + vIdx * 0.1 : null;
  const fadeStartAt = fIdx !== null && fIdx > 0 ? windowStart + fIdx * 0.1 : null;

  let reason: StructuralCueResult['reason'] = 'loud_to_end';
  // If track stays loud right up to realEnd, finish mix 0.8s before realEnd (so a 5-7s overlap blends across the final bars!)
  let exitPoint = realEnd - 0.8;
  const candidates: Array<{ t: number; r: StructuralCueResult['reason'] }> = [];
  if (vocalSubsideAt !== null) candidates.push({ t: vocalSubsideAt, r: 'vocal_subside' });
  if (fadeStartAt !== null) candidates.push({ t: fadeStartAt, r: 'energy_fade' });
  if (candidates.length > 0) {
    candidates.sort((a, b) => a.t - b.t);
    const first = candidates[0]!;
    // Align exitPoint ~3.8s into the instrumental outro / fade so `trigger = cueOut - overlap`
    // fires RIGHT as the final chorus hands off — while Track A still has rich musical energy!
    exitPoint = Math.min(realEnd - 0.3, first.t + 3.8);
    reason = first.r;
  }

  const cueOut = Number(Math.min(realEnd, Math.max(exitFloor, exitPoint)).toFixed(2));

  return {
    duration: Number(duration.toFixed(2)),
    realEnd: Number(realEnd.toFixed(2)),
    cueIn,
    cueOut,
    guardFloor: Number(guardFloor.toFixed(2)),
    windowStart: Number(windowStart.toFixed(2)),
    vocalSubsideAt: vocalSubsideAt !== null ? Number(vocalSubsideAt.toFixed(2)) : null,
    fadeStartAt: fadeStartAt !== null ? Number(fadeStartAt.toFixed(2)) : null,
    reason,
  };
}
