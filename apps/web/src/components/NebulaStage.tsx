import {
  findActiveLyricLine,
  type LyricLine,
  type LyricsPayload,
} from '@auramix/shared';
import {
  ChevronLeft,
  Heart,
  ListMusic,
  Loader2,
  MoreVertical,
  Music2,
  Palette,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Type,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import React, { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { hasNativeBridge } from '../standalone/bridge';
import { getOfflineLyricsIfSaved } from '../storage/offlineVault';
import { profileStorage } from '../storage/profile';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { AURA_THEME_PRESETS, normalizeAuraThemePreset } from '../utils/themeEngine';
import { formatDuration } from './CamelotPill';
import { NebulaParticles } from './NebulaParticles';
import { SpectrumVisualizer } from './SpectrumVisualizer';
import './NebulaStage.css';

const QUIPS_VI = [
  'Bạn nghe nhạc hay quá, mình bay theo nhịp luôn đó! ✨',
  'Bật chế độ Lyric Focus đi, chữ nhảy múa đẹp lắm nha!',
  'Thử đổi màu theme khác xem — mình đổi màu tâm trạng theo liền!',
  'Bass này đã quá trời... vibe ơi là vibe! 🌌',
  'Nghe cùng nhau lâu rồi đó, mình là Aura Sprite của bạn nè.',
  'Đưa chuột qua ảnh bìa đi, nó nghiêng theo tay bạn đấy!',
];

const QUIPS_EN = [
  'You pick great tracks — I am literally vibing to the beat! ✨',
  'Try Lyric Focus mode, the words dance so pretty!',
  'Switch themes and watch my colors morph instantly!',
  'That bass is unreal... pure nebula energy! 🌌',
  'We have been listening together a while — I am your Aura Sprite.',
  'Hover the cover art, it tilts with your hand!',
];

const QUALITY_LABELS = [
  { id: 'low' as const, vi: 'Thấp', en: 'Low' },
  { id: 'medium' as const, vi: 'Trung bình', en: 'Medium' },
  { id: 'high' as const, vi: 'Cao', en: 'High' },
] as const;

/**
 * Pre-blurs the cover art once on a tiny canvas (downscale → upscale) and returns a small data URL.
 * Rendering a static background image is dramatically cheaper than animating CSS `filter: blur()`
 * over a full-screen layer every frame.
 */
function usePreblurredBackdrop(url: string | undefined, enabled: boolean): string | null {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !url) {
      setDataUrl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (cancelled) return;
      try {
        const w = img.naturalWidth || 0;
        const h = img.naturalHeight || 0;
        if (!w || !h) return;
        const small = document.createElement('canvas');
        small.width = 20;
        small.height = 20;
        const sctx = small.getContext('2d');
        if (!sctx) return;
        const side = Math.min(w, h);
        const sx = (w - side) / 2;
        const sy = (h - side) / 2;
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(img, sx, sy, side, side, 0, 0, 20, 20);
        const big = document.createElement('canvas');
        big.width = 160;
        big.height = 160;
        const bctx = big.getContext('2d');
        if (!bctx) return;
        bctx.imageSmoothingEnabled = true;
        bctx.imageSmoothingQuality = 'high';
        bctx.drawImage(small, 0, 0, 160, 160);
        setDataUrl(big.toDataURL('image/jpeg', 0.82));
      } catch {
        // Cross-origin cover tainted the canvas — fall back to the CSS backdrop.
        setDataUrl(null);
      }
    };
    img.onerror = () => {
      if (!cancelled) setDataUrl(null);
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [url, enabled]);
  return dataUrl;
}

function NebulaToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-[11px] font-medium text-white/80 hover:bg-white/[0.07] cursor-pointer transition">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-3.5 h-3.5 accent-[var(--aura-accent)] cursor-pointer"
      />
    </label>
  );
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function loadCanvasImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      // Retry without CORS mode (same-origin proxies can still draw; tainted canvas handled by caller).
      const retry = new Image();
      retry.onload = () => resolve(retry);
      retry.onerror = () => resolve(null);
      retry.src = url;
    };
    img.src = url;
  });
}

export const NebulaStage = React.memo(function NebulaStage() {
  const {
    nebulaStageOpen,
    setNebulaStageOpen,
    nebulaLayout,
    setNebulaLayout,
    nebulaShowClock,
    setNebulaShowClock,
    nebulaBackdropOn,
    setNebulaBackdropOn,
    nebulaBuddiesOn,
    setNebulaBuddiesOn,
    nebulaEffectsOn,
    setNebulaEffectsOn,
    currentTrack,
    queue,
    isPlaying,
    isBuffering,
    shuffle,
    repeatMode,
    duration,
    volume,
    isMuted,
    reduceMotion,
    playTrack,
    togglePlayPause,
    playNext,
    playPrev,
    seekTo,
    toggleShuffle,
    cycleRepeatMode,
    setVolume,
    toggleMute,
    toggleFavorite,
    isLiked,
    themePreset,
    setThemePreset,
    setReduceMotion,
    setVisualizerEnabled,
    setNebulaQuality,
    visualizerEnabled,
    nebulaQuality,
    setCommandPaletteOpen,
    activePlaylistContextId,
    language,
    showToast,
  } = useAuraStore(
    useShallow((s) => ({
      nebulaStageOpen: s.nebulaStageOpen,
      setNebulaStageOpen: s.setNebulaStageOpen,
      nebulaLayout: s.nebulaLayout,
      setNebulaLayout: s.setNebulaLayout,
      nebulaShowClock: s.nebulaShowClock,
      setNebulaShowClock: s.setNebulaShowClock,
      nebulaBackdropOn: s.nebulaBackdropOn,
      setNebulaBackdropOn: s.setNebulaBackdropOn,
      nebulaBuddiesOn: s.nebulaBuddiesOn,
      setNebulaBuddiesOn: s.setNebulaBuddiesOn,
      nebulaEffectsOn: s.nebulaEffectsOn,
      setNebulaEffectsOn: s.setNebulaEffectsOn,
      nebulaQuality: s.nebulaQuality,
      setNebulaQuality: s.setNebulaQuality,
      currentTrack: s.currentTrack,
      queue: s.queue,
      isPlaying: s.isPlaying,
      isBuffering: s.isBuffering,
      shuffle: s.shuffle,
      repeatMode: s.repeatMode,
      duration: s.duration,
      volume: s.volume,
      isMuted: s.isMuted,
      reduceMotion: s.reduceMotion,
      visualizerEnabled: s.visualizerEnabled,
      setVisualizerEnabled: s.setVisualizerEnabled,
      playTrack: s.playTrack,
      togglePlayPause: s.togglePlayPause,
      playNext: s.playNext,
      playPrev: s.playPrev,
      seekTo: s.seekTo,
      toggleShuffle: s.toggleShuffle,
      cycleRepeatMode: s.cycleRepeatMode,
      setVolume: s.setVolume,
      toggleMute: s.toggleMute,
      toggleFavorite: s.toggleFavorite,
      isLiked: Boolean(
        s.currentTrack &&
          (s.favoriteKeySet.has(s.currentTrack.id) ||
            (s.currentTrack.streamId && s.favoriteKeySet.has(s.currentTrack.streamId)))
      ),
      themePreset: s.themePreset,
      setThemePreset: s.setThemePreset,
      setReduceMotion: s.setReduceMotion,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      activePlaylistContextId: s.activePlaylistContextId,
      language: s.language,
      showToast: s.showToast,
    }))
  );

  const t = useCallback((vi: string, en: string) => tx(language, vi, en), [language]);

  const [clockDate, setClockDate] = useState(() => new Date());
  const [loadedLyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [activeLineIdx, setActiveLineIdx] = useState(-1);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<'lyrics' | 'queue'>('lyrics');
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [orbQuip, setOrbQuip] = useState<string | null>(null);
  const [orbKey, setOrbKey] = useState(0);
  const [liteMode, setLiteMode] = useState(false);
  const [offsetSec, setOffsetSecLocal] = useState(0);

  const heroRef = useRef<HTMLDivElement>(null);
  const heroPulseRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const dockBarRef = useRef<HTMLDivElement>(null);
  const dockFillRef = useRef<HTMLDivElement>(null);
  const dockTimeLeftRef = useRef<HTMLSpanElement>(null);
  const dockTimeRightRef = useRef<HTMLSpanElement>(null);
  const activeWordRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const dockDragRef = useRef<number | null>(null);
  const quipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lyricsId = currentTrack?.streamId || currentTrack?.id || '';
  const activeLyrics = loadedLyrics?.trackId === lyricsId ? loadedLyrics : null;
  const timedLines = useMemo(
    () =>
      activeLyrics &&
      activeLyrics.syncType !== 'plain' &&
      activeLyrics.syncType !== 'instrumental'
        ? activeLyrics.lines
        : [],
    [activeLyrics]
  );
  const plainLines = useMemo(
    () => (activeLyrics?.syncType === 'plain' ? activeLyrics.lines : []),
    [activeLyrics]
  );

  const presetList = useMemo(() => Object.values(AURA_THEME_PRESETS), []);
  const normalizedTheme = normalizeAuraThemePreset(themePreset);
  const currentPresetMeta = AURA_THEME_PRESETS[normalizedTheme];

  const backdropDataUrl = usePreblurredBackdrop(currentTrack?.coverUrl, nebulaBackdropOn && nebulaStageOpen);
  const effectsActive = nebulaEffectsOn && !reduceMotion && !liteMode;

  // Close on Escape
  useEffect(() => {
    if (!nebulaStageOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        setSettingsOpen(false);
        setNebulaStageOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [nebulaStageOpen, setNebulaStageOpen]);

  // Live clock
  useEffect(() => {
    if (!nebulaStageOpen) return;
    setClockDate(new Date());
    const id = setInterval(() => setClockDate(new Date()), 10000);
    return () => clearInterval(id);
  }, [nebulaStageOpen]);

  // Close settings popover on outside click
  useEffect(() => {
    if (!settingsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [settingsOpen]);

  useEffect(
    () => () => {
      if (quipTimerRef.current) clearTimeout(quipTimerRef.current);
    },
    []
  );

  // Reset adaptive performance flag whenever the user explicitly changes quality
  useEffect(() => {
    setLiteMode(false);
  }, [nebulaQuality]);

  // Load synced lyrics for the active track
  useEffect(() => {
    if (!nebulaStageOpen || !currentTrack) return;
    const track = currentTrack;
    const controller = new AbortController();
    setActiveLineIdx(-1);
    setLyrics(null);
    const rawOffset = profileStorage.getItem(`auramix.lyricsOffset.${lyricsId}`);
    const parsedOffset = rawOffset !== null ? Number(rawOffset) : 0;
    const clamped = Number.isFinite(parsedOffset)
      ? Math.max(-5, Math.min(5, Math.round(parsedOffset * 4) / 4))
      : 0;
    setOffsetSecLocal(clamped);
    useAuraStore.setState({ lyricsOffsetSec: clamped });
    const loadLyrics = async () => {
      try {
        const query = new URLSearchParams({
          id: lyricsId,
          title: track.title,
          artist: track.artist,
          album: track.album,
          duration: String(track.duration),
        });
        const resp = await fetch(`/api/lyrics?${query}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
        });
        if (resp.ok) {
          const payload = (await resp.json()) as LyricsPayload;
          if (!controller.signal.aborted) setLyrics(payload);
          return;
        }
      } catch {
        // fall back to saved lyrics
      }
      if (controller.signal.aborted) return;
      const offline = await getOfflineLyricsIfSaved(track.id).catch(() => null);
      if (!controller.signal.aborted) {
        setLyrics(
          offline
            ? { ...offline, trackId: lyricsId }
            : { trackId: lyricsId, lines: [], source: 'AuraMix', syncType: 'instrumental' }
        );
      }
    };
    void loadLyrics();
    return () => controller.abort();
  }, [nebulaStageOpen, lyricsId, currentTrack?.title, currentTrack?.duration]);

  // Throttled (~30fps) progress / lyric sync loop. Writes straight to DOM refs and only touches
  // React state when the active lyric line changes — no per-frame root restyles.
  useEffect(() => {
    if (!nebulaStageOpen || !currentTrack) return;
    const playbackTrackId = currentTrack.id;
    const trackDuration = currentTrack.duration;
    const lines = timedLines;
    const reactive = effectsActive && nebulaQuality !== 'low';
    let frame = 0;
    let lastTick = 0;
    let lastLyricTime: number | undefined;
    let lastLine = -2;
    let lastRatio = -1;
    let lastSecond = -1;
    let lastDuration = -1;
    let lastWordKey = '';
    let lastWordProgress: number[] = [];
    let lastPulse = -1;
    let bass = 0;
    let slowTicks = 0;
    let downgraded = false;

    const schedule = () => {
      if (!frame && !document.hidden) frame = requestAnimationFrame(tick);
    };

    function tick(now: number) {
      frame = 0;
      if (document.hidden) return;
      const elapsed = now - lastTick;
      if (elapsed < 30) {
        frame = requestAnimationFrame(tick);
        return;
      }
      lastTick = now;

      if (elapsed > 46) slowTicks += 1;
      else if (slowTicks > 0) slowTicks -= 1;
      if (slowTicks > 36 && !downgraded) {
        downgraded = true;
        setLiteMode(true);
      }

      const state = useAuraStore.getState();
      const engine = getGlobalAudioEngine();
      const liveTime = engine?.getActiveCurrentTime() ?? state.currentTime;
      const durationSec = Math.max(1, state.duration || trackDuration || 1);
      const ratio = Math.round(Math.min(1, Math.max(0, liveTime / durationSec)) * 10_000) / 10_000;

      if (ratio !== lastRatio) {
        lastRatio = ratio;
        if (dockFillRef.current) dockFillRef.current.style.transform = `scaleX(${ratio})`;
      }
      const second = Math.floor(liveTime);
      if (second !== lastSecond || durationSec !== lastDuration) {
        lastSecond = second;
        lastDuration = durationSec;
        if (dockTimeLeftRef.current) dockTimeLeftRef.current.textContent = formatDuration(liveTime);
        if (dockTimeRightRef.current) {
          dockTimeRightRef.current.textContent = `-${formatDuration(
            Math.max(0, durationSec - liveTime)
          )}`;
        }
      }

      if (lines.length) {
        const rawTime = engine ? engine.getTrackPlaybackTime(playbackTrackId) : state.currentTime;
        const time = rawTime === null ? -1 : rawTime + state.lyricsOffsetSec;
        if (time !== lastLyricTime) {
          lastLyricTime = time;
          const index = findActiveLyricLine(lines, time);
          if (index !== lastLine) {
            lastLine = index;
            lastWordProgress = [];
            lastWordKey = '';
            setActiveLineIdx(index);
          }
          if (index >= 0) {
            const line = lines[index];
            if (line?.words?.length) {
              const key = String(index);
              if (key !== lastWordKey) {
                lastWordKey = key;
                lastWordProgress = [];
              }
              line.words.forEach((word, wi) => {
                const span = activeWordRefs.current[wi];
                const fraction =
                  (time - word.startTime) / Math.max(0.001, word.endTime - word.startTime);
                const percent = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
                if (span && percent !== lastWordProgress[wi]) {
                  span.style.setProperty('--word-fill', `${percent}%`);
                  lastWordProgress[wi] = percent;
                }
              });
            }
          }
        }
      }

      if (reactive && state.isPlaying && engine) {
        const freq = engine.getFrequencyData();
        let low = 0;
        const lowN = Math.min(6, freq.length);
        for (let i = 0; i < lowN; i++) low += freq[i] ?? 0;
        low = lowN ? low / lowN / 255 : 0;
        bass += (low - bass) * (low > bass ? 0.4 : 0.08);
        const pulse = Math.round(bass * 100) / 100;
        if (pulse !== lastPulse) {
          lastPulse = pulse;
          if (heroPulseRef.current) {
            heroPulseRef.current.style.transform = `scale(${(1 + bass * 0.018).toFixed(3)})`;
          }
        }
      } else if (lastPulse !== 0) {
        lastPulse = 0;
        if (heroPulseRef.current) heroPulseRef.current.style.transform = '';
      }

      if (state.isPlaying) schedule();
    }

    const unsubscribe = useAuraStore.subscribe((state, prev) => {
      if (
        state.isPlaying !== prev.isPlaying ||
        state.currentTime !== prev.currentTime ||
        state.duration !== prev.duration ||
        state.lyricsOffsetSec !== prev.lyricsOffsetSec
      ) {
        if (state.isPlaying !== prev.isPlaying) lastTick = 0;
        schedule();
      }
    });
    document.addEventListener('visibilitychange', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [
    nebulaStageOpen,
    activeLyrics,
    currentTrack?.id,
    currentTrack?.duration,
    timedLines,
    effectsActive,
    nebulaQuality,
  ]);

  if (!nebulaStageOpen || !currentTrack) return null;

  const effectiveDuration = Math.max(1, duration || currentTrack.duration || 1);
  const activeLine = activeLineIdx >= 0 ? timedLines[activeLineIdx] : undefined;
  const prevLine = activeLineIdx > 0 ? timedLines[activeLineIdx - 1] : undefined;
  const nextLine = activeLineIdx >= 0 ? timedLines[activeLineIdx + 1] : timedLines[0];
  const nextNext = activeLineIdx >= 0 ? timedLines[activeLineIdx + 2] : timedLines[1];
  const upNext = queue.slice(0, 2);
  const isInstrumental =
    Boolean(activeLyrics) &&
    (activeLyrics!.syncType === 'instrumental' ||
      (activeLyrics!.syncType !== 'plain' && activeLyrics!.lines.length === 0));

  const clockHHMM = `${clockDate.getHours().toString().padStart(2, '0')}:${clockDate
    .getMinutes()
    .toString()
    .padStart(2, '0')}`;
  const dateString = clockDate.toLocaleDateString(language === 'vi' ? 'vi-VN' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const tiltStyle = {
    '--tilt-x': `${tilt.x}deg`,
    '--tilt-y': `${tilt.y}deg`,
  } as React.CSSProperties;

  const onHeroMove = (e: React.MouseEvent) => {
    if (reduceMotion || liteMode) return;
    const rect = heroRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      x: Math.max(-10, Math.min(10, -py * 16)),
      y: Math.max(-10, Math.min(10, px * 16)),
    });
  };
  const resetTilt = () => {
    if (tilt.x !== 0 || tilt.y !== 0) setTilt({ x: 0, y: 0 });
  };

  const toggleLayout = () =>
    setNebulaLayout(nebulaLayout === 'ambient' ? 'lyric_focus' : 'ambient');

  const seekDockAtClientX = (clientX: number) => {
    const rect = dockBarRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    seekTo(ratio * effectiveDuration);
  };

  const handleOrbClick = () => {
    const list = language === 'vi' ? QUIPS_VI : QUIPS_EN;
    setOrbQuip(list[Math.floor(Math.random() * list.length)] ?? null);
    setOrbKey((k) => k + 1);
    if (quipTimerRef.current) clearTimeout(quipTimerRef.current);
    quipTimerRef.current = setTimeout(() => setOrbQuip(null), 3800);
  };

  const changeLyricOffset = (next: number) => {
    const clamped = Math.max(-5, Math.min(5, Math.round(next * 4) / 4));
    setOffsetSecLocal(clamped);
    useAuraStore.setState({ lyricsOffsetSec: clamped });
    try {
      profileStorage.setItem(`auramix.lyricsOffset.${lyricsId}`, String(clamped));
    } catch {
      // ignore storage failures
    }
  };

  const shareLabel =
    activeLine?.text?.trim() ||
    nextLine?.text?.trim() ||
    plainLines[0]?.text?.trim() ||
    currentTrack.title;

  const shareTranslation = activeLine?.translation?.trim() || '';

  const handleShareLyric = async () => {
    try {
      const size = 1080;
      const coverImg = currentTrack.coverUrl ? await loadCanvasImage(currentTrack.coverUrl) : null;
      const build = (withArt: boolean): HTMLCanvasElement => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        ctx.fillStyle = '#080711';
        ctx.fillRect(0, 0, size, size);
        if (withArt && coverImg) {
          const small = document.createElement('canvas');
          small.width = 24;
          small.height = 24;
          const sctx = small.getContext('2d');
          if (sctx) {
            const side = Math.min(coverImg.naturalWidth, coverImg.naturalHeight) || 1;
            sctx.drawImage(
              coverImg,
              (coverImg.naturalWidth - side) / 2,
              (coverImg.naturalHeight - side) / 2,
              side,
              side,
              0,
              0,
              24,
              24
            );
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(small, 0, 0, size, size);
          }
          ctx.fillStyle = 'rgba(7, 6, 16, 0.6)';
          ctx.fillRect(0, 0, size, size);
        }
        const glow = ctx.createRadialGradient(size * 0.2, size * 0.15, 0, size * 0.2, size * 0.15, size * 0.75);
        glow.addColorStop(0, 'rgba(139, 92, 246, 0.45)');
        glow.addColorStop(1, 'rgba(139, 92, 246, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, size, size);
        const glow2 = ctx.createRadialGradient(size * 0.85, size * 0.9, 0, size * 0.85, size * 0.9, size * 0.7);
        glow2.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
        glow2.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = glow2;
        ctx.fillRect(0, 0, size, size);

        // Lyric
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 68px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
        const lines = wrapCanvasText(ctx, `“${shareLabel}”`, size - 200, 4);
        const lineHeight = 86;
        const blockHeight = lines.length * lineHeight + (shareTranslation ? 70 : 0);
        let y = size * 0.46 - blockHeight / 2;
        for (const line of lines) {
          ctx.fillText(line, size / 2, y);
          y += lineHeight;
        }
        if (shareTranslation) {
          ctx.font = '500 32px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
          ctx.fillStyle = 'rgba(255,255,255,0.66)';
          ctx.fillText(shareTranslation.slice(0, 90), size / 2, y + 12);
        }

        // Footer: art + meta
        const footerY = size - 150;
        let textX = 96;
        if (coverImg) {
          ctx.save();
          ctx.beginPath();
          const thumb = 108;
          const r = 24;
          const x0 = 96;
          const y0 = footerY - thumb / 2;
          ctx.moveTo(x0 + r, y0);
          ctx.arcTo(x0 + thumb, y0, x0 + thumb, y0 + thumb, r);
          ctx.arcTo(x0 + thumb, y0 + thumb, x0, y0 + thumb, r);
          ctx.arcTo(x0, y0 + thumb, x0, y0, r);
          ctx.arcTo(x0, y0, x0 + thumb, y0, r);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(coverImg, x0, y0, thumb, thumb);
          ctx.restore();
          textX = 236;
        }
        ctx.textAlign = 'left';
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 38px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
        ctx.fillText(currentTrack.title.slice(0, 34), textX, footerY - 16);
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.font = '500 28px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
        ctx.fillText(currentTrack.artist.slice(0, 44), textX, footerY + 30);
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.font = '700 22px "Plus Jakarta Sans", "Segoe UI", system-ui, sans-serif';
        ctx.fillText('AURA NEBULA', size - 96, footerY + 30);
        return canvas;
      };

      let canvas: HTMLCanvasElement;
      try {
        canvas = build(true);
        canvas.toDataURL('image/png');
      } catch {
        canvas = build(false);
      }
      const dataUrl = canvas.toDataURL('image/png');
      const safeName = `${currentTrack.artist} - ${currentTrack.title}`
        .replace(/[\\/:*?"<>|]+/g, '')
        .trim()
        .slice(0, 60) || 'AuraMix-Lyric';
      const filename = `${safeName} (Lyric Card).png`;
      if (hasNativeBridge()) {
        window.webkit?.messageHandlers?.auramix?.postMessage({
          type: 'saveFile',
          filename,
          base64: dataUrl.split(',')[1] ?? '',
        });
        showToast(t('Đã lưu ảnh lời bài hát vào Tệp → Downloads', 'Lyric card saved to Files → Downloads'));
        return;
      }
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      showToast(t('Đã tạo ảnh lời bài hát!', 'Lyric card created!'));
    } catch {
      showToast(t('Chưa thể tạo ảnh lời bài hát lúc này', 'Could not create the lyric card right now'));
    }
  };

  const renderWords = (line: LyricLine, lineKey: string) => (
    <>
      {line.words!.map((word, wi) => (
        <Fragment key={`${lineKey}-${wi}`}>
          {wi > 0 ? ' ' : ''}
          <span
            className="nebula-word"
            ref={(el) => {
              activeWordRefs.current[wi] = el;
            }}
          >
            {word.text}
          </span>
        </Fragment>
      ))}
    </>
  );
  activeWordRefs.current.length = activeLine?.words?.length ?? 0;

  const renderInstrumental = () => (
    <div className="nebula-instrumental">
      <div className="nebula-eq" aria-hidden>
        {Array.from({ length: 7 }).map((_, i) => (
          <span key={i} style={{ animationDelay: `${i * 0.13}s` }} />
        ))}
      </div>
      <div className="nebula-instrumental-title">{currentTrack.title}</div>
      <div className="nebula-instrumental-sub">
        {t('Giai điệu không lời — cứ thả mình theo âm nhạc nhé', 'Instrumental — just lose yourself in the music')}
      </div>
      {renderSpectrum('mt-6')}
    </div>
  );

  const renderPlain = () => (
    <div className="nebula-plain-scroll">
      {plainLines.map((line, i) => (
        <p key={i} className="nebula-plain-line">
          {line.text}
        </p>
      ))}
    </div>
  );

  const renderLoading = () => (
    <div className="nebula-lyrics-loading">
      <Loader2 className="w-7 h-7 animate-spin text-white/60" />
      <span>{t('Đang tải lời bài hát…', 'Loading lyrics…')}</span>
    </div>
  );

  const renderAmbientLyrics = () => {
    if (!activeLyrics) return renderLoading();
    if (isInstrumental) return renderInstrumental();
    if (plainLines.length > 0) return renderPlain();
    return (
      <div className="nebula-lyric-stack">
        {activeLine ? (
          <p key={`active-${activeLineIdx}`} className="nebula-lyric-spotlight nebula-line-active">
            {activeLine.words?.length ? renderWords(activeLine, String(activeLineIdx)) : activeLine.text}
          </p>
        ) : (
          <p className="nebula-lyric-spotlight nebula-line-waiting">{t('Chuẩn bị hát…', 'Get ready…')}</p>
        )}
        {activeLine?.translation && (
          <p className="nebula-lyric-translation">{activeLine.translation}</p>
        )}
        {nextLine && nextLine !== activeLine && (
          <button
            type="button"
            className="nebula-next-pill"
            onClick={() => seekTo(Math.max(0, nextLine.startTime - offsetSec))}
          >
            <span className="nebula-next-label">{t('Tiếp theo', 'Up next')}</span>
            <span className="nebula-next-text">{nextLine.text}</span>
          </button>
        )}
        {renderSpectrum('mt-5')}
      </div>
    );
  };

  const renderFocusLyrics = () => {
    if (!activeLyrics) return renderLoading();
    if (isInstrumental) return renderInstrumental();
    if (plainLines.length > 0) return renderPlain();
    return (
      <div className="nebula-focus-stack">
        {prevLine && <p className="nebula-line-far nebula-focus-prev">{prevLine.text}</p>}
        {activeLine ? (
          <p key={`focus-${activeLineIdx}`} className="nebula-lyric-focus-active nebula-line-active">
            {activeLine.words?.length ? renderWords(activeLine, String(activeLineIdx)) : activeLine.text}
          </p>
        ) : (
          <p className="nebula-lyric-focus-active nebula-line-waiting">{t('Chuẩn bị hát…', 'Get ready…')}</p>
        )}
        {activeLine?.translation && (
          <p className="nebula-lyric-translation">{activeLine.translation}</p>
        )}
        {nextLine && nextLine !== activeLine && (
          <p className="nebula-line-dim nebula-focus-next">{nextLine.text}</p>
        )}
        {nextNext && (
          <p className="nebula-line-far nebula-focus-next">{nextNext.text}</p>
        )}
        {renderSpectrum('mt-5')}
      </div>
    );
  };

  const renderSpectrum = (extraClass = '') => {
    if (!visualizerEnabled || reduceMotion || !effectsActive) return null;
    return (
      <SpectrumVisualizer
        active={isPlaying}
        bars={22}
        width={220}
        height={40}
        className={`nebula-spectrum ${extraClass}`}
      />
    );
  };

  const renderQueue = () => (
    <div className="nebula-queue-list">
      {queue.length === 0 ? (
        <p className="nebula-queue-empty">{t('Hàng chờ đang trống', 'Your queue is empty')}</p>
      ) : (
        queue.slice(0, 40).map((queuedTrack, idx) => (
          <button
            key={`${queuedTrack.id}-${idx}`}
            type="button"
            className="nebula-queue-row"
            onClick={() => playTrack(queuedTrack, queue.slice(idx + 1), activePlaylistContextId)}
          >
            <span className="nebula-queue-art">
              {queuedTrack.coverUrl ? (
                <img src={queuedTrack.coverUrl} alt="" loading="lazy" draggable={false} />
              ) : (
                <Music2 className="w-4 h-4 text-white/40" />
              )}
            </span>
            <span className="nebula-queue-meta">
              <span className="nebula-queue-title">{queuedTrack.title}</span>
              <span className="nebula-queue-artist">{queuedTrack.artist}</span>
            </span>
            {queuedTrack.duration > 0 && (
              <span className="nebula-queue-dur">{formatDuration(queuedTrack.duration)}</span>
            )}
          </button>
        ))
      )}
    </div>
  );

  const rootClass = `nebula-root nebula-enter${liteMode ? ' nebula-lite' : ''}${
    effectsActive ? '' : ' nebula-calm'
  } fixed inset-0 z-[60] overflow-hidden select-none`;

  return (
    <div
      className={rootClass}
      data-testid="nebula-stage"
      data-layout={nebulaLayout}
      data-quality={nebulaQuality}
    >
      {/* Pre-blurred static cover backdrop (cheap: a single background-image, no runtime blur filter) */}
      {nebulaBackdropOn && backdropDataUrl && (
        <div
          className="nebula-backdrop"
          aria-hidden
          style={{ backgroundImage: `url("${backdropDataUrl}")` }}
        />
      )}
      {nebulaBackdropOn && !backdropDataUrl && currentTrack.coverUrl && (
        <div
          className="nebula-backdrop nebula-backdrop-fallback"
          aria-hidden
          style={{ backgroundImage: `url("${currentTrack.coverUrl}")` }}
        />
      )}
      <div className="nebula-tint" aria-hidden />
      {effectsActive && (
        <>
          <div className="nebula-orb-a" aria-hidden />
          <div className="nebula-orb-b" aria-hidden />
        </>
      )}
      <NebulaParticles
        active={nebulaStageOpen}
        enabled={effectsActive}
        reduceMotion={reduceMotion}
        quality={liteMode ? 'low' : nebulaQuality}
        themeKey={themePreset}
        className="z-[1]"
      />
      <div className="nebula-vignette" aria-hidden />

      {/* Top bar */}
      <header className="nebula-topbar">
        <div className="nebula-topbar-group">
          <button
            type="button"
            data-testid="nebula-close-btn"
            onClick={() => setNebulaStageOpen(false)}
            className="nebula-round-btn"
            aria-label={t('Đóng Nebula', 'Close Nebula')}
            title={t('Đóng (Esc)', 'Close (Esc)')}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          {nebulaShowClock && (
            <div className="nebula-topbar-clock">
              <span className="nebula-clock-hhmm">{clockHHMM}</span>
              <span className="nebula-clock-date">{dateString}</span>
            </div>
          )}
        </div>
        <div className="nebula-topbar-group">
          <span className="nebula-brand">
            <Waves className="w-3.5 h-3.5" />
            AURA NEBULA
          </span>
          <button
            type="button"
            data-testid="nebula-layout-toggle-btn"
            onClick={toggleLayout}
            className="nebula-pill-btn"
            title={t('Đổi bố cục lời bài hát', 'Switch lyric layout')}
          >
            {nebulaLayout === 'ambient' ? <Waves className="w-3.5 h-3.5" /> : <Type className="w-3.5 h-3.5" />}
            <span>{nebulaLayout === 'ambient' ? t('Ambient', 'Ambient') : t('Lyric Focus', 'Lyric Focus')}</span>
          </button>
          <button
            type="button"
            data-testid="nebula-search-btn"
            onClick={() => {
              setNebulaStageOpen(false);
              setCommandPaletteOpen(true);
            }}
            className="nebula-round-btn"
            aria-label={t('Tìm kiếm', 'Search')}
            title={t('Tìm kiếm (Ctrl+K)', 'Search (Ctrl+K)')}
          >
            <Search className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            data-testid="nebula-settings-btn"
            onClick={() => setSettingsOpen((v) => !v)}
            className={`nebula-round-btn ${settingsOpen ? 'is-active' : ''}`}
            aria-label={t('Tùy chỉnh Nebula', 'Nebula settings')}
            title={t('Tùy chỉnh Nebula', 'Nebula settings')}
          >
            <Palette className="w-[18px] h-[18px]" />
          </button>
        </div>
      </header>

      {/* Settings popover */}
      {settingsOpen && (
        <div ref={settingsRef} className="nebula-settings nebula-panel-solid">
          <div className="nebula-settings-title">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t('Tùy chỉnh Nebula', 'Nebula Studio')}</span>
          </div>
          <div className="nebula-settings-section">
            <div className="nebula-settings-label">{t('Màu chủ đề', 'Theme color')}</div>
            <div className="nebula-swatch-grid">
              {presetList.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.name}
                  onClick={() => setThemePreset(preset.id)}
                  className={`nebula-swatch ${normalizedTheme === preset.id ? 'is-active' : ''}`}
                  style={{ background: preset.swatch }}
                />
              ))}
            </div>
            <div className="nebula-settings-hint">{currentPresetMeta.name}</div>
          </div>
          <div className="nebula-settings-section">
            <NebulaToggle
              label={t('Đồng hồ lớn', 'Giant clock')}
              checked={nebulaShowClock}
              onChange={setNebulaShowClock}
            />
            <NebulaToggle
              label={t('Nền ảnh bìa mờ', 'Blurred album backdrop')}
              checked={nebulaBackdropOn}
              onChange={setNebulaBackdropOn}
            />
            <NebulaToggle
              label={t('Aura Sprite', 'Aura Sprite buddy')}
              checked={nebulaBuddiesOn}
              onChange={setNebulaBuddiesOn}
            />
            <NebulaToggle
              label={t('Sao & hiệu ứng', 'Star particles & effects')}
              checked={nebulaEffectsOn}
              onChange={setNebulaEffectsOn}
            />
            <NebulaToggle
              label={t('Phổ tần âm thanh', 'Audio spectrum')}
              checked={visualizerEnabled}
              onChange={setVisualizerEnabled}
            />
            <NebulaToggle
              label={t('Giảm chuyển động', 'Reduce motion')}
              checked={reduceMotion}
              onChange={setReduceMotion}
            />
          </div>
          <div className="nebula-settings-section">
            <div className="nebula-settings-label">{t('Chất lượng hiệu ứng', 'Effects quality')}</div>
            <div className="nebula-quality-grid">
              {QUALITY_LABELS.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setNebulaQuality(q.id)}
                  className={`nebula-quality-btn ${nebulaQuality === q.id ? 'is-active' : ''}`}
                >
                  {language === 'vi' ? q.vi : q.en}
                </button>
              ))}
            </div>
            {liteMode && (
              <div className="nebula-settings-hint">
                {t('Đã tự giảm hiệu ứng để giữ mượt trên thiết bị này.', 'Auto-reduced effects to stay smooth on this device.')}
              </div>
            )}
          </div>
          <div className="nebula-settings-section">
            <div className="nebula-settings-label">{t('Đồng bộ lời bài hát', 'Lyric sync')}</div>
            <div className="nebula-offset-row">
              <button
                type="button"
                className="nebula-quality-btn"
                onClick={() => changeLyricOffset(offsetSec - 0.25)}
                aria-label={t('Chậm hơn 0.25 giây', 'Earlier 0.25s')}
              >
                −
              </button>
              <span className="nebula-offset-value">
                {offsetSec > 0 ? `+${offsetSec.toFixed(2)}s` : `${offsetSec.toFixed(2)}s`}
              </span>
              <button
                type="button"
                className="nebula-quality-btn"
                onClick={() => changeLyricOffset(offsetSec + 0.25)}
                aria-label={t('Nhanh hơn 0.25 giây', 'Later 0.25s')}
              >
                +
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main stage */}
      <main className={`nebula-main nebula-layout-${nebulaLayout}`}>
        <section className="nebula-left">
          <div
            ref={heroRef}
            className="nebula-hero"
            onMouseMove={onHeroMove}
            onMouseLeave={resetTilt}
          >
            <div ref={heroPulseRef} className="nebula-hero-pulse">
              <div className="nebula-cover-glow" aria-hidden />
              <div className="nebula-cover-wrap">
                <div className="nebula-tilt" style={tiltStyle}>
                  {upNext
                    .map((queuedTrack, qi) => ({ queuedTrack, qi }))
                    .reverse()
                    .map(({ queuedTrack, qi }) =>
                      queuedTrack.coverUrl ? (
                        <div
                          key={`${queuedTrack.id}-${qi}`}
                          className="nebula-stack-card"
                          style={{
                            transform:
                              qi === 0
                                ? 'rotate(4deg) translate(16px, -10px) scale(0.93)'
                                : 'rotate(-4.5deg) translate(-16px, 12px) scale(0.96)',
                            opacity: qi === 0 ? 0.5 : 0.72,
                          }}
                        >
                          <img src={queuedTrack.coverUrl} alt="" loading="lazy" draggable={false} />
                        </div>
                      ) : null
                    )}
                  <div className="nebula-cover-frame">
                    {currentTrack.coverUrl ? (
                      <img
                        src={currentTrack.coverUrl}
                        alt={currentTrack.title}
                        className="nebula-cover-img"
                        draggable={false}
                      />
                    ) : (
                      <div className="nebula-cover-placeholder">
                        <Music2 className="w-12 h-12 text-white/40" />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="nebula-meta">
            <div className="nebula-meta-text">
              <h1 className="nebula-title">{currentTrack.title}</h1>
              <p className="nebula-artist">{currentTrack.artist}</p>
            </div>
            <div className="nebula-meta-actions">
              <button
                type="button"
                data-testid="nebula-like-btn"
                onClick={() => toggleFavorite(currentTrack)}
                className={`nebula-icon-btn ${isLiked ? 'is-liked' : ''}`}
                aria-label={isLiked ? t('Bỏ yêu thích', 'Unlike') : t('Yêu thích', 'Like')}
              >
                <Heart className="w-[18px] h-[18px]" fill={isLiked ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen((v) => !v)}
                className="nebula-icon-btn"
                aria-label={t('Tùy chọn', 'More options')}
              >
                <MoreVertical className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        </section>

        <section className="nebula-right">
          <div className="nebula-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={panelTab === 'queue'}
              data-testid="nebula-tab-queue"
              onClick={() => setPanelTab('queue')}
              className={`nebula-tab ${panelTab === 'queue' ? 'is-active' : ''}`}
            >
              <span>{t('HÀNG CHỜ', 'QUEUE')}</span>
              {queue.length > 0 && <span className="nebula-tab-count">{queue.length}</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={panelTab === 'lyrics'}
              data-testid="nebula-tab-lyrics"
              onClick={() => setPanelTab('lyrics')}
              className={`nebula-tab ${panelTab === 'lyrics' ? 'is-active' : ''}`}
            >
              <span>{t('LỜI BÀI HÁT', 'LYRICS')}</span>
            </button>
          </div>
          <div className="nebula-panel-body">
            {panelTab === 'lyrics' ? (
              <div className="nebula-lyrics-area">
                <div className="nebula-lyrics-fade">
                  {nebulaLayout === 'lyric_focus' ? renderFocusLyrics() : renderAmbientLyrics()}
                </div>
              </div>
            ) : (
              renderQueue()
            )}
          </div>
        </section>
      </main>

      {/* Aura Sprite buddy */}
      {nebulaBuddiesOn && (
        <div className="nebula-orb-wrap">
          {orbQuip && (
            <div key={orbKey} className="nebula-bubble">
              {orbQuip}
            </div>
          )}
          <div className="nebula-orb-float">
            <div className="nebula-sat-orbit" aria-hidden>
              <span />
            </div>
            <button
              type="button"
              data-testid="nebula-orb-btn"
              onClick={handleOrbClick}
              className="nebula-orb"
              aria-label="Aura Sprite"
            >
              <span className="nebula-orb-face" aria-hidden>
                <span className="nebula-orb-eye" />
                <span className="nebula-orb-eye" />
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Spinning disc (desktop) */}
      <div className={`nebula-disc ${isPlaying ? '' : 'nebula-paused'}`} aria-hidden>
        <div className="nebula-disc-groove" />
        {currentTrack.coverUrl && <img src={currentTrack.coverUrl} alt="" draggable={false} />}
        <span className="nebula-disc-hole" />
      </div>

      {/* Floating capsule dock */}
      <footer className="nebula-dock" data-testid="nebula-dock">
        <div className="nebula-dock-transport">
          <button
            type="button"
            className={`nebula-dock-btn ${shuffle ? 'is-on' : ''}`}
            onClick={toggleShuffle}
            aria-label={t('Phát ngẫu nhiên', 'Shuffle')}
            title={t('Phát ngẫu nhiên (S)', 'Shuffle (S)')}
          >
            <Shuffle className="w-[17px] h-[17px]" />
          </button>
          <button
            type="button"
            className="nebula-dock-btn"
            onClick={playPrev}
            aria-label={t('Bài trước', 'Previous')}
            title={t('Bài trước (P)', 'Previous (P)')}
          >
            <SkipBack className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            data-testid="nebula-play-btn"
            className="nebula-playbtn"
            onClick={togglePlayPause}
            aria-label={isPlaying ? t('Tạm dừng', 'Pause') : t('Phát', 'Play')}
          >
            {isBuffering ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5" fill="currentColor" />
            ) : (
              <Play className="w-5 h-5 ml-0.5" fill="currentColor" />
            )}
          </button>
          <button
            type="button"
            className="nebula-dock-btn"
            onClick={playNext}
            aria-label={t('Bài kế tiếp', 'Next')}
            title={t('Bài kế tiếp (N)', 'Next (N)')}
          >
            <SkipForward className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            className={`nebula-dock-btn ${repeatMode !== 'off' ? 'is-on' : ''}`}
            onClick={cycleRepeatMode}
            aria-label={t('Chế độ lặp', 'Repeat')}
            title={t('Lặp lại (R)', 'Repeat (R)')}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="w-[17px] h-[17px]" />
            ) : (
              <Repeat className="w-[17px] h-[17px]" />
            )}
          </button>
        </div>

        <div className="nebula-dock-divider" />

        <div className="nebula-dock-chip">
          <div className={`nebula-mini-disc ${isPlaying ? '' : 'nebula-paused'}`}>
            {currentTrack.coverUrl && <img src={currentTrack.coverUrl} alt="" draggable={false} />}
          </div>
          <div className="nebula-chip-info">
            <div className="nebula-chip-title">{currentTrack.title}</div>
            <div className="nebula-chip-artist">{currentTrack.artist}</div>
            <div className="nebula-chip-scrub">
              <span ref={dockTimeLeftRef} className="nebula-chip-time">
                0:00
              </span>
              <div
                ref={dockBarRef}
                className="nebula-progress"
                role="slider"
                aria-label={t('Tiến độ bài hát', 'Seek')}
                aria-valuemin={0}
                aria-valuemax={Math.round(effectiveDuration)}
                tabIndex={0}
                onPointerDown={(e) => {
                  dockDragRef.current = e.pointerId;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  seekDockAtClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (dockDragRef.current === e.pointerId) seekDockAtClientX(e.clientX);
                }}
                onPointerUp={(e) => {
                  if (dockDragRef.current === e.pointerId) {
                    dockDragRef.current = null;
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                  }
                }}
                onPointerCancel={() => {
                  dockDragRef.current = null;
                }}
              >
                <div className="nebula-progress-track">
                  <div ref={dockFillRef} className="nebula-progress-fill" />
                </div>
              </div>
              <span ref={dockTimeRightRef} className="nebula-chip-time">
                0:00
              </span>
            </div>
          </div>
        </div>

        <div className="nebula-dock-divider" />

        <div className="nebula-dock-actions">
          <button
            type="button"
            className={`nebula-dock-btn nebula-dock-action ${isLiked ? 'is-liked' : ''}`}
            onClick={() => toggleFavorite(currentTrack)}
            aria-label={isLiked ? t('Bỏ yêu thích', 'Unlike') : t('Yêu thích', 'Like')}
            title={t('Yêu thích (L)', 'Like (L)')}
          >
            <Heart className="w-[17px] h-[17px]" fill={isLiked ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            className={`nebula-dock-btn nebula-dock-action ${panelTab === 'queue' ? 'is-boxed' : ''}`}
            onClick={() => setPanelTab((tab) => (tab === 'queue' ? 'lyrics' : 'queue'))}
            aria-label={t('Hàng chờ', 'Queue')}
            title={t('Hàng chờ', 'Queue')}
          >
            <ListMusic className="w-[17px] h-[17px]" />
          </button>
          <button
            type="button"
            className={`nebula-dock-btn nebula-dock-action ${panelTab === 'lyrics' ? 'is-boxed' : ''}`}
            onClick={() => setPanelTab('lyrics')}
            aria-label={t('Lời bài hát', 'Lyrics')}
            title={t('Lời bài hát', 'Lyrics')}
          >
            <Type className="w-[17px] h-[17px]" />
          </button>
          <button
            type="button"
            className="nebula-dock-btn nebula-dock-action hidden sm:inline-flex"
            onClick={() => void handleShareLyric()}
            aria-label={t('Chia sẻ lời bài hát', 'Share lyric card')}
            title={t('Tạo ảnh lời bài hát', 'Share lyric card')}
          >
            <Share2 className="w-[17px] h-[17px]" />
          </button>
          <button
            type="button"
            className="nebula-dock-btn nebula-dock-action hidden lg:inline-flex"
            onClick={toggleMute}
            aria-label={isMuted ? t('Bật tiếng', 'Unmute') : t('Tắt tiếng', 'Mute')}
            title={t('Tắt/bật tiếng (M)', 'Mute (M)')}
          >
            {isMuted ? <VolumeX className="w-[17px] h-[17px]" /> : <Volume2 className="w-[17px] h-[17px]" />}
          </button>
          <input
            type="range"
            className="hidden xl:block aura-slider w-16"
            min={0}
            max={1}
            step={0.01}
            value={isMuted ? 0 : volume}
            aria-label={t('Âm lượng', 'Volume')}
            onChange={(e) => {
              const next = Number(e.target.value);
              if (isMuted && next > 0) toggleMute();
              setVolume(next);
            }}
          />
          <button
            type="button"
            className="nebula-dock-btn nebula-dock-action hidden md:inline-flex"
            onClick={() => setNebulaStageOpen(false)}
            aria-label={t('Đóng Nebula', 'Close Nebula')}
            title={t('Đóng (Esc)', 'Close (Esc)')}
          >
            <X className="w-[17px] h-[17px]" />
          </button>
        </div>
      </footer>
    </div>
  );
});
