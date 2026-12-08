import type { AuraThemePreset } from '@auramix/shared';
import { extractFourDominantColors, type RgbVec3 } from './colorExtractor';

export interface ThemePresetDefinition {
  id: AuraThemePreset;
  name: string;
  tagline: string;
  adaptive: boolean;
  bg: string;
  glass: string;
  glassStrong: string;
  accent: [number, number, number]; // 0..255
  accent2: [number, number, number];
  glow1: string;
  glow2: string;
  swatch: string;
}

export const AURA_THEME_PRESETS: Record<AuraThemePreset, ThemePresetDefinition> = {
  aether_prism: {
    id: 'aether_prism',
    name: 'Studio Noir',
    tagline: 'Matte obsidian charcoal with cover-adaptive accents',
    adaptive: true,
    bg: '#08080A',
    glass: 'rgba(17, 17, 21, 0.90)',
    glassStrong: 'rgba(24, 24, 30, 0.96)',
    accent: [234, 189, 108],
    accent2: [96, 165, 250],
    glow1: 'rgba(234, 189, 108, 0.12)',
    glow2: 'rgba(96, 165, 250, 0.08)',
    swatch: 'linear-gradient(135deg, #18181D 0%, #EABD6C 58%, #60A5FA 100%)',
  },
  obsidian_gold: {
    id: 'obsidian_gold',
    name: 'Amber Vinyl',
    tagline: 'Warm editorial vinyl gold & deep studio walnut',
    adaptive: false,
    bg: '#090807',
    glass: 'rgba(19, 17, 15, 0.90)',
    glassStrong: 'rgba(27, 24, 21, 0.96)',
    accent: [235, 188, 104],
    accent2: [217, 125, 68],
    glow1: 'rgba(235, 188, 104, 0.16)',
    glow2: 'rgba(217, 125, 68, 0.11)',
    swatch: 'linear-gradient(135deg, #F6E3B4 0%, #EBBC68 50%, #9E6234 100%)',
  },
  celestial_kyoto: {
    id: 'celestial_kyoto',
    name: 'Celestial Kyoto',
    tagline: 'Midnight slate, bioluminescent cyan & sakura rim',
    adaptive: false,
    bg: '#06080F',
    glass: 'rgba(13, 17, 28, 0.88)',
    glassStrong: 'rgba(18, 23, 38, 0.95)',
    accent: [56, 189, 248],
    accent2: [244, 114, 182],
    glow1: 'rgba(56, 189, 248, 0.16)',
    glow2: 'rgba(244, 114, 182, 0.12)',
    swatch: 'linear-gradient(135deg, #38BDF8 0%, #818CF8 50%, #F472B6 100%)',
  },
  pure_monolith: {
    id: 'pure_monolith',
    name: 'Pure Monolith',
    tagline: 'Minimalist stark black & crisp alabaster contrast',
    adaptive: false,
    bg: '#060607',
    glass: 'rgba(15, 15, 18, 0.92)',
    glassStrong: 'rgba(22, 22, 26, 0.96)',
    accent: [244, 244, 248],
    accent2: [161, 161, 176],
    glow1: 'rgba(244, 244, 248, 0.08)',
    glow2: 'rgba(148, 163, 184, 0.06)',
    swatch: 'linear-gradient(135deg, #FFFFFF 0%, #A1A1B5 55%, #18181B 100%)',
  },
};

/** Maps any legacy localStorage preset keys cleanly to the 4 mastercrafted Aetherial themes */
export function normalizeAuraThemePreset(raw?: string | null): AuraThemePreset {
  if (!raw) return 'aether_prism';
  if (raw === 'aether_prism' || raw === 'chromatic_aura') return 'aether_prism';
  if (raw === 'obsidian_gold' || raw === 'midnight_champagne') return 'obsidian_gold';
  if (raw === 'celestial_kyoto' || raw === 'cyber_kyoto') return 'celestial_kyoto';
  if (raw === 'pure_monolith' || raw === 'monolith_noir') return 'pure_monolith';
  return 'aether_prism';
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Clamps an extracted RGB sample into a jewel-vibrant, WCAG-legible accent on `#03040A`
 * (contrast ratio >= 4.6:1 against refractive obsidian surfaces).
 */
export function clampAccentForObsidian(
  vec: RgbVec3,
  fallback: [number, number, number] = [126, 104, 255]
): [number, number, number] {
  const raw: [number, number, number] = [
    Math.round(Math.max(0, Math.min(1, vec[0])) * 255),
    Math.round(Math.max(0, Math.min(1, vec[1])) * 255),
    Math.round(Math.max(0, Math.min(1, vec[2])) * 255),
  ];
  const [h, s, l] = rgbToHsl(raw[0], raw[1], raw[2]);
  if (s < 0.09) {
    return fallback;
  }
  const boostedS = Math.min(0.9, Math.max(0.56, s * 1.3));
  const clampedL = Math.min(0.73, Math.max(0.57, l * 1.24));
  let candidate = hslToRgb(h, boostedS, clampedL);
  let guard = 0;
  let curL = clampedL;
  while (relativeLuminance(candidate) < 0.24 && guard < 6) {
    curL = Math.min(0.79, curL + 0.04);
    candidate = hslToRgb(h, boostedS, curL);
    guard++;
  }
  return candidate;
}

export function pickMostVibrantPair(
  palette: [RgbVec3, RgbVec3, RgbVec3, RgbVec3]
): [RgbVec3, RgbVec3] {
  const scored = palette
    .map((c) => {
      const [, s, l] = rgbToHsl(c[0] * 255, c[1] * 255, c[2] * 255);
      return { c, score: s * 1.45 + Math.min(0.45, l) };
    })
    .sort((a, b) => b.score - a.score);
  return [scored[0]!.c, scored[1]?.c ?? scored[0]!.c];
}

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const p = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * p),
    Math.round(a[1] + (b[1] - a[1]) * p),
    Math.round(a[2] + (b[2] - a[2]) * p),
  ];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function onAccentTextColor(rgb: [number, number, number]): string {
  return relativeLuminance(rgb) > 0.33 ? '#03040A' : '#FFFFFF';
}

let applySeq = 0;

/**
 * Morphs CSS custom properties on `document.documentElement` to harmonize the entire
 * Aetherial Obsidian × Refractive Glass instrument with the active theme + cover artwork,
 * continuously sweeping ambient lighting toward Track B during active transitions.
 */
export async function syncAuraThemeVariables(opts: {
  preset: AuraThemePreset;
  currentCoverUrl?: string | null;
  nextCoverUrl?: string | null;
  transitionProgress?: number;
  reduceMotion?: boolean;
}): Promise<{ accentHex: string; nextAccentHex: string }> {
  const seq = ++applySeq;
  const normalizedId = normalizeAuraThemePreset(opts.preset);
  const def = AURA_THEME_PRESETS[normalizedId];
  const root = document.documentElement;

  root.dataset.auraTheme = def.id;
  root.dataset.reduceMotion = opts.reduceMotion ? 'true' : 'false';

  let accentRgb: [number, number, number] = def.accent;
  let accent2Rgb: [number, number, number] = def.accent2;
  let nextRgb: [number, number, number] = def.accent2;
  let next2Rgb: [number, number, number] = def.accent;

  if (def.adaptive && opts.currentCoverUrl) {
    const pal = await extractFourDominantColors(opts.currentCoverUrl);
    if (seq !== applySeq) return { accentHex: toHex(accentRgb), nextAccentHex: toHex(nextRgb) };
    const [primaryVec, secondaryVec] = pickMostVibrantPair(pal);
    accentRgb = clampAccentForObsidian(primaryVec, def.accent);
    accent2Rgb = clampAccentForObsidian(secondaryVec, def.accent2);
  }

  if (opts.nextCoverUrl) {
    const nextPal = await extractFourDominantColors(opts.nextCoverUrl);
    if (seq !== applySeq) return { accentHex: toHex(accentRgb), nextAccentHex: toHex(nextRgb) };
    const [nextVec, nextSecVec] = pickMostVibrantPair(nextPal);
    nextRgb = def.adaptive ? clampAccentForObsidian(nextVec, accent2Rgb) : def.accent2;
    next2Rgb = def.adaptive ? clampAccentForObsidian(nextSecVec, accentRgb) : def.accent;
  } else {
    nextRgb = accent2Rgb;
    next2Rgb = accentRgb;
  }

  // Sweep live ambient lighting smoothly from Track A -> Track B as Dual-Cover Fusion progresses!
  const mixP = def.adaptive ? Math.max(0, Math.min(1, opts.transitionProgress ?? 0)) : 0;
  const liveAccent = mixP > 0.01 ? lerpRgb(accentRgb, nextRgb, mixP) : accentRgb;
  const liveAccent2 = mixP > 0.01 ? lerpRgb(accent2Rgb, next2Rgb, mixP) : accent2Rgb;

  const accentHex = toHex(liveAccent);
  const accent2Hex = toHex(liveAccent2);
  const nextAccentHex = toHex(nextRgb);

  root.style.setProperty('--aura-bg', def.bg);
  root.style.setProperty('--aura-glass', def.glass);
  root.style.setProperty('--aura-glass-strong', def.glassStrong);
  root.style.setProperty('--aura-accent', accentHex);
  root.style.setProperty('--aura-accent-rgb', `${liveAccent[0]}, ${liveAccent[1]}, ${liveAccent[2]}`);
  root.style.setProperty('--aura-accent-2', accent2Hex);
  root.style.setProperty(
    '--aura-accent-2-rgb',
    `${liveAccent2[0]}, ${liveAccent2[1]}, ${liveAccent2[2]}`
  );
  root.style.setProperty('--aura-next-accent', nextAccentHex);
  root.style.setProperty('--aura-next-accent-rgb', `${nextRgb[0]}, ${nextRgb[1]}, ${nextRgb[2]}`);
  root.style.setProperty('--aura-on-accent', onAccentTextColor(liveAccent));
  root.style.setProperty(
    '--aura-glow-1',
    def.adaptive
      ? `rgba(${liveAccent[0]}, ${liveAccent[1]}, ${liveAccent[2]}, 0.13)`
      : def.glow1
  );
  root.style.setProperty(
    '--aura-glow-2',
    def.adaptive
      ? `rgba(${liveAccent2[0]}, ${liveAccent2[1]}, ${liveAccent2[2]}, 0.09)`
      : def.glow2
  );

  return { accentHex, nextAccentHex };
}
