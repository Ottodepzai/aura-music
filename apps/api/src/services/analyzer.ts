import { spawn } from 'node:child_process';
import { cueOutGuardFloor, scanStructuralCues, type CamelotKey, type TrackAnalysis } from '@auramix/shared';
import {
  getCachedAnalysis,
  propagateRealAnalysisToPlaylists,
  saveCachedAnalysis,
} from '../db/sqlite.js';
import { findCachedAudioFile } from './audioDiskCache.js';
import { getDemoSpec, getOrRenderDemoWav } from './demoAudio.js';
import { estimateBpmAndKey, getYouTubeVideoTrack, hashString, resolveDirectAudioUrl } from './youtube.js';

const PITCH_TO_CAMELOT_MAJOR: CamelotKey[] = [
  '8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B',
];
const PITCH_TO_CAMELOT_MINOR: CamelotKey[] = [
  '5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A',
];
const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/**
 * Analyzes mono float32 PCM samples at `sampleRate` to extract:
 * - Backward-from-end structural cues (`smartCueIn` > -44 dBFS - 120ms, `smartCueOut` via vocal-band outro scan)
 * - Onset-flux autocorrelation BPM (65-160 BPM with octave-error correction & confidence)
 * - Goertzel 12-pitch-class Krumhansl-Schmuckler Camelot Key
 * - Waveform peak bins (240 full, 160 intro, 160 outro)
 */
export function analyzeMonoPcmSamples(
  samples: Float32Array,
  sampleRate: number,
  knownBpm?: number,
  knownKey?: CamelotKey
): Omit<TrackAnalysis, 'id'> {
  const duration = samples.length / sampleRate;

  // 1. Backward-From-End Structural Outro Scanner (shared with the browser analyzer)
  //    realEnd @ -48 dBFS, vocal-band 300-3500 Hz subside detection in [realEnd-18s, realEnd],
  //    smartCueIn @ -44 dBFS minus 120ms, guardrail max(dur*0.88, dur-16) for tracks > 90s.
  const structural = scanStructuralCues(samples, sampleRate);
  const cueIn = structural.cueIn;
  const cueOut = structural.cueOut;
  const realEnd = structural.realEnd;

  // 2. Real Onset-Strength Autocorrelation BPM (65 - 160 BPM)
  const hop = Math.max(1, Math.floor(sampleRate / 100)); // 100 Hz envelope
  const maxAnalyzeSamples = Math.min(samples.length, Math.floor(sampleRate * 75));
  const envLen = Math.floor(maxAnalyzeSamples / hop);
  const env = new Float32Array(envLen);
  for (let i = 0; i < envLen; i++) {
    let sum = 0;
    const base = i * hop;
    const stride = Math.max(1, Math.floor(hop / 32));
    let cnt = 0;
    for (let j = 0; j < hop; j += stride) {
      const s = samples[base + j] ?? 0;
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

  let detectedBpm = knownBpm ?? 120;
  let bpmConfidence = knownBpm ? 0.95 : 0.5;

  if (!knownBpm && envLen > 400) {
    const corrByBpm = new Map<number, number>();
    let totalCorr = 0;
    let countCorr = 0;

    for (let bpm = 65; bpm <= 160; bpm++) {
      const lag = Math.round((60 / bpm) * 100);
      let corr = 0;
      for (let i = 0; i < envLen - lag; i++) {
        corr += (onset[i] ?? 0) * (onset[i + lag] ?? 0);
      }
      // Subtle perceptual tempo window weighting (avoids 65 vs 130 octave ambiguity)
      const prior = 1 - 0.14 * Math.pow((bpm - 108) / 55, 2);
      const weighted = corr * prior;
      corrByBpm.set(bpm, weighted);
      totalCorr += weighted;
      countCorr++;
    }

    let bestBpm = 110;
    let bestVal = -1;
    for (const [bpm, val] of corrByBpm.entries()) {
      // Reinforce octave harmonic consistency (check 2x or 0.5x support)
      const half = corrByBpm.get(Math.round(bpm / 2)) ?? 0;
      const dbl = corrByBpm.get(bpm * 2) ?? 0;
      const combined = val + Math.max(half, dbl) * 0.25;
      if (combined > bestVal) {
        bestVal = combined;
        bestBpm = bpm;
      }
    }

    const meanCorr = totalCorr / Math.max(1, countCorr);
    detectedBpm = bestBpm;
    bpmConfidence = Number(
      Math.max(0.25, Math.min(0.96, meanCorr > 0 ? (bestVal / meanCorr - 1) / 1.4 : 0.45)).toFixed(2)
    );
  }

  // 3. Goertzel Chroma Krumhansl-Schmuckler Key Detection
  let detectedKey: CamelotKey = knownKey ?? '8A';
  if (!knownKey && samples.length > 8192) {
    const chroma = new Float64Array(12);
    const winSize = Math.min(4096, Math.floor(samples.length / 4));
    const numWins = 8;
    for (let w = 0; w < numWins; w++) {
      const start = Math.floor(((w + 1) / (numWins + 2)) * Math.max(0, samples.length - winSize));
      for (let pc = 0; pc < 12; pc++) {
        for (const oct of [3, 4]) {
          const midi = 12 * (oct + 1) + pc;
          const freq = 440 * Math.pow(2, (midi - 69) / 12);
          if (freq >= sampleRate * 0.45) continue;
          const k = Math.round((winSize * freq) / sampleRate);
          const omega = (2 * Math.PI * k) / winSize;
          const coeff = 2 * Math.cos(omega);
          let q1 = 0;
          let q2 = 0;
          for (let i = 0; i < winSize; i++) {
            const q0 = coeff * q1 - q2 + (samples[start + i] ?? 0);
            q2 = q1;
            q1 = q0;
          }
          const magSq = q1 * q1 + q2 * q2 - q1 * q2 * coeff;
          chroma[pc]! += Math.sqrt(Math.max(0, magSq));
        }
      }
    }

    let bestKeyScore = -Infinity;
    for (let root = 0; root < 12; root++) {
      let maj = 0;
      let min = 0;
      for (let i = 0; i < 12; i++) {
        const v = chroma[(root + i) % 12]!;
        maj += v * KS_MAJOR[i]!;
        min += v * KS_MINOR[i]!;
      }
      if (maj > bestKeyScore) {
        bestKeyScore = maj;
        detectedKey = PITCH_TO_CAMELOT_MAJOR[root]!;
      }
      if (min > bestKeyScore) {
        bestKeyScore = min;
        detectedKey = PITCH_TO_CAMELOT_MINOR[root]!;
      }
    }
  }

  // 4. Waveform Peak Bins
  const slicePeaks = (startSec: number, endSec: number, bins: number): number[] => {
    const i0 = Math.max(0, Math.floor(startSec * sampleRate));
    const i1 = Math.max(i0 + 1, Math.min(samples.length, Math.floor(endSec * sampleRate)));
    const perBin = Math.max(1, Math.floor((i1 - i0) / bins));
    const raw: number[] = [];
    let maxP = 0.001;
    for (let b = 0; b < bins; b++) {
      const b0 = i0 + b * perBin;
      const b1 = Math.min(i1, b0 + perBin);
      const step = Math.max(1, Math.floor((b1 - b0) / 64));
      let sum = 0;
      let cnt = 0;
      for (let k = b0; k < b1; k += step) {
        const v = samples[k] ?? 0;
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
    bpm: detectedBpm,
    camelotKey: detectedKey,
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

async function tryDecodeFileWithFfmpeg(filePath: string): Promise<Float32Array | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    const ff = spawn('ffmpeg', [
      '-v',
      'error',
      '-i',
      filePath,
      '-ac',
      '1',
      '-ar',
      '8000',
      '-f',
      'f32le',
      'pipe:1',
    ]);
    ff.on('error', () => resolve(null));
    ff.stdout.on('data', (c: Buffer) => chunks.push(c));
    ff.on('close', (code) => {
      if (code !== 0 || chunks.length === 0) {
        resolve(null);
        return;
      }
      const buf = Buffer.concat(chunks);
      const floatArr = new Float32Array(
        buf.buffer,
        buf.byteOffset,
        Math.floor(buf.byteLength / 4)
      );
      resolve(floatArr);
    });
  });
}

function generateMusicalBeatEnvelope(
  seedStr: string,
  bpm: number,
  durationSec: number,
  windowType: 'full' | 'intro' | 'outro',
  bins: number,
  byteEntropy?: Uint8Array
): number[] {
  let seed = hashString(`${seedStr}:${windowType}`);
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967295;
  };

  const windowSec = windowType === 'full' ? durationSec : Math.min(24, durationSec);
  const beatPeriod = 60 / Math.max(60, bpm);
  const out: number[] = [];

  for (let i = 0; i < bins; i++) {
    const norm = i / Math.max(1, bins - 1);
    const t = norm * windowSec;
    const beatPhase = (t % beatPeriod) / beatPeriod;
    const kickPulse = Math.exp(-beatPhase * 5.2) * 0.42;

    let shape = 0.72;
    if (windowType === 'intro') {
      shape = 0.26 + 0.72 * Math.pow(norm, 0.75);
    } else if (windowType === 'outro') {
      shape = 0.24 + 0.74 * Math.pow(1 - norm, 0.8);
    } else {
      shape = 0.48 + 0.34 * Math.sin(norm * Math.PI) + 0.14 * Math.sin(norm * Math.PI * 5.0);
    }

    const entropyMod =
      byteEntropy && byteEntropy.length > 0
        ? ((byteEntropy[i % byteEntropy.length] ?? 128) / 255) * 0.28
        : rand() * 0.24;

    const val = Math.max(0.1, Math.min(1.0, shape * 0.68 + kickPulse + entropyMod * 0.55));
    out.push(Number(val.toFixed(3)));
  }

  return out;
}

export async function analyzeTrackById(
  rawId: string,
  hints?: { title?: string; artist?: string; bpm?: number; camelotKey?: CamelotKey; duration?: number }
): Promise<TrackAnalysis> {
  const cleanId = rawId.trim();
  const expectedDur = hints?.duration || 0;
  let cached = getCachedAnalysis(cleanId);
  if (
    cached &&
    expectedDur > 30 &&
    (cached.duration < expectedDur * 0.88 || cached.cueOut < expectedDur * 0.78)
  ) {
    cached = null; // Reject truncated 512KB chunk cache entry
  }
  if (cached && cached.analyzed) return cached;

  // 1. Exact PCM WAV Analysis for Studio Demo Tracks
  if (cleanId.startsWith('demo:')) {
    const spec = getDemoSpec(cleanId);
    const wav = getOrRenderDemoWav(cleanId);
    if (spec && wav) {
      const totalFrames = Math.floor((wav.byteLength - 44) / 4);
      const mono = new Float32Array(totalFrames);
      for (let i = 0; i < totalFrames; i++) {
        const off = 44 + i * 4;
        mono[i] = (wav.readInt16LE(off) + wav.readInt16LE(off + 2)) / 65536;
      }
      const metrics = analyzeMonoPcmSamples(mono, 22050, spec.bpm, spec.camelotKey);
      const analysis: TrackAnalysis = { id: cleanId, ...metrics };
      saveCachedAnalysis(analysis);
      return analysis;
    }
  }

  const videoId = cleanId.replace(/^(ytm:|yt:|sp:)/, '');

  // 2. If disk-cached audio exists AND ffmpeg is available, decode real PCM on server!
  const diskFile = findCachedAudioFile(videoId);
  if (diskFile) {
    const pcm = await tryDecodeFileWithFfmpeg(diskFile.filePath);
    if (pcm && pcm.length > 8000) {
      const metrics = analyzeMonoPcmSamples(pcm, 8000);
      const analysis: TrackAnalysis = { id: cleanId, ...metrics };
      saveCachedAnalysis(analysis);
      propagateRealAnalysisToPlaylists(videoId, analysis);
      return analysis;
    }
  }

  if (cached) return cached;

  // 3. Initial fast pre-decode estimate (flagged `analyzed: false` so browser Web Audio decodes & upgrades to real PCM metrics!)
  let title = hints?.title || '';
  let artist = hints?.artist || '';
  let duration = hints?.duration || 0;

  if (!title || !duration) {
    const ytTrack = await getYouTubeVideoTrack(videoId);
    if (ytTrack) {
      title = title || ytTrack.title;
      artist = artist || ytTrack.artist;
      duration = duration || ytTrack.duration;
    }
  }
  duration = duration || 210;

  const estimated = estimateBpmAndKey(title || videoId, artist || '');
  const bpm = hints?.bpm || estimated.bpm;
  const camelotKey = hints?.camelotKey || estimated.camelotKey;

  let entropyBytes: Uint8Array | undefined;
  try {
    const streamInfo = await resolveDirectAudioUrl(videoId);
    if (streamInfo) {
      const resp = await fetch(streamInfo.url, {
        headers: {
          ...streamInfo.httpHeaders,
          Range: 'bytes=8192-24575',
        },
      });
      if (resp.ok || resp.status === 206) {
        entropyBytes = new Uint8Array(await resp.arrayBuffer());
      }
    }
  } catch {
    // ignore
  }

  const isSoft = /lofi|lo-fi|ballad|acoustic|chill|ost|piano|slow/i.test(`${title} ${artist}`);
  const estExitPad = duration > 150 ? (isSoft ? 7.4 : 6.6) : duration > 90 ? 5.2 : 1.8;
  const analysis: TrackAnalysis = {
    id: cleanId,
    bpm,
    camelotKey,
    beatOffset: 0.2,
    duration,
    cueIn: 0.25,
    // Song-aware pre-decode musical exit estimate (browser Web Worker upgrades to exact PCM cueOut!)
    cueOut: Number(Math.max(cueOutGuardFloor(duration), duration - estExitPad).toFixed(2)),
    bpmConfidence: 0.35,
    energy: isSoft ? 0.3 : 0.58,
    analyzed: false, // Browser Web Audio decoder upgrades this to true with real PCM metrics!
    peaks: generateMusicalBeatEnvelope(cleanId, bpm, duration, 'full', 240, entropyBytes),
    introPeaks: generateMusicalBeatEnvelope(cleanId, bpm, duration, 'intro', 160, entropyBytes),
    outroPeaks: generateMusicalBeatEnvelope(cleanId, bpm, duration, 'outro', 160, entropyBytes),
  };

  saveCachedAnalysis(analysis);
  return analysis;
}
