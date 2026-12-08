export type RgbVec3 = [number, number, number]; // Normalized 0..1

const DEFAULT_PALETTE: [RgbVec3, RgbVec3, RgbVec3, RgbVec3] = [
  [0.11, 0.73, 0.33], // Emerald
  [0.08, 0.11, 0.24], // Midnight Indigo
  [0.42, 0.18, 0.68], // Deep Violet
  [0.04, 0.25, 0.36], // Teal Abyss
];

const paletteCache = new Map<string, [RgbVec3, RgbVec3, RgbVec3, RgbVec3]>();

/**
 * Extracts 4 rich dominant colors from a CORS-proxied album cover for the 60fps WebGL2 shader.
 */
export async function extractFourDominantColors(
  coverUrl: string
): Promise<[RgbVec3, RgbVec3, RgbVec3, RgbVec3]> {
  if (!coverUrl) return DEFAULT_PALETTE;
  const cached = paletteCache.get(coverUrl);
  if (cached) return cached;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 32;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(DEFAULT_PALETTE);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        // Quadrant color averaging boosted softly for atmospheric mesh vibrancy
        const quadrants: Array<{ r: number; g: number; b: number; n: number }> = [
          { r: 0, g: 0, b: 0, n: 0 },
          { r: 0, g: 0, b: 0, n: 0 },
          { r: 0, g: 0, b: 0, n: 0 },
          { r: 0, g: 0, b: 0, n: 0 },
        ];

        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const i = (y * size + x) * 4;
            const r = data[i]! / 255;
            const g = data[i + 1]! / 255;
            const b = data[i + 2]! / 255;
            const qIdx = (y < size / 2 ? 0 : 2) + (x < size / 2 ? 0 : 1);
            const bucket = quadrants[qIdx]!;
            bucket.r += r;
            bucket.g += g;
            bucket.b += b;
            bucket.n += 1;
          }
        }

        const colors = quadrants.map((q, idx): RgbVec3 => {
          if (q.n === 0) return DEFAULT_PALETTE[idx]!;
          // Clamp maximum brightness so white lyrics remain ultra-legible
          const scale = 0.78;
          return [
            Math.min(0.75, (q.r / q.n) * scale + 0.04),
            Math.min(0.75, (q.g / q.n) * scale + 0.04),
            Math.min(0.78, (q.b / q.n) * scale + 0.05),
          ];
        }) as [RgbVec3, RgbVec3, RgbVec3, RgbVec3];

        paletteCache.set(coverUrl, colors);
        resolve(colors);
      } catch {
        resolve(DEFAULT_PALETTE);
      }
    };
    img.onerror = () => resolve(DEFAULT_PALETTE);
    img.src = /^https?:\/\//i.test(coverUrl)
      ? `/api/cover?url=${encodeURIComponent(coverUrl)}`
      : coverUrl;
  });
}
