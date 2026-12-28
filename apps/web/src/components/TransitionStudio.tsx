import {
  ALCHEMY_RECIPE_META,
  computeTapTempoBpm,
  getHarmonicCompatibility,
  type EqTransitionType,
  type FilterTransitionType,
  type FxTransitionType,
  type LoopTransitionType,
  type TrackAnalysis,
  type TransitionPreset,
  type VolumeCurveType,
} from '@auramix/shared';
import {
  Activity,
  Check,
  Magnet,
  Play,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { getAudioBridge, useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { CamelotPill } from './CamelotPill';

function evalVolumeOut(type: VolumeCurveType, p: number): number {
  if (type === 'linear') return 1 - p;
  if (type === 'fast_cut') return p < 0.82 ? 1 : Math.max(0, 1 - (p - 0.82) / 0.18);
  if (type === 'full_overlap') return p < 0.65 ? 1 : Math.cos(((p - 0.65) / 0.35) * (Math.PI / 2));
  return Math.cos(p * (Math.PI / 2));
}

function evalVolumeIn(type: VolumeCurveType, p: number): number {
  if (type === 'linear') return p;
  if (type === 'fast_cut') return p < 0.15 ? p / 0.15 : 1;
  if (type === 'full_overlap') return p < 0.35 ? Math.sin((p / 0.35) * (Math.PI / 2)) : 1;
  return Math.sin(p * (Math.PI / 2));
}

function evalEqCurve(mode: EqTransitionType, p: number): number {
  if (mode === 'center_bass_swap') {
    if (p < 0.45) return 0.12;
    if (p > 0.55) return 0.88;
    return 0.12 + 0.76 * ((p - 0.45) / 0.1);
  }
  if (mode === 'smooth_bass_fade') return 0.15 + 0.7 * p;
  if (mode === 'high_mid_blend') return 0.25 + 0.55 * Math.sin(p * (Math.PI / 2));
  return 0.5;
}

export const TransitionStudio: React.FC = () => {
  const {
    editingPair,
    updateEditingTransition,
    applyTransitionPreset,
    saveEditingTransition,
    applyTransitionToEntirePlaylist,
    calibrateTrackBpm,
    closeRightPanel,
    language,
  } = useAuraStore();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [analysisA, setAnalysisA] = useState<TrackAnalysis | null>(null);
  const [analysisB, setAnalysisB] = useState<TrackAnalysis | null>(null);
  const [isAuditioning, setIsAuditioning] = useState(false);
  const [auditionProgress, setAuditionProgress] = useState<number | null>(null);
  const [tapTargetDeck, setTapTargetDeck] = useState<'A' | 'B'>('A');
  const [tapCount, setTapCount] = useState(0);
  const [liveTappedBpm, setLiveTappedBpm] = useState<number | null>(null);
  const tapTimesRef = useRef<number[]>([]);
  const dragRef = useRef<{ startX: number; startOffset: number } | null>(null);

  // Stop any running transition audition cleanly whenever TransitionStudio unmounts
  useEffect(() => {
    return () => {
      getAudioBridge()?.stopAudition?.();
    };
  }, []);

  useEffect(() => {
    if (!editingPair) return;
    let cancelled = false;
    getAudioBridge()?.stopAudition?.();
    setIsAuditioning(false);
    setAuditionProgress(null);
    tapTimesRef.current = [];
    setTapCount(0);
    setLiveTappedBpm(null);

    const loadBoth = async () => {
      const a = editingPair.fromTrack;
      const b = editingPair.toTrack;
      try {
        const [ra, rb] = await Promise.all([
          fetch(
            `/api/analyze/${encodeURIComponent(a.streamId)}?title=${encodeURIComponent(a.title)}&artist=${encodeURIComponent(a.artist)}&bpm=${a.bpm}&key=${a.camelotKey}&duration=${a.duration}`
          ).then((r) => (r.ok ? (r.json() as Promise<TrackAnalysis>) : null)),
          fetch(
            `/api/analyze/${encodeURIComponent(b.streamId)}?title=${encodeURIComponent(b.title)}&artist=${encodeURIComponent(b.artist)}&bpm=${b.bpm}&key=${b.camelotKey}&duration=${b.duration}`
          ).then((r) => (r.ok ? (r.json() as Promise<TrackAnalysis>) : null)),
        ]);
        if (!cancelled) {
          if (ra) setAnalysisA(ra);
          if (rb) setAnalysisB(rb);
        }
      } catch {
        // Fallback synthetic peaks if offline without cached analysis
      }
    };
    void loadBoth();
    return () => {
      cancelled = true;
    };
  }, [editingPair?.fromTrack.id, editingPair?.toTrack.id]);

  // Animate Audition Playhead across the Dual-Waveform Canvas
  useEffect(() => {
    if (!isAuditioning || !editingPair) return;
    const totalMs = (editingPair.config.overlapSeconds + 2.0) * 1000;
    const startedAt = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const elapsed = now - startedAt;
      const p = Math.min(1, elapsed / totalMs);
      setAuditionProgress(p);
      if (p < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setIsAuditioning(false);
        setAuditionProgress(null);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isAuditioning, editingPair?.config.overlapSeconds]);

  // Render High-DPI Dual-Waveform + Beat Grids + Live Yellow/Blue Automation Curves
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !editingPair) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 340;
    const height = canvas.clientHeight || 184;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.scale(dpr, dpr);

    const cfg = editingPair.config;
    ctx.clearRect(0, 0, width, height);

    // Background Studio Grid
    ctx.fillStyle = '#0c0c0e';
    ctx.fillRect(0, 0, width, height);

    const midY = height / 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // Overlap Window Shaded Zone
    const overlapFrac = Math.max(0.22, Math.min(0.88, cfg.overlapSeconds / 24));
    const zoneW = width * overlapFrac;
    const zoneX = (width - zoneW) / 2;

    const grad = ctx.createLinearGradient(zoneX, 0, zoneX + zoneW, 0);
    grad.addColorStop(0, 'rgba(29, 185, 84, 0.08)');
    grad.addColorStop(0.5, 'rgba(29, 185, 84, 0.16)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
    ctx.fillStyle = grad;
    ctx.fillRect(zoneX, 0, zoneW, height);

    // Beat Grid Lines inside overlap window
    const bpm = editingPair.fromTrack.bpm || 122;
    const beatsInWindow = Math.max(4, Math.min(32, Math.round((cfg.overlapSeconds * bpm) / 60)));
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    for (let b = 0; b <= beatsInWindow; b++) {
      const bx = zoneX + (b / beatsInWindow) * zoneW;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx, height);
      ctx.stroke();
    }

    // Top Lane: Outgoing Track A Outro Waveform (Amber)
    const peaksA = analysisA?.outroPeaks ?? Array.from({ length: 96 }, (_, i) => 0.35 + 0.45 * Math.sin(i * 0.35) ** 2);
    const barsCount = 84;
    const barGap = width / barsCount;

    for (let i = 0; i < barsCount; i++) {
      const idx = Math.floor((i / barsCount) * peaksA.length);
      const amp = peaksA[idx] ?? 0.5;
      const h = Math.max(3, amp * (midY - 18));
      const x = i * barGap + 1;
      const inZone = x >= zoneX && x <= zoneX + zoneW;
      ctx.fillStyle = inZone ? '#F59E0B' : 'rgba(245, 158, 11, 0.42)';
      ctx.fillRect(x, midY - 4 - h, Math.max(1.8, barGap - 1.6), h);
    }

    // Bottom Lane: Incoming Track B Intro Waveform (Blue/Cyan, shifted by offsetSeconds)
    const peaksB = analysisB?.introPeaks ?? Array.from({ length: 96 }, (_, i) => 0.3 + 0.5 * Math.cos(i * 0.3) ** 2);
    const pxOffset = (cfg.offsetSeconds / 12) * (width * 0.35);

    for (let i = 0; i < barsCount; i++) {
      const idx = Math.floor((i / barsCount) * peaksB.length);
      const amp = peaksB[idx] ?? 0.5;
      const h = Math.max(3, amp * (midY - 18));
      const x = i * barGap + 1 + pxOffset;
      if (x < -4 || x > width + 4) continue;
      const inZone = x >= zoneX && x <= zoneX + zoneW;
      ctx.fillStyle = inZone ? '#38BDF8' : 'rgba(56, 189, 248, 0.38)';
      ctx.fillRect(x, midY + 4, Math.max(1.8, barGap - 1.6), h);
    }

    // Automation Curve Overlays inside [zoneX .. zoneX + zoneW]
    // 1) Yellow Volume Crossfade Curves (Outgoing fade-out & Incoming fade-in)
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#FACC15';
    ctx.beginPath();
    for (let s = 0; s <= 64; s++) {
      const p = s / 64;
      const x = zoneX + p * zoneW;
      const vOut = evalVolumeOut(cfg.volumeCurve, p);
      const y = height - 12 - vOut * (height - 24);
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
    ctx.beginPath();
    for (let s = 0; s <= 64; s++) {
      const p = s / 64;
      const x = zoneX + p * zoneW;
      const vIn = evalVolumeIn(cfg.volumeCurve, p);
      const y = height - 12 - vIn * (height - 24);
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // 2) Electric Blue EQ / Center Bass Swap Curve
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#38BDF8';
    ctx.beginPath();
    for (let s = 0; s <= 64; s++) {
      const p = s / 64;
      const x = zoneX + p * zoneW;
      const eqY = evalEqCurve(cfg.eqMode, p);
      const y = height - 14 - eqY * (height - 28);
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Zone Boundary Handles
    ctx.strokeStyle = '#1DB954';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(zoneX, 1, zoneW, height - 2);

    // Audition Live Playhead
    if (auditionProgress !== null) {
      const startX = Math.max(6, zoneX - 24);
      const endX = Math.min(width - 6, zoneX + zoneW);
      const px = startX + auditionProgress * (endX - startX);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();
    }
  }, [editingPair, analysisA, analysisB, auditionProgress]);

  if (!editingPair) return null;

  const { fromTrack, toTrack, config } = editingPair;
  const harmonic = getHarmonicCompatibility(fromTrack.camelotKey, toTrack.camelotKey);
  const presets: TransitionPreset[] = [
    'Auto',
    'Velvet Wash',
    'Liquid Morph',
    'Cosmic Dub',
    'Air-Bridge',
    'Vinyl Brake',
    'Dreamscape',
  ];
  const activeRecipeMeta = config.recipe ? ALCHEMY_RECIPE_META[config.recipe] : null;

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      startX: e.clientX,
      startOffset: config.offsetSeconds,
    };
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    let rawOffset = dragRef.current.startOffset + dx * 0.045;
    rawOffset = Math.max(-8, Math.min(8, rawOffset));
    if (config.snapToBeat) {
      const beatSec = 60 / Math.max(60, toTrack.bpm || 122);
      rawOffset = Math.round(rawOffset / beatSec) * beatSec;
    }
    updateEditingTransition({ offsetSeconds: Number(rawOffset.toFixed(2)) });
  };

  const handleCanvasMouseUp = () => {
    dragRef.current = null;
  };

  const toggleAudition = () => {
    const bridge = getAudioBridge();
    if (isAuditioning) {
      bridge?.stopAudition?.();
      setIsAuditioning(false);
      setAuditionProgress(null);
    } else {
      setIsAuditioning(true);
      bridge?.auditionTransition?.(fromTrack, toTrack, config);
    }
  };

  const targetTapTrack = tapTargetDeck === 'A' ? fromTrack : toTrack;

  const handleTapTempo = () => {
    const now = performance.now();
    const prev = tapTimesRef.current;
    const last = prev[prev.length - 1];
    // Reset sequence if more than 2.4s elapsed since previous tap
    const nextTaps = last !== undefined && now - last > 2400 ? [now] : [...prev.slice(-7), now];
    tapTimesRef.current = nextTaps;
    setTapCount(nextTaps.length);
    const computed = computeTapTempoBpm(nextTaps);
    if (computed !== null) {
      setLiveTappedBpm(computed);
    }
  };

  return (
    <aside className="h-full aura-glass rounded-2xl flex flex-col overflow-hidden select-none">
      {/* Studio Header */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="font-display font-bold text-sm text-white truncate">
          {tx(language, 'Phòng Thu Chuyển Bài DJ', 'Alchemy Transition Studio')}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => applyTransitionPreset('Auto')}
            title={tx(language, 'Tự động chọn công thức Alchemy tối ưu', 'Auto-select AuraMix Alchemy recipe')}
            className="p-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[var(--aura-accent)] transition"
          >
            <Wand2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            data-testid="transition-apply-all-btn"
            onClick={() => void applyTransitionToEntirePlaylist()}
            title={tx(
              language,
              'Áp dụng kiểu chuyển bài & thời lượng này cho toàn bộ các cặp bài trong playlist',
              'Apply this transition recipe & overlap across all track pairs in the playlist'
            )}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/12 font-semibold text-[11px] text-zinc-200 transition"
          >
            <Sparkles className="w-3 h-3 text-[var(--aura-accent)]" />
            <span>{tx(language, 'Áp toàn bộ', 'Apply All')}</span>
          </button>

          <button
            type="button"
            onClick={() => void saveEditingTransition()}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-full aura-accent-btn font-bold text-xs"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{tx(language, 'Lưu', 'Save')}</span>
          </button>

          <button
            type="button"
            onClick={closeRightPanel}
            aria-label="Close Transition Studio"
            title={tx(language, 'Đóng Phòng thu chuyển bài', 'Close Transition Studio')}
            className="p-1.5 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {/* Outgoing Deck A -> Incoming Deck B Headers */}
        <div className="space-y-2">
          <div className="p-2.5 rounded-xl bg-[#181818] border border-amber-500/20 flex items-center gap-2.5">
            <img
              src={fromTrack.coverUrl}
              alt={fromTrack.title}
              className="w-9 h-9 aspect-square rounded-lg object-cover shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                {tx(language, 'Bài ra • Deck A', 'Outgoing • Deck A')}
              </div>
              <div className="text-xs font-semibold text-white truncate">{fromTrack.title}</div>
            </div>
            <span className="text-[11px] font-mono text-zinc-300">{fromTrack.bpm} BPM</span>
            <CamelotPill camelotKey={fromTrack.camelotKey} compact />
          </div>

          <div className="p-2.5 rounded-xl bg-[#181818] border border-sky-500/20 flex items-center gap-2.5">
            <img
              src={toTrack.coverUrl}
              alt={toTrack.title}
              className="w-9 h-9 aspect-square rounded-lg object-cover shrink-0"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                {tx(language, 'Bài vào • Deck B', 'Incoming • Deck B')}
              </div>
              <div className="text-xs font-semibold text-white truncate">{toTrack.title}</div>
            </div>
            <span className="text-[11px] font-mono text-zinc-300">{toTrack.bpm} BPM</span>
            <CamelotPill camelotKey={toTrack.camelotKey} compact />
          </div>

          <div className="flex items-center justify-between px-1 text-[11px]">
            <span className="text-zinc-400">
              {tx(language, 'Độ khớp Vòng tròn Hòa âm:', 'Harmonic Wheel Match:')}
            </span>
            <span className="font-bold text-[#1DB954]">
              {harmonic.label} ({harmonic.score}%)
            </span>
          </div>

          {/* Live DJ Tap BPM & Half/Double Tempo Calibrator */}
          <div
            data-testid="tap-bpm-calibrator"
            className="p-2.5 rounded-xl bg-[#15151A] border border-white/[0.08] space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-zinc-200 inline-flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-teal-300" />
                {tx(language, 'Gõ nhịp Tap BPM & Hiệu chỉnh Tempo', 'Live Tap BPM & Tempo Calibrator')}
              </span>
              <div className="inline-flex rounded-lg bg-black/40 p-0.5 border border-white/10 text-[10px] font-bold">
                {(['A', 'B'] as const).map((dk) => (
                  <button
                    key={dk}
                    type="button"
                    onClick={() => {
                      setTapTargetDeck(dk);
                      tapTimesRef.current = [];
                      setTapCount(0);
                      setLiveTappedBpm(null);
                    }}
                    className={`px-2 py-0.5 rounded-md transition ${
                      tapTargetDeck === dk
                        ? dk === 'A'
                          ? 'bg-amber-400 text-black'
                          : 'bg-sky-400 text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Deck {dk}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleTapTempo}
                className="flex-1 min-w-28 h-7 px-2.5 rounded-lg bg-teal-400/15 hover:bg-teal-400/25 active:scale-97 border border-teal-400/35 text-[11px] font-bold text-teal-200 transition"
              >
                {liveTappedBpm !== null
                  ? `${tx(language, 'Gõ nhịp', 'Tap')}: ${liveTappedBpm} BPM (${tapCount})`
                  : tapCount > 0
                    ? tx(language, `Gõ tiếp… (${tapCount}/3)`, `Keep tapping… (${tapCount}/3)`)
                    : tx(language, '🥁 Gõ theo nhịp (Tap BPM)', '🥁 Tap Beat Rhythm')}
              </button>

              {liveTappedBpm !== null && (
                <button
                  type="button"
                  onClick={() => {
                    void calibrateTrackBpm(targetTapTrack.id, liveTappedBpm);
                    tapTimesRef.current = [];
                    setTapCount(0);
                    setLiveTappedBpm(null);
                  }}
                  className="h-7 px-2.5 rounded-lg bg-[#1DB954] hover:brightness-110 text-[11px] font-extrabold text-black transition"
                >
                  {tx(language, 'Áp dụng', 'Apply')}
                </button>
              )}

              <button
                type="button"
                title={tx(language, 'Chia đôi nhịp (Half-Time ½×)', 'Half-Time BPM (½×)')}
                onClick={() =>
                  void calibrateTrackBpm(
                    targetTapTrack.id,
                    Math.max(50, Math.round((targetTapTrack.bpm || 120) / 2))
                  )
                }
                className="h-7 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.13] border border-white/10 text-[10.5px] font-mono font-bold text-zinc-300"
              >
                ½×
              </button>
              <button
                type="button"
                title={tx(language, 'Nhân đôi nhịp (Double-Time 2×)', 'Double-Time BPM (2×)')}
                onClick={() =>
                  void calibrateTrackBpm(
                    targetTapTrack.id,
                    Math.min(220, Math.round((targetTapTrack.bpm || 120) * 2))
                  )
                }
                className="h-7 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.13] border border-white/10 text-[10.5px] font-mono font-bold text-zinc-300"
              >
                2×
              </button>
            </div>
          </div>
        </div>

        {/* Interactive Dual-Waveform Canvas */}
        <div className="rounded-xl overflow-hidden border border-white/10 bg-[#0c0c0e] relative">
          <canvas
            ref={canvasRef}
            onMouseDown={handleCanvasMouseDown}
            onMouseMove={handleCanvasMouseMove}
            onMouseUp={handleCanvasMouseUp}
            onMouseLeave={handleCanvasMouseUp}
            title="Drag horizontally to align incoming Track B beats"
            className="w-full h-44 block cursor-ew-resize"
          />

          {/* Legend + Audition Button */}
          <div className="px-3 py-2 bg-[#161618] border-t border-white/8 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 text-[10px] text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-yellow-400" /> Vol Curve
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-sky-400" /> Bass/EQ
              </span>
              <span className="font-mono text-zinc-300">
                Offset: {config.offsetSeconds >= 0 ? `+${config.offsetSeconds}` : config.offsetSeconds}s
              </span>
            </div>

            <button
              onClick={toggleAudition}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold transition ${
                isAuditioning
                  ? 'bg-amber-400 text-black'
                  : 'bg-[#1DB954] hover:bg-[#1ed760] text-black'
              }`}
            >
              {isAuditioning ? (
                <>
                  <Square className="w-3 h-3 fill-black" /> Stop
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-black" /> Audition
                </>
              )}
            </button>
          </div>
        </div>

        {/* AuraMix Alchemy Signature Recipe Grid */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-mono-dsp font-bold uppercase tracking-wider text-zinc-400">
              AuraMix Alchemy Recipes
            </span>
            {activeRecipeMeta && (
              <span className="text-[10px] font-semibold text-[var(--aura-accent)]">
                {activeRecipeMeta.title}
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {presets.map((p) => (
              <button
                key={p}
                onClick={() => applyTransitionPreset(p)}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition truncate ${
                  config.preset === p
                    ? 'aura-accent-btn border-transparent'
                    : 'bg-white/[0.04] hover:bg-white/[0.1] text-zinc-200 border-white/10'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          {activeRecipeMeta && (
            <p className="text-[11px] text-zinc-400 mt-1.5 px-0.5">{activeRecipeMeta.shortDesc}</p>
          )}
        </div>

        {/* Overlap Duration & Snap-to-Beat */}
        <div className="p-3 rounded-xl bg-[#181818] space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-zinc-200">Overlap Window</span>
            <span className="font-mono font-bold text-[#1DB954]">{config.overlapSeconds}s</span>
          </div>
          <input
            type="range"
            min={2}
            max={24}
            step={0.5}
            value={config.overlapSeconds}
            onChange={(e) =>
              updateEditingTransition({ overlapSeconds: Number.parseFloat(e.target.value) })
            }
            className="aura-slider w-full"
          />

          <div className="flex items-center justify-between pt-1">
            <button
              onClick={() => updateEditingTransition({ snapToBeat: !config.snapToBeat })}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                config.snapToBeat
                  ? 'bg-[#1DB954]/15 border-[#1DB954]/40 text-[#1DB954]'
                  : 'bg-[#242424] border-white/10 text-zinc-400'
              }`}
            >
              <Magnet className="w-3 h-3" /> Snap to Beat
            </button>

            <button
              onClick={() => updateEditingTransition({ beatmatch: !config.beatmatch })}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                config.beatmatch
                  ? 'bg-sky-500/20 border-sky-400/50 text-sky-300'
                  : 'bg-[#242424] border-white/10 text-zinc-400'
              }`}
            >
              Static Beatmatch (&lt;=3% Crackle-Free)
            </button>
          </div>
        </div>

        {/* Detailed Parameter Selectors */}
        <div className="space-y-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-zinc-400 mb-1">Volume Curve</label>
            <select
              value={config.volumeCurve}
              onChange={(e) => updateEditingTransition({ volumeCurve: e.target.value as VolumeCurveType })}
              className="w-full h-9 px-3 rounded-lg bg-[#1d1d1d] border border-white/10 text-xs text-white outline-none"
            >
              <option value="smooth">Smooth crossfade (Equal-power cos/sin)</option>
              <option value="linear">Linear crossfade</option>
              <option value="fast_cut">Fast cut</option>
              <option value="full_overlap">Full overlap</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-zinc-400 mb-1">EQ Automation</label>
            <select
              value={config.eqMode}
              onChange={(e) => updateEditingTransition({ eqMode: e.target.value as EqTransitionType })}
              className="w-full h-9 px-3 rounded-lg bg-[#1d1d1d] border border-white/10 text-xs text-white outline-none"
            >
              <option value="center_bass_swap">Silky sub-bass handoff (&lt;=110 Hz, -10 dB vocal-safe)</option>
              <option value="smooth_bass_fade">Smooth bass fade</option>
              <option value="high_mid_blend">High-mid blend</option>
              <option value="none">None (Full warmth — best for ballads/lofi)</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold text-zinc-400 mb-1">Filter Sweep</label>
              <select
                value={config.filterMode}
                onChange={(e) => updateEditingTransition({ filterMode: e.target.value as FilterTransitionType })}
                className="w-full h-9 px-2.5 rounded-lg bg-[#1d1d1d] border border-white/10 text-xs text-white outline-none"
              >
                <option value="none">None</option>
                <option value="low_pass_out">Low-pass out</option>
                <option value="high_pass_in">High-pass in</option>
                <option value="band_sweep">Band sweep</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-zinc-400 mb-1">Alchemy Spatial FX</label>
              <select
                value={config.fxMode}
                onChange={(e) => updateEditingTransition({ fxMode: e.target.value as FxTransitionType })}
                className="w-full h-9 px-2.5 rounded-lg bg-[#1d1d1d] border border-white/10 text-xs text-white outline-none"
              >
                <option value="none">None</option>
                <option value="shimmer_wash">Shimmer wash (28% velvet veil)</option>
                <option value="ping_pong_dub">Cosmic 3/8 stereo ping-pong dub</option>
                <option value="reverb_wash">Air-Bridge hall wash</option>
                <option value="dreamscape_pad">Dreamscape -22dB harmonic pad</option>
                <option value="vinyl_brake">Vinyl brake &amp; Beat-1 drop (0.85s)</option>
                <option value="echo_out">Classic tempo echo</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-zinc-400 mb-1">Looping</label>
            <select
              value={config.loopMode}
              onChange={(e) => updateEditingTransition({ loopMode: e.target.value as LoopTransitionType })}
              className="w-full h-9 px-3 rounded-lg bg-[#1d1d1d] border border-white/10 text-xs text-white outline-none"
            >
              <option value="none">None</option>
              <option value="outro_4beat">4-beat outro loop</option>
              <option value="intro_8beat">8-beat intro loop</option>
            </select>
          </div>
        </div>
      </div>
    </aside>
  );
};
