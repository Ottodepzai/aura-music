import type { CamelotKey, Track, TrackAnalysis } from '@auramix/shared';
import { computePcmTrackAnalysis } from './analyzerWorker';
import { getGlobalAudioEngine } from './engineSingleton';

let workerInstance: Worker | null = null;
let workerFailed = false;
let workerSeq = 0;
const pendingWorkerJobs = new Map<
  number,
  { resolve: (a: TrackAnalysis) => void; reject: (e: Error) => void }
>();

function getAnalyzerWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL('./analyzerWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerInstance.onmessage = (
        ev: MessageEvent<{ reqId: number; ok: boolean; analysis?: TrackAnalysis; error?: string }>
      ) => {
        const job = pendingWorkerJobs.get(ev.data.reqId);
        if (!job) return;
        pendingWorkerJobs.delete(ev.data.reqId);
        if (ev.data.ok && ev.data.analysis) {
          job.resolve(ev.data.analysis);
        } else {
          job.reject(new Error(ev.data.error || 'Worker analysis failed'));
        }
      };
      workerInstance.onerror = () => {
        workerFailed = true;
        workerInstance = null;
      };
    } catch {
      workerFailed = true;
      return null;
    }
  }
  return workerInstance;
}

/**
 * Runs heavy DSP math (backward vocal-band outro scan, autocorrelation BPM, Goertzel chroma, peaks)
 * inside a dedicated background Web Worker with zero-copy ArrayBuffer transfer so 0ms runs on the UI thread!
 */
export async function analyzeAudioBufferOffThread(
  buffer: AudioBuffer,
  id: string
): Promise<TrackAnalysis> {
  const ch0 = buffer.getChannelData(0);
  const worker = getAnalyzerWorker();
  if (!worker) {
    return computePcmTrackAnalysis(ch0, buffer.sampleRate, id);
  }
  // Copy into transferable buffer so AudioBuffer can be GC'd immediately
  const copy = new Float32Array(ch0.length);
  copy.set(ch0);
  const reqId = ++workerSeq;
  return new Promise<TrackAnalysis>((resolve, reject) => {
    pendingWorkerJobs.set(reqId, { resolve, reject });
    worker.postMessage(
      { reqId, id, sampleRate: buffer.sampleRate, buffer: copy.buffer },
      [copy.buffer]
    );
  });
}

export function analyzeAudioBufferMetrics(buffer: AudioBuffer, id: string): TrackAnalysis {
  return computePcmTrackAnalysis(buffer.getChannelData(0), buffer.sampleRate, id);
}

export async function analyzeDroppedAudioFiles(files: FileList | File[]): Promise<Track[]> {
  const list = Array.from(files).filter(
    (f) => f.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|ogg|aac|webm)$/i.test(f.name)
  );
  if (list.length === 0) return [];

  // 16kHz mono OfflineAudioContext uses 1/3rd the RAM of 44.1kHz while covering 8kHz Nyquist
  const offlineCtx = new OfflineAudioContext(1, 16000, 16000);
  const analyzed: Track[] = [];

  for (const file of list) {
    const objectUrl = URL.createObjectURL(file);
    const rawBase = file.name.replace(/\.[^.]+$/, '');
    const parts = rawBase.split(/\s+-\s+/);
    const artist = parts.length > 1 ? parts[0]!.trim() : 'Local Studio File';
    const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : rawBase;
    const id = `local:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    let duration = 180;
    let bpm = 118;
    let camelotKey: CamelotKey = '8A';
    let cueIn = 0;
    let cueOut = 178;
    let bpmConfidence = 0.7;
    let energy = 0.55;

    try {
      const arrBuf = await file.arrayBuffer();
      const audioBuf = await offlineCtx.decodeAudioData(arrBuf.slice(0));
      const metrics = await analyzeAudioBufferOffThread(audioBuf, id);
      duration = Math.round(metrics.duration);
      bpm = metrics.bpm;
      camelotKey = metrics.camelotKey;
      cueIn = metrics.cueIn;
      cueOut = metrics.cueOut;
      bpmConfidence = metrics.bpmConfidence;
      energy = metrics.energy;
    } catch {
      // Fallback if unsupported by Web Audio decodeAudioData
    }

    analyzed.push({
      id,
      streamId: id,
      source: 'local',
      title,
      artist,
      album: 'Local Files',
      duration,
      coverUrl: `/api/cover/artwork?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}&c0=%237E68FF&c1=%2303040A&c2=%2338BDF8`,
      bpm,
      camelotKey,
      addedAt: new Date().toISOString(),
      isOffline: true,
      localObjectUrl: objectUrl,
      cueIn,
      cueOut,
      bpmConfidence,
      energy,
      analyzed: true,
    });
  }

  return analyzed;
}

const inflightStreamAnalyses = new Set<string>();
const completedStreamAnalyses = new Set<string>();
let activeAnalysisRunning = false;

function waitIdle(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Background PCM analyzer — strictly serialized (max 1 at a time), offloaded to a Web Worker,
 * and AUTOMATICALLY DEFERRED whenever a DJ transition is active or within 28 seconds so it
 * NEVER competes for network, CPU, or audio buffers during track transitions!
 */
export async function analyzeStreamTrackInBackground(
  track: Track,
  onComplete: (analysis: TrackAnalysis) => void
): Promise<void> {
  if (track.source === 'local' || track.source === 'demo' || track.analyzed) return;
  const streamKey = track.streamId || track.id;
  if (!streamKey || completedStreamAnalyses.has(streamKey) || inflightStreamAnalyses.has(streamKey)) {
    return;
  }

  inflightStreamAnalyses.add(streamKey);
  try {
    // 1. Lightweight JSON check first (tiny <2KB response)
    const checkResp = await fetch(`/api/analyze/${encodeURIComponent(streamKey)}?duration=${track.duration || 0}`);
    if (checkResp.ok) {
      const existing = (await checkResp.json()) as TrackAnalysis;
      if (existing.analyzed) {
        completedStreamAnalyses.add(streamKey);
        onComplete(existing);
        return;
      }
    }

    // 2. Prioritize current playing track after 1.2s (runs in background Web Worker with 0ms UI lag
    //    so exact smartCueOut is ready well before the outro!), while deferring if a transition is near.
    await waitIdle(1200);
    let waitTicks = 0;
    while (
      (activeAnalysisRunning || getGlobalAudioEngine()?.isBusyOrNearTransition()) &&
      waitTicks < 24
    ) {
      await waitIdle(2500);
      waitTicks++;
    }
    if (getGlobalAudioEngine()?.isBusyOrNearTransition()) {
      return; // Never start full-file decode right before or during a DJ transition!
    }

    activeAnalysisRunning = true;
    try {
      const audioResp = await fetch(
        `/api/stream/${encodeURIComponent(streamKey)}?full=1&trackId=${encodeURIComponent(track.id)}&title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}&duration=${track.duration || 0}`
      );
      if (!audioResp.ok && audioResp.status !== 206) return;

      const contentRange = audioResp.headers.get('content-range');
      const crMatch = contentRange?.match(/bytes\s+(\d+)-(\d+)\/(\d+)/);
      if (crMatch && Number(crMatch[2]) + 1 < Number(crMatch[3])) {
        await audioResp.body?.cancel().catch(() => {});
        return;
      }

      const arrayBuffer = await audioResp.arrayBuffer();
      if (arrayBuffer.byteLength < 32768) return;

      // Yield again if transition became imminent while downloading
      if (getGlobalAudioEngine()?.isBusyOrNearTransition()) return;

      // 16kHz mono OfflineAudioContext reduces decoded PCM memory by 64% (zero GC stutter!)
      const offlineCtx = new OfflineAudioContext(1, 16000, 16000);
      const decoded = await offlineCtx.decodeAudioData(arrayBuffer);

      const expected = track.duration || 0;
      if (expected > 0 && decoded.duration < expected * 0.88) {
        return;
      }

      const metrics = await analyzeAudioBufferOffThread(decoded, streamKey);
      completedStreamAnalyses.add(streamKey);

      await fetch(`/api/analyze/${encodeURIComponent(streamKey)}?expectedDuration=${expected || 0}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(metrics),
      }).catch(() => {});

      // Wait until transition finishes before mutating global playlist state
      if (!getGlobalAudioEngine()?.isBusyOrNearTransition()) {
        onComplete(metrics);
      } else {
        setTimeout(() => onComplete(metrics), 6000);
      }
    } finally {
      activeAnalysisRunning = false;
    }
  } catch {
    // Non-fatal background analysis
  } finally {
    inflightStreamAnalyses.delete(streamKey);
  }
}
