import { scanStructuralCues, type CamelotKey, type TrackAnalysis } from '@auramix/shared';

const PITCH_TO_CAMELOT_MAJOR: CamelotKey[] = [
  '8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B',
];
const PITCH_TO_CAMELOT_MINOR: CamelotKey[] = [
  '5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A',
];

const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export function computePcmTrackAnalysis(
  data: Float32Array,
  sr: number,
  id: string
): TrackAnalysis {
  const duration = data.length / sr;
  const structural = scanStructuralCues(data, sr);
  const cueIn = structural.cueIn;
  const cueOut = structural.cueOut;
  const realEnd = structural.realEnd;

  // Onset-Strength Autocorrelation BPM (65-160 BPM)
  const hop = Math.max(1, Math.floor(sr / 100));
  const maxSeconds = Math.min(60, duration);
  const envLen = Math.floor((maxSeconds * sr) / hop);
  const env = new Float32Array(envLen);

  for (let i = 0; i < envLen; i++) {
    let sum = 0;
    const base = i * hop;
    const stride = Math.max(1, Math.floor(hop / 24));
    let cnt = 0;
    for (let j = 0; j < hop; j += stride) {
      const s = data[base + j] ?? 0;
      sum += s * s;
      cnt++;
    }
    env[i] = cnt > 0 ? Math.sqrt(sum / cnt) : 0;
  }

  const onset = new Float32Array(envLen);
  let onsetSum = 0;
  for (let i = 1; i < envLen; i++) {
    const diff = Math.max(0, (env[i] ?? 0) - (env[i - 1] ?? 0));
    onset[i] = diff;
    onsetSum += diff;
  }
  const energy = Number(Math.min(1, Math.max(0.12, (onsetSum / Math.max(1, envLen)) * 28)).toFixed(3));

  let bestBpm = 110;
  let bpmConfidence = 0.5;

  if (envLen > 400) {
    const corrByBpm = new Map<number, number>();
    let totalCorr = 0;
    let countCorr = 0;

    for (let bpm = 65; bpm <= 160; bpm++) {
      const lag = Math.round((60 / bpm) * 100);
      let corr = 0;
      for (let i = 0; i < envLen - lag; i++) {
        corr += (onset[i] ?? 0) * (onset[i + lag] ?? 0);
      }
      const prior = 1 - 0.14 * Math.pow((bpm - 108) / 55, 2);
      const weighted = corr * prior;
      corrByBpm.set(bpm, weighted);
      totalCorr += weighted;
      countCorr++;
    }

    let bestVal = -1;
    for (const [bpm, val] of corrByBpm.entries()) {
      const half = corrByBpm.get(Math.round(bpm / 2)) ?? 0;
      const dbl = corrByBpm.get(bpm * 2) ?? 0;
      const combined = val + Math.max(half, dbl) * 0.25;
      if (combined > bestVal) {
        bestVal = combined;
        bestBpm = bpm;
      }
    }

    const meanCorr = totalCorr / Math.max(1, countCorr);
    bpmConfidence = Number(
      Math.max(0.25, Math.min(0.96, meanCorr > 0 ? (bestVal / meanCorr - 1) / 1.4 : 0.5)).toFixed(2)
    );
  }

  // Goertzel 12-Pitch-Class Chroma Krumhansl-Schmuckler Key
  const chroma = new Float64Array(12);
  const windowSize = Math.min(2048, Math.max(512, Math.floor(data.length / 6)));
  const numWindows = 6;
  for (let w = 0; w < numWindows; w++) {
    const start = Math.floor(((w + 1) / (numWindows + 2)) * Math.max(0, data.length - windowSize));
    for (let pc = 0; pc < 12; pc++) {
      for (const oct of [3, 4]) {
        const midi = 12 * (oct + 1) + pc;
        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        if (freq >= sr * 0.45) continue;
        const k = Math.round((windowSize * freq) / sr);
        const omega = (2 * Math.PI * k) / windowSize;
        const coeff = 2 * Math.cos(omega);
        let q1 = 0;
        let q2 = 0;
        for (let i = 0; i < windowSize; i++) {
          const q0 = coeff * q1 - q2 + (data[start + i] ?? 0);
          q2 = q1;
          q1 = q0;
        }
        const magSq = q1 * q1 + q2 * q2 - q1 * q2 * coeff;
        chroma[pc]! += Math.sqrt(Math.max(0, magSq));
      }
    }
  }

  let bestKeyScore = -Infinity;
  let camelotKey: CamelotKey = '8A';
  for (let root = 0; root < 12; root++) {
    let majScore = 0;
    let minScore = 0;
    for (let i = 0; i < 12; i++) {
      const val = chroma[(root + i) % 12]!;
      majScore += val * KS_MAJOR[i]!;
      minScore += val * KS_MINOR[i]!;
    }
    if (majScore > bestKeyScore) {
      bestKeyScore = majScore;
      camelotKey = PITCH_TO_CAMELOT_MAJOR[root]!;
    }
    if (minScore > bestKeyScore) {
      bestKeyScore = minScore;
      camelotKey = PITCH_TO_CAMELOT_MINOR[root]!;
    }
  }

  const slicePeaks = (startSec: number, endSec: number, bins: number): number[] => {
    const i0 = Math.max(0, Math.floor(startSec * sr));
    const i1 = Math.max(i0 + 1, Math.min(data.length, Math.floor(endSec * sr)));
    const perBin = Math.max(1, Math.floor((i1 - i0) / bins));
    const raw: number[] = [];
    let maxP = 0.001;
    for (let b = 0; b < bins; b++) {
      const b0 = i0 + b * perBin;
      const b1 = Math.min(i1, b0 + perBin);
      const step = Math.max(1, Math.floor((b1 - b0) / 48));
      let sum = 0;
      let cnt = 0;
      for (let k = b0; k < b1; k += step) {
        const v = data[k] ?? 0;
        sum += v * v;
        cnt++;
      }
      const r = cnt > 0 ? Math.sqrt(sum / cnt) : 0.05;
      if (r > maxP) maxP = r;
      raw.push(r);
    }
    return raw.map((v) => Math.max(0.06, Math.min(1, Number((v / maxP).toFixed(3)))));
  };

  return {
    id,
    bpm: bestBpm,
    camelotKey,
    beatOffset: cueIn,
    duration: Number(duration.toFixed(2)),
    cueIn,
    cueOut,
    realEnd,
    bpmConfidence,
    energy,
    analyzed: true,
    peaks: slicePeaks(0, duration, 240),
    introPeaks: slicePeaks(0, Math.min(24, duration), 160),
    outroPeaks: slicePeaks(Math.max(0, duration - 24), duration, 160),
  };
}

// Web Worker message handler
if (typeof self !== 'undefined' && 'onmessage' in self) {
  self.onmessage = (
    ev: MessageEvent<{ reqId: number; id: string; sampleRate: number; buffer: ArrayBuffer }>
  ) => {
    const { reqId, id, sampleRate, buffer } = ev.data;
    try {
      const pcm = new Float32Array(buffer);
      const analysis = computePcmTrackAnalysis(pcm, sampleRate, id);
      self.postMessage({ reqId, ok: true, analysis });
    } catch (err) {
      self.postMessage({
        reqId,
        ok: false,
        error: err instanceof Error ? err.message : 'Worker analysis failed',
      });
    }
  };
}
