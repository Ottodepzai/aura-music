import React, { memo, useEffect, useRef } from 'react';
import { getGlobalAudioEngine } from '../audio/engineSingleton';

type NebulaQuality = 'low' | 'medium' | 'high';

interface NebulaParticlesProps {
  active: boolean;
  enabled: boolean;
  reduceMotion: boolean;
  quality: NebulaQuality;
  /** Changes whenever the theme changes so cached sprites are rebuilt. */
  themeKey?: string;
  className?: string;
}

const QUALITY_LIMITS: Record<NebulaQuality, { count: number; dpr: number; intervalMs: number }> = {
  low: { count: 14, dpr: 1, intervalMs: 42 },
  medium: { count: 32, dpr: 1.25, intervalMs: 33 },
  high: { count: 56, dpr: 1.5, intervalMs: 33 },
};

interface Star {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  twinkleSpeed: number;
  phase: number;
  driftX: number;
  driftY: number;
  colorIndex: number;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseRgbVar(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!raw) return fallback;
  const parts = raw.split(/[\s,]+/).filter(Boolean);
  if (parts.length >= 3) return `${parts[0]}, ${parts[1]}, ${parts[2]}`;
  return raw;
}

function makeGlowSprite(rgb: string): HTMLCanvasElement {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${rgb}, 1)`);
  grad.addColorStop(0.28, `rgba(${rgb}, 0.55)`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function makeMeteorSprite(): HTMLCanvasElement {
  const w = 192;
  const h = 16;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.72, 'rgba(214,226,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.42);
  ctx.lineTo(w - 6, h / 2);
  ctx.lineTo(0, h * 0.58);
  ctx.closePath();
  ctx.fill();
  return canvas;
}

export const NebulaParticles = memo(function NebulaParticles({
  active,
  enabled,
  reduceMotion,
  quality,
  themeKey,
  className,
}: NebulaParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active || !enabled) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const limits = QUALITY_LIMITS[quality] ?? QUALITY_LIMITS.medium;
    const rand = mulberry32(90210 + limits.count);

    const rgbA = parseRgbVar('--aura-accent-rgb', '139, 92, 246');
    const rgbB = parseRgbVar('--aura-accent-2-rgb', '56, 189, 248');
    const rgbC = parseRgbVar('--aura-accent-3-rgb', '236, 72, 153');
    const sprites = [makeGlowSprite(rgbA), makeGlowSprite(rgbB), makeGlowSprite(rgbC)];
    const meteorSprite = makeMeteorSprite();

    let width = 0;
    let height = 0;
    let stars: Star[] = [];
    let meteors: Meteor[] = [];
    let nextMeteorAt = 2800 + rand() * 4000;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(limits.dpr, window.devicePixelRatio || 1);
      width = w;
      height = h;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const seedRand = mulberry32(4242 + w * 7 + h);
      stars = Array.from({ length: limits.count }, () => ({
        x: seedRand() * w,
        y: seedRand() * h,
        radius: 1.1 + seedRand() * 2.8,
        alpha: 0.25 + seedRand() * 0.55,
        twinkleSpeed: 0.4 + seedRand() * 1.1,
        phase: seedRand() * Math.PI * 2,
        driftX: (seedRand() - 0.5) * 2.6,
        driftY: -0.25 - seedRand() * 0.9,
        colorIndex: Math.floor(seedRand() * 3),
      }));
    };

    const drawFrame = (now: number, dt: number, bass: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';
      const kick = 1 + bass * 0.35;
      for (const star of stars) {
        star.x += star.driftX * dt * 0.06;
        star.y += star.driftY * dt * 0.06;
        if (star.x < -8) star.x = width + 8;
        else if (star.x > width + 8) star.x = -8;
        if (star.y < -8) star.y = height + 8;
        else if (star.y > height + 8) star.y = -8;
        const twinkle = 0.62 + 0.38 * Math.sin(now * 0.001 * star.twinkleSpeed + star.phase);
        const size = star.radius * 3.4 * kick;
        ctx.globalAlpha = Math.min(1, star.alpha * twinkle);
        const sprite = sprites[star.colorIndex] ?? sprites[0];
        if (sprite) ctx.drawImage(sprite, star.x - size / 2, star.y - size / 2, size, size);
      }

      if (now >= nextMeteorAt && meteors.length < 2) {
        nextMeteorAt = now + 4200 + Math.random() * 5200;
        const fromLeft = Math.random() > 0.5;
        const startX = fromLeft ? width * (0.1 + Math.random() * 0.35) : width * (0.55 + Math.random() * 0.35);
        const startY = height * (0.06 + Math.random() * 0.22);
        const speed = 520 + Math.random() * 240;
        const angle = fromLeft ? 0.42 : Math.PI - 0.42;
        meteors.push({
          x: startX,
          y: startY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed * 0.55,
          life: 0,
          maxLife: 0.85 + Math.random() * 0.25,
          size: 0.55 + Math.random() * 0.35,
        });
      }

      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        if (!m) continue;
        m.life += dt;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        const t = m.life / m.maxLife;
        if (t >= 1) {
          meteors.splice(i, 1);
          continue;
        }
        const alpha = Math.sin(Math.min(1, t) * Math.PI);
        const w = 168 * m.size;
        const h = 10 * m.size;
        ctx.save();
        ctx.globalAlpha = alpha * 0.85;
        ctx.translate(m.x, m.y);
        ctx.rotate(Math.atan2(m.vy, m.vx));
        ctx.drawImage(meteorSprite, -w, -h / 2, w, h);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    if (reduceMotion) {
      drawFrame(0, 0, 0);
      return () => observer.disconnect();
    }

    let frame = 0;
    let lastPaint = 0;
    let lastFrameTime = performance.now();
    let bass = 0;

    function loop(now: number) {
      frame = 0;
      if (document.hidden) return;
      if (now - lastPaint < limits.intervalMs) {
        frame = requestAnimationFrame(loop);
        return;
      }
      const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
      lastFrameTime = now;
      lastPaint = now;
      const engine = getGlobalAudioEngine();
      if (engine) {
        const freq = engine.getFrequencyData();
        let low = 0;
        const n = Math.min(5, freq.length);
        for (let i = 0; i < n; i++) low += freq[i] ?? 0;
        low = n ? low / n / 255 : 0;
        bass += (low - bass) * (low > bass ? 0.4 : 0.08);
      }
      drawFrame(now, dt, bass);
      frame = requestAnimationFrame(loop);
    }

    const schedule = () => {
      if (!frame && !document.hidden) {
        lastFrameTime = performance.now();
        frame = requestAnimationFrame(loop);
      }
    };
    const onVisibility = () => {
      if (!document.hidden) schedule();
    };

    document.addEventListener('visibilitychange', onVisibility);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active, enabled, reduceMotion, quality, themeKey]);

  if (!active || !enabled) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={className}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  );
});
