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
  accent3: [number, number, number];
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
    accent3: [167, 139, 250],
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
    accent3: [255, 214, 140],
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
    accent3: [129, 140, 248],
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
    accent3: [203, 213, 225],
    glow1: 'rgba(244, 244, 248, 0.08)',
    glow2: 'rgba(148, 163, 184, 0.06)',
    swatch: 'linear-gradient(135deg, #FFFFFF 0%, #A1A1B5 55%, #18181B 100%)',
  },
  neon_ember: {
    id: 'neon_ember',
    name: 'Ember',
    tagline: 'Glowing ember orange, flame pink & sunburst gold',
    adaptive: false,
    bg: '#0C0507',
    glass: 'rgba(28, 13, 16, 0.88)',
    glassStrong: 'rgba(38, 17, 21, 0.94)',
    accent: [255, 112, 67],
    accent2: [255, 64, 129],
    accent3: [255, 209, 102],
    glow1: 'rgba(255, 112, 67, 0.24)',
    glow2: 'rgba(255, 64, 129, 0.18)',
    swatch: 'linear-gradient(135deg, #FFD166 0%, #FF7043 50%, #FF4081 100%)',
  },
  abyss_ocean: {
    id: 'abyss_ocean',
    name: 'Ocean',
    tagline: 'Deep-sea cyan, electric blue & seafoam glow',
    adaptive: false,
    bg: '#030B12',
    glass: 'rgba(8, 22, 33, 0.88)',
    glassStrong: 'rgba(11, 29, 43, 0.94)',
    accent: [34, 211, 238],
    accent2: [59, 130, 246],
    accent3: [16, 185, 129],
    glow1: 'rgba(34, 211, 238, 0.22)',
    glow2: 'rgba(59, 130, 246, 0.18)',
    swatch: 'linear-gradient(135deg, #22D3EE 0%, #3B82F6 50%, #10B981 100%)',
  },
  neon_forest: {
    id: 'neon_forest',
    name: 'Forest',
    tagline: 'Bioluminescent emerald, acid lime & jungle teal',
    adaptive: false,
    bg: '#04100B',
    glass: 'rgba(8, 26, 19, 0.88)',
    glassStrong: 'rgba(11, 34, 25, 0.94)',
    accent: [52, 211, 153],
    accent2: [163, 230, 53],
    accent3: [45, 212, 191],
    glow1: 'rgba(52, 211, 153, 0.22)',
    glow2: 'rgba(163, 230, 53, 0.16)',
    swatch: 'linear-gradient(135deg, #34D399 0%, #A3E635 50%, #2DD4BF 100%)',
  },
  violet_nebula: {
    id: 'violet_nebula',
    name: 'Violet',
    tagline: 'Ultraviolet nebula, orchid fuchsia & indigo warp',
    adaptive: false,
    bg: '#0B0616',
    glass: 'rgba(19, 12, 38, 0.88)',
    glassStrong: 'rgba(26, 16, 50, 0.94)',
    accent: [167, 139, 250],
    accent2: [232, 121, 249],
    accent3: [99, 102, 241],
    glow1: 'rgba(167, 139, 250, 0.24)',
    glow2: 'rgba(232, 121, 249, 0.18)',
    swatch: 'linear-gradient(135deg, #A78BFA 0%, #E879F9 50%, #6366F1 100%)',
  },
  crimson_velvet: {
    id: 'crimson_velvet',
    name: 'Crimson',
    tagline: 'Molten crimson, velvet rose & tangerine flash',
    adaptive: false,
    bg: '#100407',
    glass: 'rgba(33, 11, 16, 0.88)',
    glassStrong: 'rgba(44, 14, 21, 0.94)',
    accent: [244, 63, 94],
    accent2: [251, 113, 133],
    accent3: [251, 146, 60],
    glow1: 'rgba(244, 63, 94, 0.24)',
    glow2: 'rgba(251, 146, 60, 0.16)',
    swatch: 'linear-gradient(135deg, #FB7185 0%, #F43F5E 50%, #FB923C 100%)',
  },
  solar_gold: {
    id: 'solar_gold',
    name: 'Gold',
    tagline: 'Liquid gold, saffron amber & lemon flare',
    adaptive: false,
    bg: '#0D0903',
    glass: 'rgba(29, 21, 8, 0.88)',
    glassStrong: 'rgba(39, 28, 10, 0.94)',
    accent: [251, 191, 36],
    accent2: [245, 158, 11],
    accent3: [253, 224, 71],
    glow1: 'rgba(251, 191, 36, 0.24)',
    glow2: 'rgba(245, 158, 11, 0.18)',
    swatch: 'linear-gradient(135deg, #FDE047 0%, #FBBF24 50%, #F59E0B 100%)',
  },
  blue_hour: {
    id: 'blue_hour',
    name: 'Blue Hour',
    tagline: 'Twilight periwinkle, cobalt dusk & horizon pink',
    adaptive: false,
    bg: '#050818',
    glass: 'rgba(11, 16, 40, 0.88)',
    glassStrong: 'rgba(15, 21, 52, 0.94)',
    accent: [129, 140, 248],
    accent2: [96, 165, 250],
    accent3: [244, 114, 182],
    glow1: 'rgba(129, 140, 248, 0.24)',
    glow2: 'rgba(96, 165, 250, 0.18)',
    swatch: 'linear-gradient(135deg, #818CF8 0%, #60A5FA 50%, #F472B6 100%)',
  },
  holo_prism: {
    id: 'holo_prism',
    name: 'Holo',
    tagline: 'Iridescent foil: aqua, candy magenta & prism gold',
    adaptive: false,
    bg: '#070611',
    glass: 'rgba(15, 14, 34, 0.86)',
    glassStrong: 'rgba(21, 19, 46, 0.93)',
    accent: [34, 211, 238],
    accent2: [232, 121, 249],
    accent3: [250, 204, 21],
    glow1: 'rgba(34, 211, 238, 0.24)',
    glow2: 'rgba(232, 121, 249, 0.22)',
    swatch: 'linear-gradient(135deg, #22D3EE 0%, #E879F9 48%, #FACC15 100%)',
  },
  graffiti_pop: {
    id: 'graffiti_pop',
    name: 'Graffiti',
    tagline: 'Street spray: bubblegum pink, tangerine & mint',
    adaptive: false,
    bg: '#0D0710',
    glass: 'rgba(28, 14, 30, 0.88)',
    glassStrong: 'rgba(38, 18, 40, 0.94)',
    accent: [255, 61, 127],
    accent2: [255, 159, 28],
    accent3: [6, 214, 160],
    glow1: 'rgba(255, 61, 127, 0.25)',
    glow2: 'rgba(255, 159, 28, 0.2)',
    swatch: 'linear-gradient(135deg, #FF3D7F 0%, #FF9F1C 50%, #06D6A0 100%)',
  },
  iris_dream: {
    id: 'iris_dream',
    name: 'Iris',
    tagline: 'Electric iris, sky-blue dream & neon orchid',
    adaptive: false,
    bg: '#08061A',
    glass: 'rgba(17, 12, 43, 0.88)',
    glassStrong: 'rgba(23, 17, 57, 0.94)',
    accent: [124, 92, 255],
    accent2: [56, 189, 248],
    accent3: [255, 110, 199],
    glow1: 'rgba(124, 92, 255, 0.26)',
    glow2: 'rgba(56, 189, 248, 0.18)',
    swatch: 'linear-gradient(135deg, #7C5CFF 0%, #38BDF8 50%, #FF6EC7 100%)',
  },
  rose_quartz: {
    id: 'rose_quartz',
    name: 'Rose',
    tagline: 'Rose quartz, peony pink & warm peach dawn',
    adaptive: false,
    bg: '#12070C',
    glass: 'rgba(35, 14, 24, 0.88)',
    glassStrong: 'rgba(46, 19, 31, 0.94)',
    accent: [251, 113, 133],
    accent2: [244, 114, 182],
    accent3: [253, 186, 116],
    glow1: 'rgba(251, 113, 133, 0.24)',
    glow2: 'rgba(244, 114, 182, 0.18)',
    swatch: 'linear-gradient(135deg, #FB7185 0%, #F472B6 50%, #FDBA74 100%)',
  },
  copper_sunset: {
    id: 'copper_sunset',
    name: 'Copper',
    tagline: 'Brushed copper, sunset tangerine & honey glow',
    adaptive: false,
    bg: '#0E0805',
    glass: 'rgba(31, 18, 11, 0.88)',
    glassStrong: 'rgba(42, 24, 15, 0.94)',
    accent: [249, 115, 22],
    accent2: [234, 88, 12],
    accent3: [251, 191, 36],
    glow1: 'rgba(249, 115, 22, 0.24)',
    glow2: 'rgba(251, 191, 36, 0.16)',
    swatch: 'linear-gradient(135deg, #FBBF24 0%, #F97316 50%, #B45309 100%)',
  },
  spatial_aurora: {
    id: 'spatial_aurora',
    name: 'Spatial',
    tagline: 'Polar aurora green, ice cyan & cosmic violet',
    adaptive: false,
    bg: '#040A10',
    glass: 'rgba(8, 20, 30, 0.88)',
    glassStrong: 'rgba(11, 27, 40, 0.94)',
    accent: [74, 222, 128],
    accent2: [56, 189, 248],
    accent3: [168, 85, 247],
    glow1: 'rgba(74, 222, 128, 0.22)',
    glow2: 'rgba(56, 189, 248, 0.18)',
    swatch: 'linear-gradient(135deg, #4ADE80 0%, #38BDF8 50%, #A855F7 100%)',
  },
};

export function isAuraThemePreset(raw: unknown): raw is AuraThemePreset {
  return typeof raw === 'string' && Object.prototype.hasOwnProperty.call(AURA_THEME_PRESETS, raw);
}

/** Maps any legacy localStorage preset keys cleanly to a valid mastercrafted theme */
export function normalizeAuraThemePreset(raw?: string | null): AuraThemePreset {
  if (!raw) return 'aether_prism';
  if (raw === 'aether_prism' || raw === 'chromatic_aura') return 'aether_prism';
  if (raw === 'obsidian_gold' || raw === 'midnight_champagne') return 'obsidian_gold';
  if (raw === 'celestial_kyoto' || raw === 'cyber_kyoto') return 'celestial_kyoto';
  if (raw === 'pure_monolith' || raw === 'monolith_noir') return 'pure_monolith';
  if (isAuraThemePreset(raw)) return raw;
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
  const accent3 = def.accent3;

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
  root.style.setProperty('--aura-accent-3', toHex(accent3));
  root.style.setProperty('--aura-accent-3-rgb', `${accent3[0]}, ${accent3[1]}, ${accent3[2]}`);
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
  root.style.setProperty('--aura-glow-3', `rgba(${accent3[0]}, ${accent3[1]}, ${accent3[2]}, 0.10)`);

  return { accentHex, nextAccentHex };
}
