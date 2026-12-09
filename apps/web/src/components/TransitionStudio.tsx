import {
  ALCHEMY_RECIPE_META,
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
  Check,
  Magnet,
  Play,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { getAudioBridge, useAuraStore } from '../store/useAuraStore';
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
    closeRightPanel,
  } = useAuraStore();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [analysisA, setAnalysisA] = useState<TrackAnalysis | null>(null);
  const [analysisB, setAnalysisB] = useState<TrackAnalysis | null>(null);
  const [isAuditioning, setIsAuditioning] = useState(false);
  const [auditionProgress, setAuditionProgress] = useState<number | null>(null);
  const dragRef = useRef<{ startX: number; startOffset: number } | null>(null);

  useEffect(() => {
    if (!editingPair) return;
    let cancelled = false;
    setIsAuditioning(false);
    setAuditionProgress(null);

    const loadBoth = async () => {
      const a = editingPair.fromTrack;
      const b = editingPair.toTrack;
      try {
        const [ra, rb] = await Promise.all([
          fetch(
            `/api/analyze/${encodeURIComponent(a.streamId)}?title=${encodeURIComponent(a.title)}&artist=${encodeURIComponent(a.artist)}&bpm=${a.bpm}&key=${a.camelotKey}&duration=${a.duration}`
          ).then((r) => r.json() as Promise<TrackAnalysis>),
          fetch(
            `/api/analyze/${encodeURIComponent(b.streamId)}?title=${encodeURIComponent(b.title)}&artist=${encodeURIComponent(b.artist)}&bpm=${b.bpm}&key=${b.camelotKey}&duration=${b.duration}`
          ).then((r) => r.json() as Promise<TrackAnalysis>),
        ]);
        if (!cancelled) {
          setAnalysisA(ra);
          setAnalysisB(rb);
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

  return (
    <aside className="h-full aura-glass rounded-2xl flex flex-col overflow-hidden select-none">
      {/* Studio Header */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="font-display font-bold text-sm text-white">Alchemy Transition Studio</div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => applyTransitionPreset('Auto')}
            title="Auto-select AuraMix Alchemy recipe"
            className="p-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[var(--aura-accent)] transition"
          >
            <Wand2 className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => void saveEditingTransition()}
            className="inline-flex items-center gap-1 px-3.5 py-1 rounded-full aura-accent-btn font-bold text-xs"
          >
            <Check className="w-3.5 h-3.5" /> Save
          </button>

          <button
            onClick={closeRightPanel}
            aria-label="Close Transition Studio"
            title="Close Transition Studio"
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
                Outgoing • Deck A
              </div>
              <div className="text-xs font-semibold text-white truncate">{fromTrack.title}</div>
            </div>
            <span className="text-[11px] font-mono text-zinc-300">{fromTrack.bpm}</span>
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
                Incoming • Deck B
              </div>
              <div className="text-xs font-semibold text-white truncate">{toTrack.title}</div>
            </div>
            <span className="text-[11px] font-mono text-zinc-300">{toTrack.bpm}</span>
            <CamelotPill camelotKey={toTrack.camelotKey} compact />
          </div>

          <div className="flex items-center justify-between px-1 text-[11px]">
            <span className="text-zinc-400">Harmonic Wheel Match:</span>
            <span className="font-bold text-[#1DB954]">
              {harmonic.label} ({harmonic.score}%)
            </span>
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
