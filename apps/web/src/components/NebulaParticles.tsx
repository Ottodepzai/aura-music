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

function parseRgbVar(raw: string, fallback: [number, number, number]): [number, number, number] {
  const parts = raw.split(',').map((v) => Number.parseInt(v.trim(), 10));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return [parts[0]!, parts[1]!, parts[2]!];
  }
  return fallback;
}

/**
 * Music-reactive nebula particle field:
 * drifting glowing stardust, bass-driven radial pushes, shooting-star trails,
 * colored live from the active AuraMix theme.
 */
export const NebulaParticles: React.FC<{
  active: boolean;
  enabled: boolean;
  reduceMotion: boolean;
  className?: string;
}> = React.memo(({ active, enabled, reduceMotion, className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !active || !enabled) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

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
      colors[0] = parseRgbVar(styles.getPropertyValue('--aura-accent-rgb'), [255, 220, 180]);
      colors[1] = parseRgbVar(styles.getPropertyValue('--aura-accent-2-rgb'), [96, 165, 250]);
      colors[2] = parseRgbVar(styles.getPropertyValue('--aura-accent-3-rgb'), [244, 114, 182]);
    };
    readThemeColors();

    const seedParticles = () => {
      particles.length = 0;
      const area = Math.max(1, width * height);
      const count = Math.max(46, Math.min(130, Math.round(area / 19000)));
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
      dpr = Math.min(2, window.devicePixelRatio || 1);
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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
          for (const p of particles) {
            const cx = width / 2;
            const cy = height / 2;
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
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, radius * 3.4);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha})`);
        grad.addColorStop(0.35, `rgba(${r}, ${g}, ${b}, ${alpha * 0.42})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius * 3.4, 0, Math.PI * 2);
        ctx.fill();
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
  }, [active, enabled, reduceMotion]);

  if (!active || !enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    />
  );
});
