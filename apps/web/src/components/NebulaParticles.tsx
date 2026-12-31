import React, { useEffect, useRef } from 'react';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { useAuraStore } from '../store/useAuraStore';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  colorIdx: number;
  phase: number;
  speed: number;
  depth: number;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  len: number;
}

function parseRgbVar(raw: string | null, fallback: [number, number, number]): [number, number, number] {
  if (!raw) return fallback;
  const parts = raw.split(',').map((v) => Number.parseInt(v.trim(), 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return [parts[0]!, parts[1]!, parts[2]!];
  }
  return fallback;
}

const QUALITY_LIMITS: Record<'low' | 'medium' | 'high', { count: number; dpr: number }> = {
  low: { count: 26, dpr: 1 },
  medium: { count: 64, dpr: 1 },
  high: { count: 104, dpr: 2 },
};

/**
 * Music-reactive nebula particle field.
 *
 * Performance: particle glow is painted once to an offscreen sprite per
 * color/depth bucket, then drawn with drawImage each frame instead of
 * allocating createRadialGradient per particle per frame (the old hotspot).
 * rAF pauses when the tab is hidden, and particle count/DPR scale with the
 * nebulaQuality store setting.
 */
export const NebulaParticles: React.FC<{
  active: boolean;
  enabled: boolean;
  reduceMotion: boolean;
  quality: 'low' | 'medium' | 'high';
  className?: string;
}> = React.memo(({ active, enabled, reduceMotion, quality = 'high', className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active || !enabled) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const limits = QUALITY_LIMITS[quality];
    let width = 0;
    let height = 0;
    let dpr = 1;
    const particles: Particle[] = [];
    const meteors: Meteor[] = [];

    const colors: Array<[number, number, number]> = [
      [255, 255, 255],
      [96, 165, 250],
      [244, 114, 182],
    ];

    const readThemeColors = () => {
      const styles = getComputedStyle(document.documentElement);
      colors[0] = parseRgbVar(styles.getPropertyValue('--aura-accent-rgb'), [255, 255, 255]);
      colors[1] = parseRgbVar(styles.getPropertyValue('--aura-accent-2-rgb'), [96, 165, 250]);
      colors[2] = parseRgbVar(styles.getPropertyValue('--aura-accent-3-rgb'), [244, 114, 182]);
    };
    readThemeColors();

    // Offscreen glow sprites: one per (color, size-bucket). Painted once,
    // blitted every frame via drawImage — no per-particle gradient allocation.
    const spriteCache = new Map<string, HTMLCanvasElement>();
    const makeSprite = (key: string, color: [number, number, number], size: number) => {
      const existing = spriteCache.get(key);
      if (existing) return existing;
      const rad = Math.ceil(size * 3.4);
      const off = document.createElement('canvas');
      const s = Math.max(1, Math.round((window.devicePixelRatio || 1) * 1));
      const d = rad * 2;
      off.width = d * s;
      off.height = d * s;
      const c = off.getContext('2d')!;
      c.scale(s, s);
      const grad = c.createRadialGradient(rad, rad, 0, rad, rad, rad * 3.4);
      grad.addColorStop(0, `rgba(${color[0]}, ${color[1]}, ${color[2]}, 1)`);
      grad.addColorStop(0.35, `rgba(${color[0]}, ${color[1]}, ${color[2]}, 0.42)`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = grad;
      c.beginPath();
      c.arc(rad, rad, rad * 3.4, 0, Math.PI * 2);
      c.fill();
      spriteCache.set(key, off);
      return off;
    };

    const seedParticles = () => {
      particles.length = 0;
      const area = Math.max(1, width * height);
      const count = Math.min(limits.count, Math.max(14, Math.round(area / 22000)));
      for (let i = 0; i < count; i++) {
        const depth = 0.35 + Math.random() * 0.65;
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.16 * depth,
          vy: -(0.05 + Math.random() * 0.22) * depth,
          size: (0.9 + Math.random() * 2.6) * depth,
          colorIdx: i % 3,
          phase: Math.random() * Math.PI * 2,
          speed: 0.4 + Math.random() * 1.4,
          depth,
        });
      }
    };

    const resize = () => {
      dpr = limits.dpr === 2 ? Math.min(2, window.devicePixelRatio || 1) : 1;
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      spriteCache.clear();
      seedParticles();
    };
    resize();

    const drawStatic = () => {
      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';
      for (const p of particles) {
        const [r, g, b] = colors[p.colorIdx]!;
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${0.22 + p.depth * 0.34})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.75, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    };

    if (reduceMotion) {
      drawStatic();
      const ro = new ResizeObserver(() => {
        resize();
        drawStatic();
      });
      ro.observe(canvas);
      return () => ro.disconnect();
    }

    let raf = 0;
    let last = performance.now();
    let bass = 0;
    let mid = 0;
    let treble = 0;
    let beatKick = 0;
    let lastKickAt = 0;
    let nextMeteorAt = performance.now() + 2200 + Math.random() * 3000;
    let colorTimer = 0;
    let playing = useAuraStore.getState().isPlaying;
    const unsub = useAuraStore.subscribe((state, prev) => {
      if (state.isPlaying !== prev.isPlaying) playing = state.isPlaying;
      if (state.nebulaEffectsOn !== prev.nebulaEffectsOn && !state.nebulaEffectsOn) {
        // Effects disabled externally: stop loop on next frame via unmount handled by parent
      }
    });

    const render = (now: number) => {
      raf = requestAnimationFrame(render);
      if (document.hidden) {
        last = now;
        return;
      }
      const dt = Math.min(50, now - last) / 16.666;
      last = now;
      const t = now / 1000;

      if (now - colorTimer > 900) {
        colorTimer = now;
        readThemeColors();
      }

      const engine = getGlobalAudioEngine();
      if (engine && playing) {
        const freq = engine.getFrequencyData();
        let low = 0;
        let m = 0;
        let hi = 0;
        const lowN = Math.min(7, freq.length);
        for (let i = 0; i < lowN; i++) low += freq[i] ?? 0;
        low = lowN ? low / lowN / 255 : 0;
        const midStart = Math.min(lowN, freq.length);
        const midEnd = Math.min(24, freq.length);
        for (let i = midStart; i < midEnd; i++) m += freq[i] ?? 0;
        m = midEnd > midStart ? m / (midEnd - midStart) / 255 : 0;
        const hiEnd = Math.min(56, freq.length);
        for (let i = midEnd; i < hiEnd; i++) hi += freq[i] ?? 0;
        hi = hiEnd > midEnd ? hi / (hiEnd - midEnd) / 255 : 0;
        bass += (low - bass) * (low > bass ? 0.5 : 0.12);
        mid += (m - mid) * 0.25;
        treble += (hi - treble) * 0.3;
        if (low > 0.62 && now - lastKickAt > 240) {
          lastKickAt = now;
          beatKick = Math.min(1, 0.55 + low * 0.6);
          const cx = width / 2;
          const cy = height / 2;
          for (const p of particles) {
            const dx = p.x - cx;
            const dy = p.y - cy;
            const d = Math.max(1, Math.hypot(dx, dy));
            const push = (0.9 + low * 3.2) * p.depth;
            p.vx += (dx / d) * push * 0.09;
            p.vy += (dy / d) * push * 0.09;
          }
        }
      } else {
        bass *= 0.94;
        mid *= 0.94;
        treble *= 0.94;
      }
      beatKick *= 0.9;

      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';

      for (const p of particles) {
        p.x += (p.vx + Math.sin(t * 0.35 + p.phase) * 0.08) * dt + (p.vx * bass * 0.9) * dt;
        p.y += (p.vy - bass * 0.35 * p.depth) * dt;
        p.vx *= 0.985;
        p.vy += (p.vy < -0.02 ? 0.0006 : 0) * dt;
        if (p.x < -10) p.x = width + 10;
        if (p.x > width + 10) p.x = -10;
        if (p.y < -10) {
          p.y = height + 10;
          p.x = Math.random() * width;
        }
        if (p.y > height + 10) p.y = -10;

        const [r, g, b] = colors[p.colorIdx]!;
        const twinkle = 0.5 + 0.5 * Math.sin(t * p.speed + p.phase);
        const alpha = Math.min(0.92, (0.16 + p.depth * 0.34) * (0.45 + twinkle * 0.75) + bass * 0.22);
        const radius = p.size * (1 + beatKick * 0.55 + treble * 0.3);
        const spriteKey = `${p.colorIdx}-${Math.round(radius)}`;
        const sprite = makeSprite(spriteKey, [r, g, b], radius);
        const drawW = (radius * 3.4 * 2) / dpr;
        const drawX = p.x - drawW / 2;
        const drawY = p.y - drawW / 2;
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprite, 0, 0, sprite.width, sprite.height, drawX, drawY, drawW, drawW);
        ctx.globalAlpha = 1;
      }

      // Shooting star meteors
      if (now > nextMeteorAt) {
        nextMeteorAt = now + 3200 + Math.random() * 4800;
        const fromLeft = Math.random() > 0.5;
        const speed = 9 + Math.random() * 5;
        meteors.push({
          x: fromLeft ? -40 : width + 40,
          y: Math.random() * height * 0.5,
          vx: (fromLeft ? 1 : -1) * speed,
          vy: speed * (0.36 + Math.random() * 0.2),
          life: 0,
          maxLife: 70 + Math.random() * 30,
          len: 110 + Math.random() * 100,
        });
      }
      for (let i = meteors.length - 1; i >= 0; i--) {
        const mt = meteors[i]!;
        mt.x += mt.vx * dt;
        mt.y += mt.vy * dt;
        mt.life += dt;
        const fade = Math.max(0, 1 - mt.life / mt.maxLife);
        const mag = Math.hypot(mt.vx, mt.vy) || 1;
        const tailX = mt.x - (mt.vx / mag) * mt.len;
        const tailY = mt.y - (mt.vy / mag) * mt.len;
        const [r, g, b] = colors[0]!;
        const lineGrad = ctx.createLinearGradient(mt.x, mt.y, tailX, tailY);
        lineGrad.addColorStop(0, `rgba(255, 255, 255, ${0.85 * fade})`);
        lineGrad.addColorStop(0.25, `rgba(${r}, ${g}, ${b}, ${0.55 * fade})`);
        lineGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.strokeStyle = lineGrad;
        ctx.lineWidth = 2.2 * fade + 0.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(mt.x, mt.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();
        if (mt.life >= mt.maxLife || mt.x < -160 || mt.x > width + 160 || mt.y > height + 160) {
          meteors.splice(i, 1);
        }
      }

      ctx.globalCompositeOperation = 'source-over';
    };

    const ro = new ResizeObserver(() => resize());
    ro.observe(canvas);
    raf = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      unsub();
    };
  }, [active, enabled, reduceMotion, quality]);

  if (!active || !enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    />
  );
});
