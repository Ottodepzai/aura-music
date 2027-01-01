import {
  ALCHEMY_RECIPE_META,
  getHarmonicCompatibility,
  type AlchemyRecipe,
  type Track,
} from '@auramix/shared';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Disc3, Infinity as InfinityIcon, Sparkles, Waves, Wind, Zap } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { useAuraStore } from '../store/useAuraStore';
import { extractFourDominantColors } from '../utils/colorExtractor';
import { clampAccentForObsidian, pickMostVibrantPair } from '../utils/themeEngine';
import { CamelotPill } from './CamelotPill';

interface Particle {
  x: number;
  yOffset: number;
  speed: number;
  size: number;
  phase: number;
}

function rgbCss([r, g, b]: [number, number, number], alpha = 1): string {
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Smooth emergence curve for Track B: 0.85 -> 1.05 (around 84%) -> 1.00 */
function incomingEmergenceScale(p: number): number {
  const c = Math.max(0, Math.min(1, p));
  if (c < 0.84) {
    const u = c / 0.84;
    const eased = 1 - Math.pow(1 - u, 2.25);
    return 0.85 + (1.05 - 0.85) * eased;
  }
  const tail = (c - 0.84) / 0.16;
  return 1.05 - 0.05 * (tail * tail * (3 - 2 * tail));
}

/** Pre-bakes a 40x40 radial glow sprite once per color so the 60/120fps loop does ZERO gradient allocations */
function createGlowSprite(rgb: [number, number, number], coreWhite = 0.94): HTMLCanvasElement {
  const size = 40;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const half = size / 2;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0, `rgba(255, 255, 255, ${coreWhite})`);
  g.addColorStop(0.36, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.78)`);
  g.addColorStop(1, `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

export const DualCoverFusionStage: React.FC<{
  active: boolean;
  trackA: Track | null;
  trackB: Track | null;
  progress?: number;
  held?: boolean;
  recipe: AlchemyRecipe | null;
  reduceMotion?: boolean;
  variant?: 'dock' | 'fullscreen';
}> = React.memo(
  ({
    active,
    trackA,
    trackB,
    progress: fallbackProgress = 0,
    held = false,
    recipe,
    reduceMotion = false,
    variant = 'dock',
  }) => {
    const [colorA, setColorA] = useState<[number, number, number]>([234, 189, 108]);
    const [colorB, setColorB] = useState<[number, number, number]>([96, 165, 250]);
    const [activeFxPulse, setActiveFxPulse] = useState<'dub' | 'air' | 'velvet' | null>(null);

    // Direct DOM refs updated at 60/120fps inside requestAnimationFrame (0 React re-renders!)
    const stageGridRef = useRef<HTMLDivElement>(null);
    const leftColRef = useRef<HTMLDivElement>(null);
    const centerColRef = useRef<HTMLDivElement>(null);
    const rightColRef = useRef<HTMLDivElement>(null);
    const rightMetaRef = useRef<HTMLDivElement>(null);
    const portalShellRef = useRef<HTMLDivElement>(null);
    const coverARef = useRef<HTMLDivElement>(null);
    const vinylARef = useRef<HTMLDivElement>(null);
    const mistARef = useRef<HTMLDivElement>(null);
    const coverBRef = useRef<HTMLDivElement>(null);
    const vinylBRef = useRef<HTMLDivElement>(null);
    const haloBRef = useRef<HTMLDivElement>(null);
    const badgePctARef = useRef<HTMLSpanElement>(null);
    const badgePctBRef = useRef<HTMLSpanElement>(null);
    const centerPctARef = useRef<HTMLSpanElement>(null);
    const centerPctBRef = useRef<HTMLSpanElement>(null);
    const progressFillRef = useRef<HTMLDivElement>(null);
    const crossfaderTrackRef = useRef<HTMLDivElement>(null);
    const crossfaderFillRef = useRef<HTMLDivElement>(null);
    const crossfaderThumbRef = useRef<HTMLSpanElement>(null);
    const statusSubLabelRef = useRef<HTMLSpanElement>(null);
    const draggingFaderRef = useRef(false);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    // Latch last active tracks so exit dissolve never flashes a next-queue cover!
    const latchedTracksRef = useRef<{ a: Track | null; b: Track | null }>({ a: null, b: null });
    if (active && trackA && trackB) {
      latchedTracksRef.current = { a: trackA, b: trackB };
    }
    const renderTrackA = active ? trackA : latchedTracksRef.current.a;
    const renderTrackB = active ? trackB : latchedTracksRef.current.b;

    const fallbackProgressRef = useRef(fallbackProgress);
    fallbackProgressRef.current = fallbackProgress;

    // Colors arrive asynchronously after cover palette extraction — read them inside the rAF
    // loop instead of restarting the animation (which used to snap vinyl angles mid-transition).
    const colorARef = useRef(colorA);
    colorARef.current = colorA;
    const colorBRef = useRef(colorB);
    colorBRef.current = colorB;
    const spinAnglesRef = useRef({ a: 0, b: 0 });
    const colorsKey = `${colorA.join(',')}|${colorB.join(',')}`;

    useEffect(() => {
      if (!trackA?.coverUrl) return;
      let cancelled = false;
      void extractFourDominantColors(trackA.coverUrl).then((pal) => {
        if (cancelled) return;
        const [v] = pickMostVibrantPair(pal);
        setColorA(clampAccentForObsidian(v, [234, 189, 108]));
      });
      return () => {
        cancelled = true;
      };
    }, [trackA?.coverUrl]);

    useEffect(() => {
      if (!trackB?.coverUrl) return;
      let cancelled = false;
      void extractFourDominantColors(trackB.coverUrl).then((pal) => {
        if (cancelled) return;
        const [v] = pickMostVibrantPair(pal);
        setColorB(clampAccentForObsidian(v, [96, 165, 250]));
      });
      return () => {
        cancelled = true;
      };
    }, [trackB?.coverUrl]);

    // Global mouseup listener for live hardware crossfader dragging
    useEffect(() => {
      if (!active) return;
      const onMove = (e: PointerEvent) => {
        if (!draggingFaderRef.current || !crossfaderTrackRef.current) return;
        const rect = crossfaderTrackRef.current.getBoundingClientRect();
        const ratio = Math.max(0.01, Math.min(0.99, (e.clientX - rect.left) / rect.width));
        useAuraStore.getState().setManualTransitionMix(ratio);
      };
      const onUp = () => {
        draggingFaderRef.current = false;
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      return () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
    }, [active]);

    const isFullscreen = variant === 'fullscreen';

    const particles = useMemo<Particle[]>(() => {
      const count = isFullscreen ? 36 : 24;
      return Array.from({ length: count }, (_, i) => ({
        x: (i / count) % 1,
        yOffset: Math.sin(i * 2.399) * 0.82,
        speed: 0.18 + ((i * 7) % 9) * 0.024,
        size: (isFullscreen ? 9 : 6.5) + ((i * 3) % 5) * (isFullscreen ? 2.8 : 2.1),
        phase: i * 1.17,
      }));
    }, [isFullscreen]);

    // Unified 60/120fps GPU & Canvas loop — zero React state updates, zero layout thrash!
    useEffect(() => {
      if (!active || !trackA || !trackB) return;

      let curColorA = colorARef.current;
      let curColorB = colorBRef.current;
      let spriteA: HTMLCanvasElement;
      let spriteB: HTMLCanvasElement;
      let spriteMid: HTMLCanvasElement;
      const makeSprites = () => {
        spriteA = createGlowSprite(curColorA, 0.92);
        spriteB = createGlowSprite(curColorB, 0.96);
        const midColor: [number, number, number] = [
          Math.round((curColorA[0] + curColorB[0]) / 2),
          Math.round((curColorA[1] + curColorB[1]) / 2),
          Math.round((curColorA[2] + curColorB[2]) / 2),
        ];
        spriteMid = createGlowSprite(midColor, 0.98);
      };
      makeSprites();
      let liveColorKey = `${curColorA.join(',')}|${curColorB.join(',')}`;

      let raf = 0;
      let prevTs = performance.now();
      let angleA = spinAnglesRef.current.a;
      let angleB = spinAnglesRef.current.b;
      let lastPctB = -1;
      let lastCueOrHoldState = '';
      let cachedW = 0;
      let cachedH = 0;
      let strandGrad: CanvasGradient | null = null;
      let glideToCenterPx = 0;

      // Measure horizontal distance from Right Avatar B to Stage Center ONCE on mount (zero per-frame layout!)
      const measureGlideDistance = () => {
        if (!isFullscreen || !stageGridRef.current || !coverBRef.current) return;
        const stageRect = stageGridRef.current.getBoundingClientRect();
        const coverRect = coverBRef.current.getBoundingClientRect();
        if (stageRect.width > 0 && coverRect.width > 0) {
          glideToCenterPx =
            coverRect.left + coverRect.width / 2 - (stageRect.left + stageRect.width / 2);
        }
      };
      requestAnimationFrame(measureGlideDistance);

      const tick = (ts: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (ts - prevTs) / 1000));
        prevTs = ts;

        if (colorARef.current !== curColorA || colorBRef.current !== curColorB) {
          const cA = colorARef.current;
          const cB = colorBRef.current;
          const nextKey = `${cA.join(',')}|${cB.join(',')}`;
          if (nextKey !== liveColorKey) {
            liveColorKey = nextKey;
            curColorA = cA;
            curColorB = cB;
            makeSprites();
            strandGrad = null;
          }
        }

        const eng = getGlobalAudioEngine();
        const snap = eng?.getLiveTransitionSnapshot();
        const p = Math.max(
          0,
          Math.min(1, snap && snap.active ? snap.progress : fallbackProgressRef.current)
        );
        const isCueing = Boolean(snap?.cueing);
        const isHeld = Boolean(snap?.held);

        const stateTag = isCueing ? 'cueing' : isHeld ? 'held' : 'auto';
        if (stateTag !== lastCueOrHoldState) {
          lastCueOrHoldState = stateTag;
          if (statusSubLabelRef.current) {
            statusSubLabelRef.current.textContent = isCueing
              ? 'CUEING DECK B...'
              : isHeld
                ? 'MASHUP LOCKED ∞'
                : 'LIVE DUAL-DECK MIX';
          }
        }

        // 1. 3D Dual-Sleeve Choreography + Final Center-Hero Glide Convergence (p = 0.78 -> 1.00)
        if (!reduceMotion) {
          const rawLand = isFullscreen && !isHeld && p > 0.78 ? (p - 0.78) / 0.22 : 0;
          const landC = Math.max(0, Math.min(1, rawLand));
          const land = landC * landC * (3 - 2 * landC); // smoothStep landing curve

          const scaleA = (1.02 - 0.17 * p) * (1 - 0.08 * land);
          const rotYA = p * 18;
          const shiftXA = isFullscreen ? p * 10 : 0;
          const opA = (1 - 0.34 * p) * (1 - 0.92 * land);
          if (coverARef.current) {
            coverARef.current.style.transform = `translate3d(${shiftXA.toFixed(1)}px,0,0) perspective(760px) rotateY(${rotYA.toFixed(2)}deg) scale(${scaleA.toFixed(3)})`;
            coverARef.current.style.opacity = opA.toFixed(3);
          }
          if (leftColRef.current && isFullscreen) {
            leftColRef.current.style.opacity = (1 - 0.95 * land).toFixed(3);
          }
          if (centerColRef.current && isFullscreen) {
            centerColRef.current.style.opacity = (1 - 0.96 * land).toFixed(3);
            centerColRef.current.style.transform = `scale(${(1 - 0.06 * land).toFixed(3)})`;
          }
          if (rightMetaRef.current && isFullscreen) {
            rightMetaRef.current.style.opacity = (1 - land).toFixed(3);
          }
          if (mistARef.current) {
            mistARef.current.style.opacity = (0.55 * p * (1 - land)).toFixed(3);
          }

          angleA = (angleA + dt * (128 - 52 * p)) % 360;
          angleB = (angleB + dt * (74 + 74 * p)) % 360;
          spinAnglesRef.current.a = angleA;
          spinAnglesRef.current.b = angleB;
          const vinylSlideA = isFullscreen ? 30 - 12 * p : 22 - 8 * p;
          // During final 22% landing, Vinyl B tucks smoothly into Sleeve B as Sleeve B glides to center!
          const vinylSlideB = isFullscreen
            ? -(18 + 16 * p) * (1 - land)
            : -(14 + 10 * p);

          if (vinylARef.current) {
            vinylARef.current.style.transform = `translate3d(${vinylSlideA.toFixed(1)}%, 0, 0) rotate(${angleA.toFixed(1)}deg)`;
            vinylARef.current.style.opacity = ((0.92 - 0.4 * p) * (1 - land)).toFixed(3);
          }
          if (vinylBRef.current) {
            const glideVinylX = isFullscreen && glideToCenterPx > 0 ? -land * glideToCenterPx : 0;
            vinylBRef.current.style.transform = `translate3d(calc(${vinylSlideB.toFixed(1)}% + ${glideVinylX.toFixed(1)}px), 0, 0) rotate(${angleB.toFixed(1)}deg)`;
            vinylBRef.current.style.opacity = ((0.52 + 0.48 * p) * (1 - land)).toFixed(3);
          }

          const baseScaleB = incomingEmergenceScale(p);
          const heroScaleB = isFullscreen ? baseScaleB + land * 0.19 : baseScaleB;
          const rotYB = -(1 - p) * 18 * (1 - land);
          const glideX =
            isFullscreen && glideToCenterPx > 0
              ? -land * glideToCenterPx - (1 - p) * 10 * (1 - land)
              : isFullscreen
                ? -(1 - p) * 10
                : 0;
          const glideY = isFullscreen ? land * 12 : 0;
          const opB = 0.7 + 0.3 * Math.min(1, p * 1.35);
          if (coverBRef.current) {
            coverBRef.current.style.transform = `translate3d(${glideX.toFixed(1)}px,${glideY.toFixed(1)}px,0) perspective(760px) rotateY(${rotYB.toFixed(2)}deg) scale(${heroScaleB.toFixed(3)})`;
            coverBRef.current.style.opacity = opB.toFixed(3);
          }
          if (badgePctBRef.current && isFullscreen) {
            badgePctBRef.current.style.opacity = (1 - land).toFixed(3);
          }
          if (haloBRef.current) {
            haloBRef.current.style.opacity = ((0.24 + 0.76 * p) * (1 - 0.55 * land)).toFixed(3);
          }
        }

        if (progressFillRef.current) {
          progressFillRef.current.style.transform = `scaleX(${p.toFixed(4)})`;
        }
        if (crossfaderFillRef.current) {
          crossfaderFillRef.current.style.transform = `scaleX(${p.toFixed(4)})`;
        }
        if (crossfaderThumbRef.current) {
          crossfaderThumbRef.current.style.left = `${(p * 100).toFixed(2)}%`;
        }

        // 2. Integer Crossfade Telemetry Update (only when % changes)
        const wA = Math.cos(p * (Math.PI / 2));
        const wB = Math.sin(p * (Math.PI / 2));
        const pctB = Math.round((wB / Math.max(0.001, wA + wB)) * 100);
        if (pctB !== lastPctB) {
          lastPctB = pctB;
          const pctA = 100 - pctB;
          if (badgePctARef.current) badgePctARef.current.textContent = `A • ${pctA}%`;
          if (badgePctBRef.current) badgePctBRef.current.textContent = `B • ${pctB}%`;
          if (centerPctARef.current) centerPctARef.current.textContent = `A ${pctA}%`;
          if (centerPctBRef.current) centerPctBRef.current.textContent = `B ${pctB}%`;
        }

        // 3. 60/120fps Sonic Pulse Rings + 5-Strand Silk-Aurora Waves + Bioluminescent Particles
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (canvas && ctx) {
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const w = canvas.clientWidth || 320;
          const h = canvas.clientHeight || (isFullscreen ? 196 : 84);
          const tw = Math.floor(w * dpr);
          const th = Math.floor(h * dpr);
          if (canvas.width !== tw || canvas.height !== th || w !== cachedW || h !== cachedH) {
            canvas.width = tw;
            canvas.height = th;
            cachedW = w;
            cachedH = h;
            strandGrad = null;
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const midX = w / 2;
          const midY = h / 2;
          if (!strandGrad) {
            strandGrad = ctx.createLinearGradient(0, 0, w, 0);
            strandGrad.addColorStop(0, rgbCss(curColorA, 0.92));
            strandGrad.addColorStop(0.5, 'rgba(255, 248, 232, 0.92)');
            strandGrad.addColorStop(1, rgbCss(curColorB, 0.96));
          }

          const fft = eng?.getFrequencyData();
          const bass = eng ? eng.getBassEnergy() : 0.36;

          // Soft vertically-feathered aura glow (zero rectangular edges!)
          ctx.save();
          ctx.globalAlpha = 0.68;
          const beamH = isFullscreen ? 56 : 26;
          ctx.drawImage(spriteA, 4, midY - beamH, w * 0.48, beamH * 2);
          ctx.drawImage(spriteB, w * 0.52 - 4, midY - beamH, w * 0.48, beamH * 2);
          ctx.restore();

          ctx.save();
          ctx.globalCompositeOperation = 'lighter';

          if (isFullscreen && !reduceMotion) {
            for (let rIdx = 0; rIdx < 3; rIdx++) {
              const ringPhase = (ts * 0.00055 + rIdx * 0.33) % 1;
              const radius = 22 + ringPhase * Math.min(w * 0.44, h * 0.48) * (0.85 + bass * 0.35);
              ctx.beginPath();
              ctx.arc(midX, midY, radius, 0, Math.PI * 2);
              ctx.strokeStyle =
                p < 0.5
                  ? rgbCss(curColorA, (1 - ringPhase) * 0.34)
                  : rgbCss(curColorB, (1 - ringPhase) * 0.38);
              ctx.lineWidth = 1.6;
              ctx.stroke();
            }
          }

          const strandCount = isFullscreen ? 5 : 4;
          const samples = isFullscreen ? 48 : 38;
          const maxAmp = (isFullscreen ? 34 : 14) * (0.46 + bass * 0.95);
          ctx.strokeStyle = strandGrad;

          for (let s = 0; s < strandCount; s++) {
            const sNorm = (s / (strandCount - 1)) * 2 - 1;
            const freq = 2.2 + s * 0.65;
            const speed = (0.0025 + s * 0.00068) * (s % 2 === 0 ? 1 : -1.14);
            ctx.beginPath();
            for (let i = 0; i <= samples; i++) {
              const u = i / samples;
              const x = u * w;
              const pinch = Math.sin(u * Math.PI);
              const fftBin = fft
                ? ((fft[Math.min(fft.length - 1, (i + s * 3) & 31)] ?? 74) / 255) * 0.52
                : 0.25;
              const wave = reduceMotion
                ? sNorm * 5 * pinch
                : (Math.sin(u * Math.PI * freq - ts * speed + s * 1.1) * (0.66 + fftBin) +
                    sNorm * 0.24) *
                  maxAmp *
                  pinch;
              const y = midY + wave;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.lineWidth = s === Math.floor(strandCount / 2) ? 2.5 : 1.3;
            ctx.globalAlpha = s === Math.floor(strandCount / 2) ? 0.9 : 0.46;
            ctx.stroke();
          }

          for (const pt of particles) {
            if (!reduceMotion) {
              pt.x = (pt.x + dt * pt.speed * (0.88 + bass * 0.9)) % 1;
            }
            const px = pt.x * w;
            const pinch = 0.28 + 0.72 * Math.sin(pt.x * Math.PI);
            const py =
              midY +
              pt.yOffset *
                (isFullscreen ? 42 : 16) *
                pinch *
                (reduceMotion ? 1 : 0.76 + 0.32 * Math.sin(ts * 0.0032 + pt.phase));

            const sprite = pt.x < 0.36 ? spriteA : pt.x > 0.64 ? spriteB : spriteMid;
            const d = pt.size;
            ctx.globalAlpha = Math.sin(pt.x * Math.PI) * 0.88;
            ctx.drawImage(sprite, px - d / 2, py - d / 2, d, d);
          }

          const crestX = 12 + p * Math.max(14, w - 24);
          const crestD = isFullscreen ? 58 : 34;
          ctx.globalAlpha = 0.92;
          ctx.drawImage(
            p < 0.4 ? spriteA : p > 0.6 ? spriteB : spriteMid,
            crestX - crestD / 2,
            midY - crestD / 2,
            crestD,
            crestD
          );

          ctx.restore();
        }

        if (!reduceMotion) {
          raf = requestAnimationFrame(tick);
        }
      };

      raf = requestAnimationFrame(tick);
      return () => {
        cancelAnimationFrame(raf);
        spinAnglesRef.current.a = angleA;
        spinAnglesRef.current.b = angleB;
      };
    }, [
      active,
      trackA?.id,
      trackB?.id,
      particles,
      reduceMotion,
      isFullscreen,
      reduceMotion ? colorsKey : 'motion',
    ]);

    const recipeTitle = recipe
      ? ALCHEMY_RECIPE_META[recipe]?.title ?? 'AuraMix Alchemy'
      : 'Velvet Ethereal Wash';

    const harmonic = useMemo(() => {
      if (!trackA || !trackB) return null;
      return getHarmonicCompatibility(trackA.camelotKey, trackB.camelotKey);
    }, [trackA?.camelotKey, trackB?.camelotKey]);

    const handleCrossfaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      draggingFaderRef.current = true;
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = Math.max(0.01, Math.min(0.99, (e.clientX - rect.left) / rect.width));
      useAuraStore.getState().setManualTransitionMix(ratio);
    };

    const handleTriggerFx = (fx: 'dub' | 'air' | 'velvet') => {
      useAuraStore.getState().triggerLiveTransitionFx(fx);
      setActiveFxPulse(fx);
      setTimeout(() => setActiveFxPulse((cur) => (cur === fx ? null : cur)), 950);
    };

    const harmonicBadgeText =
      harmonic?.label === 'Clash Risk'
        ? 'Velvet Harmonic Shield'
        : harmonic
          ? `${harmonic.label} • ${harmonic.score}%`
          : 'Harmonic Lock';

    if (isFullscreen) {
      return (
        <AnimatePresence>
          {active && renderTrackA && renderTrackB && (
            <motion.div
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              data-testid="dual-cover-fusion-fullscreen"
              className="w-full max-w-5xl mx-auto px-3 sm:px-6 py-2 relative select-none pointer-events-auto"
            >
              <div
                ref={portalShellRef}
                className="relative rounded-[34px] bg-black/42 backdrop-blur-xl border border-white/16 px-5 sm:px-9 py-5 sm:py-6 overflow-visible shadow-[0_32px_90px_-16px_rgba(0,0,0,0.88)]"
              >
                {/* Ambient Dual-Palette Spotlight Backwash */}
                <div
                  className="absolute inset-0 rounded-[34px] pointer-events-none opacity-65 overflow-hidden"
                  style={{
                    background: `radial-gradient(52% 95% at 14% 50%, ${rgbCss(
                      colorA,
                      0.42
                    )}, transparent 74%), radial-gradient(52% 95% at 86% 50%, ${rgbCss(
                      colorB,
                      0.46
                    )}, transparent 74%)`,
                  }}
                />

                {/* Top Live Progress Hairline Beam */}
                <div className="absolute inset-x-8 top-0 h-[2px] bg-white/10 overflow-hidden rounded-full">
                  <div
                    ref={progressFillRef}
                    className="h-full w-full origin-left"
                    style={{
                      transform: 'scaleX(0)',
                      background: `linear-gradient(90deg, ${rgbCss(colorA, 1)}, #FFF6D6, ${rgbCss(
                        colorB,
                        1
                      )})`,
                    }}
                  />
                </div>

                <div
                  ref={stageGridRef}
                  className="relative z-10 grid grid-cols-[auto_minmax(150px,1fr)_auto] items-center gap-4 sm:gap-7"
                >
                  {/* LEFT HERO: OUTGOING SONG A 1:1 AVATAR + SPINNING GROOVED VINYL */}
                  <div
                    ref={leftColRef}
                    style={{ willChange: 'opacity' }}
                    className="flex flex-col items-center text-center shrink-0"
                  >
                    <div className="relative pr-5 sm:pr-8">
                      <div
                        ref={vinylARef}
                        aria-hidden="true"
                        style={{
                          willChange: 'transform, opacity',
                          transform: 'translate3d(28%, 0, 0)',
                          background:
                            'radial-gradient(circle, #18181D 0%, #09090C 58%, #17171D 60%, #070709 100%)',
                        }}
                        className="absolute inset-y-2 right-1 sm:right-2 aspect-square rounded-full border border-white/15 shadow-2xl flex items-center justify-center pointer-events-none"
                      >
                        <div className="absolute inset-1 rounded-full aura-vinyl-sheen opacity-80" />
                        <div
                          className="w-11 h-11 sm:w-14 sm:h-14 rounded-full border-2 border-black/80 overflow-hidden shadow-inner flex items-center justify-center"
                          style={{ background: rgbCss(colorA, 0.85) }}
                        >
                          <img
                            src={renderTrackA.coverUrl}
                            alt=""
                            className="w-full h-full object-cover opacity-90"
                          />
                          <span className="w-2.5 h-2.5 rounded-full bg-black border border-white/40 absolute" />
                        </div>
                      </div>

                      <div
                        ref={coverARef}
                        data-testid="fusion-cover-a"
                        style={{
                          willChange: 'transform, opacity',
                          boxShadow: `0 22px 50px -12px ${rgbCss(
                            colorA,
                            0.65
                          )}, 0 0 0 1px rgba(255,255,255,0.22)`,
                        }}
                        className="relative w-32 h-32 sm:w-44 sm:h-44 lg:w-50 lg:h-50 aspect-square rounded-[22px] overflow-hidden bg-zinc-950 z-10"
                      >
                        <img
                          src={renderTrackA.coverUrl}
                          alt={renderTrackA.title}
                          decoding="async"
                          className="w-full h-full aspect-square object-cover block"
                        />
                        <div className="absolute inset-0 aura-vinyl-sheen pointer-events-none opacity-55" />
                        <div
                          ref={mistARef}
                          className="absolute inset-y-0 right-0 w-2/5 pointer-events-none opacity-0"
                          style={{
                            background: `linear-gradient(90deg, transparent, ${rgbCss(colorA, 0.72)})`,
                          }}
                        />
                        <span
                          ref={badgePctARef}
                          className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-black/75 backdrop-blur-md border border-white/20 text-[10px] font-mono-dsp font-bold text-white"
                        >
                          A • 100%
                        </span>
                      </div>
                    </div>

                    <div className="mt-2.5 max-w-[150px] sm:max-w-[200px]">
                      <div className="text-[10px] font-mono-dsp uppercase tracking-widest text-white/55">
                        Now Fading Out
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-white truncate mt-0.5">
                        {renderTrackA.title}
                      </div>
                      <div className="text-[11px] text-white/65 truncate">{renderTrackA.artist}</div>
                    </div>
                  </div>

                  {/* CENTER INTERACTIVE DJ FUSION CONSOLE + 60/120FPS SONIC PORTAL */}
                  <div
                    ref={centerColRef}
                    style={{ willChange: 'transform, opacity' }}
                    className="relative w-full h-44 sm:h-52 flex items-center justify-center"
                  >
                    <div className="absolute inset-0">
                      <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />
                    </div>

                    <div className="relative z-10 flex flex-col items-center gap-2 px-4 py-3 rounded-2xl bg-black/76 backdrop-blur-xl border border-white/18 shadow-2xl w-full max-w-[300px]">
                      {/* Live Status + Harmonic Match Pill */}
                      <div className="flex items-center justify-between gap-2 w-full text-[9.5px] font-mono-dsp uppercase tracking-wider">
                        <span
                          ref={statusSubLabelRef}
                          className={`font-bold ${held ? 'text-amber-300' : 'text-emerald-300'}`}
                        >
                          LIVE DUAL-DECK MIX
                        </span>
                        <span className="px-1.5 py-0.5 rounded-full bg-white/10 text-white/85 truncate">
                          {harmonicBadgeText}
                        </span>
                      </div>

                      {/* Recipe + Live Percentage */}
                      <div className="w-full flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1.5 text-xs font-display font-bold text-white truncate">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: rgbCss(colorB, 1) }} />
                          <span className="truncate">{recipeTitle}</span>
                        </div>

                        <div className="flex items-center gap-1.5 text-[10.5px] font-mono-dsp font-bold shrink-0">
                          <span ref={centerPctARef} style={{ color: rgbCss(colorA, 1) }}>
                            A 100%
                          </span>
                          <Disc3 className="w-3 h-3 text-white/65 animate-spin" style={{ animationDuration: '3s' }} />
                          <span ref={centerPctBRef} style={{ color: rgbCss(colorB, 1) }}>
                            B 0%
                          </span>
                        </div>
                      </div>

                      {/* Interactive Live Hardware Crossfader Bar (Drag/Click to Blend Live!) */}
                      <div
                        ref={crossfaderTrackRef}
                        data-testid="live-fusion-crossfader"
                        onPointerDown={handleCrossfaderPointerDown}
                        title="Drag or click to manually control Deck A ⇄ Deck B blend live"
                        className="relative w-full h-5 flex items-center cursor-ew-resize group touch-none"
                      >
                        <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden relative">
                          <div
                            ref={crossfaderFillRef}
                            className="h-full w-full origin-left"
                            style={{
                              transform: 'scaleX(0)',
                              background: `linear-gradient(90deg, ${rgbCss(colorA, 1)}, #FFF8E0, ${rgbCss(
                                colorB,
                                1
                              )})`,
                            }}
                          />
                        </div>
                        <span
                          ref={crossfaderThumbRef}
                          style={{ left: '0%' }}
                          className="absolute -translate-x-1/2 w-3.5 h-4 rounded-sm bg-white border border-black/50 shadow-[0_0_12px_rgba(255,255,255,0.9)] group-hover:scale-110 transition-transform"
                        />
                      </div>

                      {/* BPM & Camelot Bridge */}
                      <div className="hidden md:flex items-center gap-1.5 text-[10px] font-mono-dsp text-zinc-300">
                        <span>{Math.round(renderTrackA.bpm || 120)}</span>
                        <CamelotPill camelotKey={renderTrackA.camelotKey} compact />
                        <ArrowRight className="w-3 h-3 text-zinc-400 shrink-0" />
                        <span>{Math.round(renderTrackB.bpm || 120)}</span>
                        <CamelotPill camelotKey={renderTrackB.camelotKey} compact />
                      </div>

                      {/* Live Performance Action Buttons: Hold Mashup ∞ | Live FX | Drop Now ⚡ */}
                      <div className="w-full pt-1 border-t border-white/10 flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          data-testid="live-fusion-hold-btn"
                          onClick={() => useAuraStore.getState().toggleTransitionHold()}
                          title="Hold both songs together in a live 2-deck harmonic mashup"
                          className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 border transition ${
                            held
                              ? 'bg-amber-400 text-black border-amber-300 shadow'
                              : 'bg-white/[0.08] hover:bg-white/[0.16] border-white/12 text-white'
                          }`}
                        >
                          <InfinityIcon className="w-3 h-3" />
                          <span>{held ? 'Release' : 'Mashup'}</span>
                        </button>

                        <div className="hidden sm:flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleTriggerFx('dub')}
                            title="Throw Stereo Ping-Pong Dub Echo on Deck A"
                            className={`px-1.5 py-1 rounded-md text-[9.5px] font-semibold border transition ${
                              activeFxPulse === 'dub'
                                ? 'bg-sky-400/30 border-sky-300 text-sky-200'
                                : 'bg-white/[0.06] hover:bg-white/[0.14] border-white/10 text-zinc-300'
                            }`}
                          >
                            Dub
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTriggerFx('air')}
                            title="380Hz Air-Lift Bass Sweep on Deck A"
                            className={`px-1.5 py-1 rounded-md text-[9.5px] font-semibold border transition ${
                              activeFxPulse === 'air'
                                ? 'bg-emerald-400/30 border-emerald-300 text-emerald-200'
                                : 'bg-white/[0.06] hover:bg-white/[0.14] border-white/10 text-zinc-300'
                            }`}
                          >
                            <Wind className="w-2.5 h-2.5 inline mr-0.5" />
                            Air
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTriggerFx('velvet')}
                            title="Warm Velvet Reverb Wash on Deck A"
                            className={`px-1.5 py-1 rounded-md text-[9.5px] font-semibold border transition ${
                              activeFxPulse === 'velvet'
                                ? 'bg-purple-400/30 border-purple-300 text-purple-200'
                                : 'bg-white/[0.06] hover:bg-white/[0.14] border-white/10 text-zinc-300'
                            }`}
                          >
                            <Waves className="w-2.5 h-2.5 inline mr-0.5" />
                            Wash
                          </button>
                        </div>

                        <button
                          type="button"
                          data-testid="live-fusion-drop-btn"
                          onClick={() => useAuraStore.getState().completeTransitionNow()}
                          title="Complete drop into incoming song immediately"
                          className="px-2.5 py-1 rounded-lg bg-white text-black hover:bg-zinc-100 text-[10.5px] font-bold inline-flex items-center gap-1 transition shadow"
                        >
                          <Zap className="w-3 h-3 fill-black" />
                          <span>Drop</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* RIGHT HERO: INCOMING SONG B 1:1 AVATAR + SPINNING GROOVED VINYL */}
                  <div
                    ref={rightColRef}
                    className="flex flex-col items-center text-center shrink-0 z-30"
                  >
                    <div className="relative pl-5 sm:pl-8">
                      <div
                        ref={vinylBRef}
                        aria-hidden="true"
                        style={{
                          willChange: 'transform, opacity',
                          transform: 'translate3d(-28%, 0, 0)',
                          background:
                            'radial-gradient(circle, #18181D 0%, #09090C 58%, #17171D 60%, #070709 100%)',
                        }}
                        className="absolute inset-y-2 left-1 sm:left-2 aspect-square rounded-full border border-white/18 shadow-2xl flex items-center justify-center pointer-events-none"
                      >
                        <div className="absolute inset-1 rounded-full aura-vinyl-sheen opacity-85" />
                        <div
                          className="w-11 h-11 sm:w-14 sm:h-14 rounded-full border-2 border-black/80 overflow-hidden shadow-inner flex items-center justify-center"
                          style={{ background: rgbCss(colorB, 0.9) }}
                        >
                          <img
                            src={renderTrackB.coverUrl}
                            alt=""
                            className="w-full h-full object-cover opacity-95"
                          />
                          <span className="w-2.5 h-2.5 rounded-full bg-black border border-white/40 absolute" />
                        </div>
                      </div>

                      <div
                        ref={haloBRef}
                        className="absolute -inset-3 rounded-3xl pointer-events-none opacity-30"
                        style={{
                          willChange: 'opacity',
                          background: `radial-gradient(circle, ${rgbCss(colorB, 0.68)} 0%, transparent 72%)`,
                        }}
                      />

                      <div
                        ref={coverBRef}
                        data-testid="fusion-cover-b"
                        style={{
                          willChange: 'transform, opacity',
                          boxShadow: `0 24px 56px -10px ${rgbCss(
                            colorB,
                            0.72
                          )}, 0 0 0 1px rgba(255,255,255,0.28)`,
                        }}
                        className="relative w-32 h-32 sm:w-44 sm:h-44 lg:w-50 lg:h-50 aspect-square rounded-[22px] overflow-hidden bg-zinc-950 z-20"
                      >
                        <img
                          src={renderTrackB.coverUrl}
                          alt={renderTrackB.title}
                          decoding="async"
                          className="w-full h-full aspect-square object-cover block"
                        />
                        <div className="absolute inset-0 aura-vinyl-sheen pointer-events-none opacity-60" />
                        <span
                          ref={badgePctBRef}
                          className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/80 backdrop-blur-md border border-white/25 text-[10px] font-mono-dsp font-bold"
                          style={{ color: rgbCss(colorB, 1) }}
                        >
                          B • 0%
                        </span>
                      </div>
                    </div>

                    <div ref={rightMetaRef} className="mt-2.5 max-w-[150px] sm:max-w-[200px]">
                      <div
                        className="text-[10px] font-mono-dsp uppercase tracking-widest font-bold"
                        style={{ color: rgbCss(colorB, 0.95) }}
                      >
                        Mixing In Now
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-white truncate mt-0.5">
                        {renderTrackB.title}
                      </div>
                      <div className="text-[11px] text-white/75 truncate">{renderTrackB.artist}</div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      );
    }

    // Interactive Desktop Dock Fusion Portal (rising above the centered floating pill player bar!)
    return (
      <AnimatePresence>
        {active && trackA && trackB && (
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            data-testid="dual-cover-fusion-portal"
            className="absolute bottom-[calc(100%+10px)] left-1/2 -translate-x-1/2 z-40 w-[min(700px,calc(100vw-24px))] rounded-[24px] bg-[#111116]/95 backdrop-blur-2xl border border-white/15 px-4 py-2.5 overflow-hidden select-none pointer-events-auto shadow-[0_24px_60px_-10px_rgba(0,0,0,0.94)]"
          >
            <div
              className="absolute inset-0 pointer-events-none opacity-45"
              style={{
                background: `radial-gradient(55% 100% at 12% 50%, ${rgbCss(
                  colorA,
                  0.32
                )}, transparent 72%), radial-gradient(55% 100% at 88% 50%, ${rgbCss(
                  colorB,
                  0.36
                )}, transparent 72%)`,
              }}
            />

            {/* Top Live Progress Hairline */}
            <div className="absolute inset-x-5 top-0 h-[2px] bg-white/10 overflow-hidden rounded-full pointer-events-none">
              <div
                ref={progressFillRef}
                className="h-full w-full origin-left"
                style={{
                  transform: 'scaleX(0)',
                  background: `linear-gradient(90deg, ${rgbCss(colorA, 1)}, #FFF6D6, ${rgbCss(
                    colorB,
                    1
                  )})`,
                }}
              />
            </div>

            <div className="relative z-10 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
              {/* Left Avatar A + Mini Spinning Vinyl */}
              <div className="flex items-center gap-2.5 shrink-0">
                <div className="relative pr-3">
                  <div
                    ref={vinylARef}
                    aria-hidden="true"
                    style={{
                      willChange: 'transform, opacity',
                      background: 'radial-gradient(circle, #1E1E24 0%, #09090C 65%, #16161C 100%)',
                    }}
                    className="absolute inset-y-1 right-0 aspect-square rounded-full border border-white/15 pointer-events-none"
                  />
                  <div
                    ref={coverARef}
                    data-testid="fusion-cover-a"
                    style={{
                      willChange: 'transform, opacity',
                      boxShadow: `0 10px 24px -6px ${rgbCss(colorA, 0.55)}`,
                    }}
                    className="relative w-14 h-14 aspect-square rounded-xl overflow-hidden bg-zinc-950 border border-white/20 z-10"
                  >
                    <img
                      src={trackA.coverUrl}
                      alt={trackA.title}
                      decoding="async"
                      className="w-full h-full aspect-square object-cover block"
                    />
                    <span
                      ref={badgePctARef}
                      className="absolute top-1 left-1 px-1 py-[1px] rounded bg-black/75 text-[8.5px] font-mono-dsp font-bold text-white"
                    >
                      A • 100%
                    </span>
                  </div>
                </div>

                <div className="hidden sm:block max-w-[112px] min-w-0">
                  <div className="text-[9px] font-mono-dsp uppercase text-zinc-400">From</div>
                  <div className="text-xs font-semibold text-white/90 truncate">{trackA.title}</div>
                  <div className="text-[10px] text-zinc-400 truncate">{trackA.artist}</div>
                </div>
              </div>

              {/* Center Interactive Live Conduit + Hardware Fader + Mashup/Drop Controls */}
              <div className="relative w-full min-w-[130px] h-[76px] flex items-center justify-center">
                <div className="absolute inset-0">
                  <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />
                </div>

                <div className="relative z-10 flex flex-col items-center gap-1 px-3 py-1.5 rounded-xl bg-[#0A0A0E]/90 border border-white/14 shadow-lg w-full max-w-[260px]">
                  <div className="w-full flex items-center justify-between gap-1.5">
                    <div className="inline-flex items-center gap-1 text-[10px] font-display font-bold text-white truncate">
                      <Sparkles className="w-3 h-3 shrink-0" style={{ color: rgbCss(colorB, 1) }} />
                      <span className="truncate">{recipeTitle}</span>
                    </div>
                    <div className="flex items-center gap-1 text-[9.5px] font-mono-dsp font-bold shrink-0">
                      <span ref={centerPctARef} style={{ color: rgbCss(colorA, 1) }}>
                        A 100%
                      </span>
                      <span className="text-zinc-500">⇄</span>
                      <span ref={centerPctBRef} style={{ color: rgbCss(colorB, 1) }}>
                        B 0%
                      </span>
                    </div>
                  </div>

                  {/* Interactive Crossfader Drag Bar */}
                  <div
                    ref={crossfaderTrackRef}
                    data-testid="live-fusion-crossfader"
                    onPointerDown={handleCrossfaderPointerDown}
                    title="Drag to manually scrub crossfade between Song A and Song B"
                    className="relative w-full h-3.5 flex items-center cursor-ew-resize group touch-none"
                  >
                    <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden">
                      <div
                        ref={crossfaderFillRef}
                        className="h-full w-full origin-left"
                        style={{
                          transform: 'scaleX(0)',
                          background: `linear-gradient(90deg, ${rgbCss(colorA, 1)}, #FFF6D6, ${rgbCss(
                            colorB,
                            1
                          )})`,
                        }}
                      />
                    </div>
                    <span
                      ref={crossfaderThumbRef}
                      style={{ left: '0%' }}
                      className="absolute -translate-x-1/2 w-2.5 h-3 rounded-sm bg-white shadow group-hover:scale-110 transition-transform"
                    />
                  </div>

                  {/* Quick Live Controls: Mashup Hold | Dub | Air | Drop Now */}
                  <div className="w-full flex items-center justify-between gap-1">
                    <button
                      type="button"
                      data-testid="live-fusion-hold-btn"
                      onClick={() => useAuraStore.getState().toggleTransitionHold()}
                      title="Hold Dual-Deck Mashup"
                      className={`px-2 py-0.5 rounded-md text-[9.5px] font-bold inline-flex items-center gap-1 border transition ${
                        held
                          ? 'bg-amber-400 text-black border-amber-300'
                          : 'bg-white/[0.07] hover:bg-white/[0.15] border-white/10 text-zinc-200'
                      }`}
                    >
                      <InfinityIcon className="w-2.5 h-2.5" />
                      <span>{held ? 'Release' : 'Mashup'}</span>
                    </button>

                    <div className="hidden sm:flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleTriggerFx('dub')}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-semibold transition ${
                          activeFxPulse === 'dub'
                            ? 'bg-sky-400/30 text-sky-200'
                            : 'bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300'
                        }`}
                      >
                        Dub
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTriggerFx('air')}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-semibold transition ${
                          activeFxPulse === 'air'
                            ? 'bg-emerald-400/30 text-emerald-200'
                            : 'bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300'
                        }`}
                      >
                        Air
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTriggerFx('velvet')}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-semibold transition ${
                          activeFxPulse === 'velvet'
                            ? 'bg-purple-400/30 text-purple-200'
                            : 'bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300'
                        }`}
                      >
                        Wash
                      </button>
                    </div>

                    <button
                      type="button"
                      data-testid="live-fusion-drop-btn"
                      onClick={() => useAuraStore.getState().completeTransitionNow()}
                      title="Drop immediately into incoming song"
                      className="px-2 py-0.5 rounded-md bg-white text-black hover:bg-zinc-200 text-[9.5px] font-bold inline-flex items-center gap-0.5 transition"
                    >
                      <Zap className="w-2.5 h-2.5 fill-black" />
                      <span>Drop</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Right Avatar B + Mini Spinning Vinyl */}
              <div className="flex items-center justify-end gap-2.5 shrink-0">
                <div className="hidden sm:block max-w-[112px] min-w-0 text-right">
                  <div
                    className="text-[9px] font-mono-dsp uppercase font-bold"
                    style={{ color: rgbCss(colorB, 0.95) }}
                  >
                    Mixing To
                  </div>
                  <div className="text-xs font-bold text-white truncate">{trackB.title}</div>
                  <div className="text-[10px] text-zinc-300 truncate">{trackB.artist}</div>
                </div>

                <div className="relative pl-3">
                  <div
                    ref={vinylBRef}
                    aria-hidden="true"
                    style={{
                      willChange: 'transform, opacity',
                      background: 'radial-gradient(circle, #1E1E24 0%, #09090C 65%, #16161C 100%)',
                    }}
                    className="absolute inset-y-1 left-0 aspect-square rounded-full border border-white/15 pointer-events-none"
                  />
                  <div
                    ref={haloBRef}
                    className="absolute -inset-1.5 rounded-2xl pointer-events-none opacity-25"
                    style={{
                      willChange: 'opacity',
                      background: `radial-gradient(circle, ${rgbCss(colorB, 0.6)} 0%, transparent 72%)`,
                    }}
                  />
                  <div
                    ref={coverBRef}
                    data-testid="fusion-cover-b"
                    style={{
                      willChange: 'transform, opacity',
                      boxShadow: `0 12px 26px -6px ${rgbCss(colorB, 0.6)}`,
                    }}
                    className="relative w-14 h-14 aspect-square rounded-xl overflow-hidden bg-zinc-950 border border-white/25 z-10"
                  >
                    <img
                      src={trackB.coverUrl}
                      alt={trackB.title}
                      decoding="async"
                      className="w-full h-full aspect-square object-cover block"
                    />
                    <span
                      ref={badgePctBRef}
                      className="absolute top-1 right-1 px-1 py-[1px] rounded bg-black/80 text-[8.5px] font-mono-dsp font-bold"
                      style={{ color: rgbCss(colorB, 1) }}
                    >
                      B • 0%
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }
);
