import type { Track } from '@auramix/shared';
import type { RgbVec3 } from './colorExtractor';

function rgbCss(c: RgbVec3, alpha = 1): string {
  return `rgba(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)}, ${alpha})`;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates and downloads a stylish 1080x1350 PNG Share Lyric Card.
 */
export async function exportShareLyricCard(
  track: Track,
  selectedLines: string[],
  palette: [RgbVec3, RgbVec3, RgbVec3, RgbVec3]
): Promise<void> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Gradient Mesh Background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, rgbCss(palette[0]));
  bg.addColorStop(0.5, '#0c0c10');
  bg.addColorStop(1, rgbCss(palette[2]));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.8, height * 0.2, 40, width * 0.8, height * 0.2, 620);
  glow.addColorStop(0, rgbCss(palette[1], 0.65));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Inner Frosted Card Frame
  ctx.fillStyle = 'rgba(14, 14, 18, 0.68)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(68, 68, width - 136, height - 136, 44);
  ctx.fill();
  ctx.stroke();

  // Draw Album Cover
  await new Promise<void>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(128, 128, 148, 148, 24);
      ctx.clip();
      ctx.drawImage(img, 128, 128, 148, 148);
      ctx.restore();
      resolve();
    };
    img.onerror = () => resolve();
    img.src = /^https?:\/\//i.test(track.coverUrl)
      ? `/api/cover?url=${encodeURIComponent(track.coverUrl)}`
      : track.coverUrl;
  });

  // Track Metadata Header
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 38px Inter, system-ui, sans-serif';
  ctx.fillText(track.title.slice(0, 34), 304, 186);

  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = '500 28px Inter, system-ui, sans-serif';
  ctx.fillText(track.artist.slice(0, 42), 304, 230);

  ctx.fillStyle = '#1DB954';
  ctx.font = 'bold 22px monospace';
  ctx.fillText(`${track.bpm} BPM • KEY ${track.camelotKey}`, 304, 268);

  // Lyric Lines Body
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 52px Inter, system-ui, sans-serif';
  let y = 390;
  const linesToRender = selectedLines.length > 0 ? selectedLines.slice(0, 5) : [track.title];

  for (const lyric of linesToRender) {
    const wrapped = wrapLines(ctx, lyric, width - 256);
    for (const wLine of wrapped) {
      if (y > height - 210) break;
      ctx.fillText(wLine, 128, y);
      y += 72;
    }
    y += 22;
  }

  // Footer Branding
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '600 24px Inter, system-ui, sans-serif';
  ctx.fillText('AURAMIX ULTIMATE • UNIVERSAL DJ & LYRICS STUDIO', 128, height - 120);

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `AuraMix-Lyrics-${track.title.replace(/[^a-z0-9]/gi, '_').slice(0, 32)}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }, 'image/png');
}
