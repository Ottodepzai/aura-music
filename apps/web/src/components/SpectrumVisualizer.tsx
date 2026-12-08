import React, { useEffect, useRef } from 'react';
import { getGlobalAudioEngine } from '../audio/engineSingleton';

export const SpectrumVisualizer: React.FC<{
  active: boolean;
  bars?: number;
  width?: number;
  height?: number;
  className?: string;
}> = React.memo(({ active, bars = 14, width = 46, height = 18, className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const smoothed = new Float32Array(bars);
    let raf = 0;

    const drawStaticIdle = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const gap = 1.6 * dpr;
      const barW = Math.max(1.5 * dpr, (canvas.width - gap * (bars - 1)) / bars);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      for (let i = 0; i < bars; i++) {
        const h = 2.5 * dpr;
        const x = i * (barW + gap);
        const y = canvas.height - h;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, h, 1.5 * dpr);
        ctx.fill();
      }
    };

    if (!active) {
      drawStaticIdle();
      return;
    }

    const accentColor =
      getComputedStyle(document.documentElement).getPropertyValue('--aura-accent').trim() ||
      '#E2B256';

    const render = () => {
      raf = requestAnimationFrame(render);
      if (document.hidden) return;
      const eng = getGlobalAudioEngine();
      const freq = eng?.getFrequencyData();
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const gap = 1.6 * dpr;
      const barW = Math.max(1.5 * dpr, (canvas.width - gap * (bars - 1)) / bars);
      ctx.fillStyle = accentColor;

      for (let i = 0; i < bars; i++) {
        // Logarithmic bin mapping across 0..46 (sub-bass -> airy highs)
        const binIdx = Math.min(
          (freq?.length ?? 64) - 1,
          Math.floor(Math.pow(i / Math.max(1, bars - 1), 1.45) * 44)
        );
        const raw = freq ? (freq[binIdx] ?? 0) / 255 : 0;
        const prev = smoothed[i] ?? 0;
        const next = raw > prev ? prev + (raw - prev) * 0.42 : prev * 0.86;
        smoothed[i] = next;

        const barH = Math.max(2.4 * dpr, next * (canvas.height - 1.5 * dpr));
        const x = i * (barW + gap);
        const y = canvas.height - barH;
        ctx.globalAlpha = 0.45 + next * 0.55;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 1.5 * dpr);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [active, bars, width, height]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: `${width}px`, height: `${height}px` }}
      className={`shrink-0 pointer-events-none ${className}`}
      aria-hidden="true"
    />
  );
});
