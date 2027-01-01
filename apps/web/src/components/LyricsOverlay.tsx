import {
  ALCHEMY_RECIPE_META,
  findActiveLyricLine,
  formatLrcTimestamp,
  transitionGuardFloor,
  type ClickMixStyle,
  type LyricLine,
  type LyricsPayload,
  type Track,
} from '@auramix/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlignCenter,
  ArrowDownToLine,
  CheckSquare,
  Compass,
  Disc3,
  FastForward,
  FileDown,
  Flame,
  Heart,
  Languages,
  ListMusic,
  Loader2,
  MicOff,
  Minimize2,
  Pause,
  PencilLine,
  Play,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { getOfflineLyricsIfSaved } from '../storage/offlineVault';
import { profileStorage } from '../storage/profile';
import { useAuraStore } from '../store/useAuraStore';
import { extractFourDominantColors, type RgbVec3 } from '../utils/colorExtractor';
import { tx } from '../utils/i18n';
import { exportShareLyricCard } from '../utils/lyricCardExporter';
import { clampAccentForObsidian, pickMostVibrantPair } from '../utils/themeEngine';
import { formatDuration } from './CamelotPill';
import { DualCoverFusionStage } from './DualCoverFusionStage';
import { FullStageLyricLine } from './FullStageLyricLine';
import { LyricStudio } from './LyricStudio';
import { SaveTrackButton } from './SaveTrackToPlaylist';
import { WebGLFluidBackground } from './WebGLFluidBackground';
import './LyricsOverlay.css';

type StageMode = 'cover_flow' | 'full_lyrics';

function centerLyric(scroller: HTMLDivElement, line: HTMLDivElement, behavior: ScrollBehavior) {
  const top = line.offsetTop - (scroller.clientHeight - line.offsetHeight) / 2;
  scroller.scrollTo({ top, behavior });
}

function rgbStr([r, g, b]: [number, number, number], alpha = 1): string {
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function lerpVec(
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

/** Evaluates quadratic Bezier point B(t) on M (x0,y0) Q (cx,cy) (x1,y1) */
function quadBezierPoint(
  t: number,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number
): { x: number; y: number } {
  const u = Math.max(0, Math.min(1, t));
  const inv = 1 - u;
  return {
    x: inv * inv * x0 + 2 * inv * u * cx + u * u * x1,
    y: inv * inv * y0 + 2 * inv * u * cy + u * u * y1,
  };
}

export const LyricsOverlay = React.memo(function LyricsOverlay() {
  const {
    lyricsOpen,
    setLyricsOpen,
    showDualLangLyrics,
    setShowDualLangLyrics,
    playlists,
    activePlaylistContextId,
    activePlaylistId,
    currentTrack,
    queue,
    isPlaying,
    isBuffering,
    shuffle,
    repeatMode,
    duration,
    volume,
    isMuted,
    isTransitioning,
    transitionHeld,
    activeRecipe,
    outgoingTrack,
    incomingTrack,
    upcomingTransition,
    clickMixStyle,
    setClickMixStyle,
    clickMixHotDrop,
    setClickMixHotDrop,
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
    jumpToTransitionPreview,
    dsp,
    updateDsp,
    showToast,
    isLiked,
    toggleFavorite,
    lyricsOffsetSec,
    setLyricsOffsetSec,
    lyricsTranslateLang,
    setLyricsTranslateLang,
    downloadTrackToComputer,
    language,
  } = useAuraStore(
    useShallow((s) => ({
      lyricsOpen: s.lyricsOpen,
      setLyricsOpen: s.setLyricsOpen,
      showDualLangLyrics: s.showDualLangLyrics,
      setShowDualLangLyrics: s.setShowDualLangLyrics,
      playlists: s.playlists,
      activePlaylistContextId: s.activePlaylistContextId,
      activePlaylistId: s.activePlaylistId,
      currentTrack: s.currentTrack,
      queue: s.queue,
      isPlaying: s.isPlaying,
      isBuffering: s.isBuffering,
      shuffle: s.shuffle,
      repeatMode: s.repeatMode,
      duration: s.duration,
      volume: s.volume,
      isMuted: s.isMuted,
      isTransitioning: s.isTransitioning,
      transitionHeld: s.transitionHeld,
      activeRecipe: s.activeRecipe,
      outgoingTrack: s.outgoingTrack,
      incomingTrack: s.incomingTrack,
      upcomingTransition: s.upcomingTransition,
      clickMixStyle: s.clickMixStyle,
      setClickMixStyle: s.setClickMixStyle,
      clickMixHotDrop: s.clickMixHotDrop,
      setClickMixHotDrop: s.setClickMixHotDrop,
      reduceMotion: s.reduceMotion,
      playTrack: s.playTrack,
      togglePlayPause: s.togglePlayPause,
      playNext: s.playNext,
      playPrev: s.playPrev,
      seekTo: s.seekTo,
      toggleShuffle: s.toggleShuffle,
      cycleRepeatMode: s.cycleRepeatMode,
      setVolume: s.setVolume,
      toggleMute: s.toggleMute,
      jumpToTransitionPreview: s.jumpToTransitionPreview,
      dsp: s.dsp,
      updateDsp: s.updateDsp,
      showToast: s.showToast,
      isLiked: Boolean(
        s.currentTrack &&
          (s.favoriteKeySet.has(s.currentTrack.id) ||
            (s.currentTrack.streamId && s.favoriteKeySet.has(s.currentTrack.streamId)))
      ),
      toggleFavorite: s.toggleFavorite,
      lyricsOffsetSec: s.lyricsOffsetSec,
      setLyricsOffsetSec: s.setLyricsOffsetSec,
      lyricsTranslateLang: s.lyricsTranslateLang,
      setLyricsTranslateLang: s.setLyricsTranslateLang,
      downloadTrackToComputer: s.downloadTrackToComputer,
      language: s.language,
    }))
  );

  const [stageMode, setStageMode] = useState<StageMode>('cover_flow');
  const [showQueueCard, setShowQueueCard] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1500 : false
  );
  const [useFluidShader, setUseFluidShader] = useState(false);
  const [clockDate, setClockDate] = useState(() => new Date());
  const lyricsId = currentTrack?.streamId || currentTrack?.id || '';
  const [loadedLyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const lyrics = loadedLyrics?.trackId === lyricsId ? loadedLyrics : null;
  const hasTimedLyrics = Boolean(lyrics?.lines.length && (lyrics.syncType === 'line' || lyrics.syncType === 'syllable'));
  const [studioTrack, setStudioTrack] = useState<string | null>(null);
  const [reloadLyrics, setReloadLyrics] = useState(0);
  const [activeLineIdx, setActiveLineIdx] = useState<number>(-1);
  const [palette, setPalette] = useState<[RgbVec3, RgbVec3, RgbVec3, RgbVec3]>([
    [0.9, 0.72, 0.34],
    [0.24, 0.25, 0.34],
    [0.64, 0.42, 0.2],
    [0.14, 0.16, 0.24],
  ]);
  const [coverRgbA, setCoverRgbA] = useState<[number, number, number]>([226, 178, 86]);
  const [coverRgbB, setCoverRgbB] = useState<[number, number, number]>([116, 146, 214]);
  const [nextCoverRgb, setNextCoverRgb] = useState<[number, number, number]>([96, 165, 250]);

  const [manualScrollYield, setManualScrollYield] = useState(false);
  const [shareSelectMode, setShareSelectMode] = useState(false);
  const [selectedLineIndices, setSelectedLineIndices] = useState<Set<number>>(new Set());
  const [translatingLyrics, setTranslatingLyrics] = useState(false);

  const arcSvgRef = useRef<SVGSVGElement>(null);
  const arcPlayedPathRef = useRef<SVGPathElement>(null);
  const arcOrbGlowRef = useRef<SVGCircleElement>(null);
  const arcOrbCoreRef = useRef<SVGCircleElement>(null);
  const arcTimeLeftRef = useRef<SVGTextElement>(null);
  const arcTimeRightRef = useRef<SVGTextElement>(null);
  const dockBarRef = useRef<HTMLDivElement>(null);
  const dockFillRef = useRef<HTMLDivElement>(null);
  const dockTimeLeftRef = useRef<HTMLSpanElement>(null);
  const dockTimeRightRef = useRef<HTMLSpanElement>(null);
  const lyricScrollerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const wordRefs = useRef<Array<Array<HTMLSpanElement | null>>>([]);
  const meterRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const lastCenteredLine = useRef<{ scroller: HTMLDivElement; lyrics: LyricsPayload | null; index: number } | null>(null);
  const manualYieldTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const manualYieldRef = useRef(false);
  const arcDragPointerRef = useRef<number | null>(null);
  const dockDragPointerRef = useRef<number | null>(null);

  const registerLyricRow = useCallback((index: number, row: HTMLDivElement | null) => {
    lineRefs.current[index] = row;
  }, []);
  const registerLyricWord = useCallback((index: number, wordIndex: number, word: HTMLSpanElement | null) => {
    (wordRefs.current[index] ??= [])[wordIndex] = word;
  }, []);
  const registerLyricMeter = useCallback((index: number, meter: HTMLSpanElement | null) => {
    meterRefs.current[index] = meter;
  }, []);

  const activateLyric = useCallback((line: LyricLine, index: number) => {
    if (shareSelectMode) {
      setSelectedLineIndices((previous) => {
        const next = new Set(previous);
        if (next.has(index)) next.delete(index);
        else if (next.size < 5) next.add(index);
        return next;
      });
    } else {
      seekTo(Math.max(0, line.startTime - useAuraStore.getState().lyricsOffsetSec));
    }
  }, [seekTo, shareSelectMode]);

  // Close Full-Screen Stage cleanly on Escape
  useEffect(() => {
    if (!lyricsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        if (studioTrack) setStudioTrack(null);
        else setLyricsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lyricsOpen, setLyricsOpen, studioTrack]);

  // Live clock update (every 10s so HH:MM stays exact with zero overhead)
  useEffect(() => {
    if (!lyricsOpen) return;
    setClockDate(new Date());
    const id = setInterval(() => setClockDate(new Date()), 10000);
    return () => clearInterval(id);
  }, [lyricsOpen]);

  // Extract cover palette & load synced lyrics for active track
  useEffect(() => {
    if (!currentTrack) return;
    let cancelled = false;

    void extractFourDominantColors(currentTrack.coverUrl).then((colors) => {
      if (cancelled) return;
      setPalette(colors);
      const [prim, sec] = pickMostVibrantPair(colors);
      setCoverRgbA(clampAccentForObsidian(prim, [226, 178, 86]));
      setCoverRgbB(clampAccentForObsidian(sec, [116, 146, 214]));
    });

    return () => { cancelled = true; };
  }, [currentTrack?.id, currentTrack?.coverUrl]);

  const [translatedForKey, setTranslatedForKey] = useState<string | null>(null);

  useEffect(() => {
    if (!lyricsOpen || !currentTrack) return;
    const track = currentTrack;
    const controller = new AbortController();
    setActiveLineIdx(-1);
    setSelectedLineIndices(new Set());
    setLyrics(null);
    setTranslatedForKey(null);
    const rawOffset = profileStorage.getItem(`auramix.lyricsOffset.${lyricsId}`);
    const parsedOffset = rawOffset !== null ? Number(rawOffset) : 0;
    useAuraStore.setState({
      lyricsOffsetSec: Number.isFinite(parsedOffset) ? Math.max(-5, Math.min(5, Math.round(parsedOffset * 4) / 4)) : 0,
    });
    const loadLyrics = async () => {
      try {
        const query = new URLSearchParams({
          id: lyricsId, title: track.title, artist: track.artist, album: track.album, duration: String(track.duration),
        });
        const resp = await fetch(`/api/lyrics?${query}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) });
        if (resp.ok) {
          const payload = await resp.json() as LyricsPayload;
          if (!controller.signal.aborted) setLyrics(payload);
          return;
        }
      } catch { /* Load the saved copy if the source cannot be reached. */ }
      if (controller.signal.aborted) return;
      const offline = await getOfflineLyricsIfSaved(track.id).catch(() => null);
      if (!controller.signal.aborted) setLyrics(offline
        ? { ...offline, trackId: lyricsId }
        : { trackId: lyricsId, lines: [], source: 'AuraMix', syncType: 'instrumental' });
    };

    void loadLyrics();
    return () => controller.abort();
  }, [lyricsOpen, lyricsId, currentTrack?.title, currentTrack?.duration, reloadLyrics]);

  // Auto-translate foreign lyrics into chosen target language when dual-language mode is active
  // (and re-translate cleanly whenever the user switches lyricsTranslateLang!)
  useEffect(() => {
    if (
      !lyricsOpen ||
      !showDualLangLyrics ||
      !lyrics || lyrics.customLrc ||
      lyrics.syncType === 'instrumental' ||
      lyrics.lines.length === 0
    ) {
      return;
    }
    const expectedKey = `${lyrics.trackId}:${lyricsTranslateLang}`;
    if (translatedForKey === expectedKey) {
      return;
    }

    let cancelled = false;
    setTranslatingLyrics(true);
    const cleanPayload: LyricsPayload = {
      ...lyrics,
      lines: lyrics.lines.map(({ translation: _prevTranslation, ...rest }) => rest),
    };
    void fetch('/api/lyrics/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trackId: lyrics.trackId,
        targetLang: lyricsTranslateLang,
        payload: cleanPayload,
      }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<LyricsPayload>) : null))
      .then((enriched) => {
        if (!cancelled && enriched?.lines?.length) {
          setTranslatedForKey(expectedKey);
          setLyrics(enriched);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setTranslatingLyrics(false);
      });

    return () => {
      cancelled = true;
    };
  }, [lyricsOpen, showDualLangLyrics, lyrics, lyricsTranslateLang, translatedForKey]);

  const targetOutgoing = outgoingTrack ?? currentTrack;
  const targetIncoming = incomingTrack ?? queue[0] ?? null;

  useEffect(() => {
    if (!targetIncoming?.coverUrl) return;
    let cancelled = false;
    void extractFourDominantColors(targetIncoming.coverUrl).then((colors) => {
      if (cancelled) return;
      const [prim] = pickMostVibrantPair(colors);
      setNextCoverRgb(clampAccentForObsidian(prim, [96, 165, 250]));
    });
    return () => {
      cancelled = true;
    };
  }, [targetIncoming?.coverUrl]);

  const trackId = currentTrack?.id;
  const trackDuration = currentTrack?.duration;
  useEffect(() => {
    if (!lyricsOpen || !trackId) return;
    const playbackTrackId = trackId;
    const timedLines = lyrics && lyrics.syncType !== 'plain' && lyrics.syncType !== 'instrumental'
      ? lyrics.lines : [];
    let frame = 0;
    let lastLyricTime: number | undefined;
    let lastLine = -2;
    let lineProgress = -1;
    let wordProgress: number[] = [];
    let lastRatio = -1;
    let lastSecond = -1;
    let lastDuration = -1;

    function schedule() {
      if (!frame && !document.hidden) frame = requestAnimationFrame(update);
    }

    function update() {
      frame = 0;
      if (document.hidden) return;
      const state = useAuraStore.getState();
      const engine = getGlobalAudioEngine();
      const liveTime = engine?.getActiveCurrentTime() ?? state.currentTime;
      const duration = Math.max(1, state.duration || trackDuration || 1);
      const ratio = Math.round(Math.min(1, Math.max(0, liveTime / duration)) * 10_000) / 10_000;

      if (ratio !== lastRatio) {
        lastRatio = ratio;
        if (stageMode === 'cover_flow') {
          arcPlayedPathRef.current?.setAttribute('stroke-dasharray', `${ratio * 100} 100`);
          const point = quadBezierPoint(ratio, 28, 16, 340, 62, 652, 16);
          for (const orb of [arcOrbGlowRef.current, arcOrbCoreRef.current]) {
            orb?.setAttribute('cx', point.x.toFixed(2));
            orb?.setAttribute('cy', point.y.toFixed(2));
          }
        }
        if (dockFillRef.current) dockFillRef.current.style.transform = `scaleX(${ratio})`;
      }
      const second = Math.floor(liveTime);
      if (second !== lastSecond || duration !== lastDuration) {
        lastSecond = second;
        lastDuration = duration;
        const elapsed = formatDuration(liveTime);
        const remaining = `-${formatDuration(Math.max(0, duration - liveTime))}`;
        if (arcTimeLeftRef.current) arcTimeLeftRef.current.textContent = elapsed;
        if (arcTimeRightRef.current) arcTimeRightRef.current.textContent = remaining;
        if (dockTimeLeftRef.current) dockTimeLeftRef.current.textContent = elapsed;
        if (dockTimeRightRef.current) dockTimeRightRef.current.textContent = remaining;
      }

      if (timedLines.length) {
        const rawTime = engine ? engine.getTrackPlaybackTime(playbackTrackId) : state.currentTime;
        const time = rawTime === null ? -1 : rawTime + state.lyricsOffsetSec;
        if (time !== lastLyricTime) {
          lastLyricTime = time;
          const index = findActiveLyricLine(timedLines, time);
          if (index !== lastLine) {
            lastLine = index;
            lineProgress = -1;
            wordProgress = [];
            setActiveLineIdx(index);
          }
          if (stageMode === 'full_lyrics' && index >= 0) {
            const line = timedLines[index]!;
            const fraction = (time - line.startTime) / Math.max(0.001, line.endTime - line.startTime);
            const progress = Math.round(Math.max(0, Math.min(1, fraction)) * 1000) / 1000;
            const meter = meterRefs.current[index];
            if (meter && progress !== lineProgress) {
              meter.style.transform = `scaleX(${progress})`;
              lineProgress = progress;
            }
            line.words?.forEach((word, wordIndex) => {
              const span = wordRefs.current[index]?.[wordIndex];
              const fraction = (time - word.startTime) / Math.max(0.001, word.endTime - word.startTime);
              const percent = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
              if (span && percent !== wordProgress[wordIndex]) {
                span.style.setProperty('--word-fill', `${percent}%`);
                wordProgress[wordIndex] = percent;
              }
            });
          }
        }
      }

      if (state.isPlaying) schedule();
    }

    const unsubscribe = useAuraStore.subscribe((state, prev) => {
      if (state.isPlaying !== prev.isPlaying || state.currentTime !== prev.currentTime ||
          state.duration !== prev.duration || state.lyricsOffsetSec !== prev.lyricsOffsetSec) schedule();
    });
    document.addEventListener('visibilitychange', schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [lyricsOpen, lyrics, stageMode, trackId, trackDuration]);

  useLayoutEffect(() => {
    const scroller = lyricScrollerRef.current;
    const row = lineRefs.current[activeLineIdx];
    if (!lyricsOpen || stageMode !== 'full_lyrics' || manualScrollYield || !scroller || !row) return;
    const last = lastCenteredLine.current;
    const instant = reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      last?.scroller !== scroller || last.lyrics !== lyrics || Math.abs(last.index - activeLineIdx) > 3;
    lastCenteredLine.current = { scroller, lyrics, index: activeLineIdx };
    centerLyric(scroller, row, instant ? 'instant' : 'smooth');
  }, [lyricsOpen, stageMode, lyrics, activeLineIdx, manualScrollYield, reduceMotion, showDualLangLyrics]);

  useEffect(() => {
    const scroller = lyricScrollerRef.current;
    if (!lyricsOpen || stageMode !== 'full_lyrics' || !scroller) return;
    const observer = new ResizeObserver(() => {
      const centered = lastCenteredLine.current;
      if (manualYieldRef.current || centered?.scroller !== scroller) return;
      const row = lineRefs.current[centered.index];
      if (row) centerLyric(scroller, row, 'instant');
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [lyricsOpen, lyricsId, stageMode]);

  useEffect(() => {
    manualYieldRef.current = false;
    setManualScrollYield(false);
    return () => {
      if (manualYieldTimeoutRef.current) clearTimeout(manualYieldTimeoutRef.current);
      lastCenteredLine.current = null;
    };
  }, [lyricsOpen, lyricsId, stageMode]);

  // Build 5-card Cover-Flow Slots: [prev2, prev1, currentTrack, next1, next2]
  const coverFlowSlots = useMemo(() => {
    if (!currentTrack) return [];
    const ctxPl =
      playlists.find((p) => p.id === activePlaylistContextId) ??
      playlists.find((p) => p.id === activePlaylistId) ??
      playlists[0];
    const plTracks = ctxPl?.tracks ?? [];
    const curIdx = plTracks.findIndex((t) => t.id === currentTrack.id);

    const pickPrev = (back: number): Track => {
      if (curIdx >= back) return plTracks[curIdx - back]!;
      if (plTracks.length > 0) {
        return plTracks[(curIdx - back + plTracks.length * 4) % plTracks.length]!;
      }
      return queue[back] ?? currentTrack;
    };

    const next1 = queue[0] ?? (curIdx >= 0 && plTracks.length > 0 ? plTracks[(curIdx + 1) % plTracks.length]! : currentTrack);
    const next2 = queue[1] ?? (curIdx >= 0 && plTracks.length > 1 ? plTracks[(curIdx + 2) % plTracks.length]! : next1);
    const prev1 = pickPrev(1);
    const prev2 = pickPrev(2);

    return [
      { offset: -2 as const, track: prev2, contextId: ctxPl?.id ?? null },
      { offset: -1 as const, track: prev1, contextId: ctxPl?.id ?? null },
      { offset: 0 as const, track: currentTrack, contextId: ctxPl?.id ?? null },
      { offset: 1 as const, track: next1, contextId: ctxPl?.id ?? null },
      { offset: 2 as const, track: next2, contextId: ctxPl?.id ?? null },
    ];
  }, [currentTrack, playlists, activePlaylistContextId, activePlaylistId, queue]);

  if (!lyricsOpen || !currentTrack) return null;

  const currentTime = useAuraStore.getState().currentTime;
  const effectiveDuration = Math.max(1, duration || currentTrack.duration || 1);
  const progressRatio = Math.max(0, Math.min(1, currentTime / effectiveDuration));
  const remainingSec = Math.max(0, effectiveDuration - currentTime);

  const overlapSec = upcomingTransition?.overlapSeconds ?? 5;
  const guardFloor = transitionGuardFloor(effectiveDuration, currentTrack.realEnd);
  const effectiveCueOut =
    currentTrack.cueOut && currentTrack.cueOut >= guardFloor && currentTrack.cueOut <= effectiveDuration
      ? currentTrack.cueOut
      : Math.max(guardFloor, effectiveDuration - 6.5);
  const mixTriggerRatio = Math.max(
    0,
    Math.min(0.98, Math.max(guardFloor, effectiveCueOut - overlapSec) / effectiveDuration)
  );

  // Morph atmospheric backdrop toward incoming song during active transitions.
  // Kept binary: per-tick progress lerping forced the whole fullscreen tree to re-render at 4 Hz.
  const mixAmt = isTransitioning ? 1 : 0;
  const stagePrimaryRgb = mixAmt > 0.01 ? lerpVec(coverRgbA, nextCoverRgb, mixAmt) : coverRgbA;
  const stageTopRgb = mixAmt > 0.01 ? lerpVec(coverRgbB, coverRgbA, mixAmt * 0.6) : coverRgbB;

  const clockHHMM = `${clockDate.getHours().toString().padStart(2, '0')}:${clockDate
    .getMinutes()
    .toString()
    .padStart(2, '0')}`;
  const dateString = clockDate.toLocaleDateString(language === 'vi' ? 'vi-VN' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const activeLyricText =
    activeLineIdx >= 0 && lyrics?.lines[activeLineIdx]?.text
      ? lyrics.lines[activeLineIdx]!.text
      : lyrics?.lines[0]?.text ?? `${currentTrack.title} — ${currentTrack.artist}`;

  const activeRomanOrTrans =
    showDualLangLyrics && activeLineIdx >= 0
      ? lyrics?.lines[activeLineIdx]?.translation || lyrics?.lines[activeLineIdx]?.romanized || null
      : null;

  const liveRecipeKey = activeRecipe ?? upcomingTransition?.recipe ?? null;
  const liveRecipeBadge = liveRecipeKey
    ? ALCHEMY_RECIPE_META[liveRecipeKey]?.badge ?? 'Alchemy'
    : 'Velvet Wash';

  // Curved SVG Arc Geometry: M 28,16 Q 340,62 652,16 (width 680, height 72)
  const arcOrb = quadBezierPoint(progressRatio, 28, 16, 340, 62, 652, 16);

  const seekArcAtClientX = (clientX: number) => {
    const rect = arcSvgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const padRatio = 28 / 680;
    const raw = (clientX - rect.left) / rect.width;
    const norm = Math.max(0, Math.min(1, (raw - padRatio) / (1 - 2 * padRatio)));
    seekTo(norm * effectiveDuration);
  };

  const seekDockAtClientX = (clientX: number) => {
    const rect = dockBarRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    seekTo(ratio * effectiveDuration);
  };

  const handleJumpToSlot = (slotTrack: Track, ctxId: string | null) => {
    if (slotTrack.id === currentTrack.id) {
      togglePlayPause();
      return;
    }
    const ctxPl = playlists.find((p) => p.id === ctxId);
    if (ctxPl) {
      const idx = ctxPl.tracks.findIndex((t) => t.id === slotTrack.id);
      if (idx >= 0) {
        playTrack(slotTrack, ctxPl.tracks.slice(idx + 1), ctxPl.id);
        return;
      }
    }
    playTrack(slotTrack, queue.filter((t) => t.id !== slotTrack.id), ctxId);
  };

  const handleUserScroll = () => {
    if (!lyrics || lyrics.syncType === 'plain' || lyrics.syncType === 'instrumental') return;
    if (!manualYieldRef.current) {
      const scroller = lyricScrollerRef.current;
      if (scroller) scroller.scrollTo({ top: scroller.scrollTop, behavior: 'instant' });
      manualYieldRef.current = true;
      setManualScrollYield(true);
    }
    if (manualYieldTimeoutRef.current) clearTimeout(manualYieldTimeoutRef.current);
    manualYieldTimeoutRef.current = setTimeout(() => {
      manualYieldRef.current = false;
      setManualScrollYield(false);
    }, 6500);
  };

  const handleResync = () => {
    if (manualYieldTimeoutRef.current) clearTimeout(manualYieldTimeoutRef.current);
    manualYieldRef.current = false;
    setManualScrollYield(false);
  };

  const handleExportCard = async () => {
    if (!lyrics) return;
    const chosen = [...selectedLineIndices]
      .sort((a, b) => a - b)
      .map((idx) => lyrics.lines[idx]?.text)
      .filter((x): x is string => Boolean(x));
    const fallbackLines = lyrics.lines.slice(0, 3).map((l) => l.text);
    await exportShareLyricCard(
      currentTrack,
      chosen.length > 0 ? chosen : fallbackLines,
      palette
    );
    showToast('Exported Share Lyric Card PNG!');
    setShareSelectMode(false);
  };

  const handleExportLrcFile = () => {
    if (!lyrics || lyrics.syncType === 'plain' || lyrics.lines.length === 0) return;
    const fmt = (sec: number) => formatLrcTimestamp(sec - lyricsOffsetSec);
    const header = [
      `[ti:${currentTrack.title}]`,
      `[ar:${currentTrack.artist}]`,
      `[al:${currentTrack.album || 'AuraMix'}]`,
      `[by:AuraMix Ultimate]`,
      '',
    ];
    const body = lyrics.lines.map((l) => `${fmt(l.startTime)}${l.text}`);
    const blob = new Blob([[...header, ...body].join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentTrack.artist} - ${currentTrack.title}.lrc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('Đã tải file lời bài hát (.LRC) về máy!');
  };

  return (
    <div
      data-testid="fullscreen-immersive-stage"
      data-reduced-motion={reduceMotion || undefined}
      data-lyrics-view={stageMode === 'full_lyrics' || undefined}
      data-playing={isPlaying && !isBuffering || undefined}
      style={stageMode === 'full_lyrics' ? {
        '--lyrics-primary': coverRgbA.join(' '),
        '--lyrics-secondary': coverRgbB.join(' '),
      } as React.CSSProperties : undefined}
      className="lyrics-stage-root fixed inset-0 z-50 bg-[#0A0A0E] text-white flex flex-col justify-between overflow-hidden select-none pt-[max(4px,env(safe-area-inset-top))] pb-[max(6px,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      {stageMode === 'full_lyrics' ? (
        <div className="lyrics-stage-backdrop" aria-hidden="true">
          {currentTrack.coverUrl && (
            <div
              className="lyrics-stage-backdrop-art"
              style={{ backgroundImage: `url("${currentTrack.coverUrl}")` }}
            />
          )}
        </div>
      ) : (
        <div
          className="absolute inset-0 pointer-events-none transition-[background] duration-1000"
          style={{
            background: `
              radial-gradient(64% 58% at 50% 62%, ${rgbStr(stagePrimaryRgb, 0.72)} 0%, ${rgbStr(
                stagePrimaryRgb,
                0.28
              )} 52%, rgba(12, 12, 16, 0.94) 100%),
              radial-gradient(80% 52% at 50% 8%, ${rgbStr(stageTopRgb, 0.42)} 0%, rgba(18, 19, 26, 0.88) 72%),
              linear-gradient(180deg, rgba(16, 17, 24, 0.65) 0%, rgba(10, 10, 14, 0.55) 100%)
            `,
          }}
        />
      )}
      {useFluidShader && !reduceMotion && (
        <div className={stageMode === 'full_lyrics' ? 'lyrics-stage-fluid' : 'absolute inset-0 pointer-events-none'} aria-hidden="true">
          <WebGLFluidBackground palette={palette} />
        </div>
      )}

      {/* Subtle Vignette Framing */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(88% 84% at 50% 50%, transparent 56%, rgba(5, 5, 8, 0.66) 100%)',
        }}
      />

      {/* Top Subtle Floating Controls Strip */}
      <div className="relative z-30 px-3 sm:px-7 pt-2.5 sm:pt-3.5 flex flex-nowrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto no-scrollbar">
          <div className="inline-flex items-center gap-1 p-1 rounded-full bg-black/35 backdrop-blur-xl border border-white/12">
            <button
              type="button"
              onClick={() => setStageMode('cover_flow')}
              aria-pressed={stageMode === 'cover_flow'}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
                stageMode === 'cover_flow'
                  ? 'bg-white text-black shadow'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              {tx(language, 'Sân khấu Đĩa', 'Cover Stage')}
            </button>
            <button
              type="button"
              onClick={() => setStageMode('full_lyrics')}
              aria-pressed={stageMode === 'full_lyrics'}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
                stageMode === 'full_lyrics'
                  ? 'bg-white text-black shadow'
                  : 'text-white/75 hover:text-white'
              }`}
            >
              {tx(language, 'Lời Nhạc Full', 'Full Lyrics')}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowQueueCard((v) => !v)}
            title={tx(language, 'Ẩn/Hiện danh sách phát tiếp theo', 'Toggle Continue Playing Panel')}
            className={`hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold backdrop-blur-xl border transition ${
              showQueueCard
                ? 'bg-white/18 border-white/25 text-white'
                : 'bg-black/35 border-white/12 text-white/75 hover:text-white'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>{tx(language, 'Tiếp theo', 'Continue playing')}</span>
          </button>

          <button
            type="button"
            onClick={() => setUseFluidShader((v) => !v)}
            aria-pressed={useFluidShader && !reduceMotion}
            disabled={reduceMotion}
            title={tx(language, 'Bật/Tắt nền chuyển động chất lỏng WebGL2', 'Toggle WebGL2 Fluid Shader Backdrop')}
            className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold backdrop-blur-xl border transition disabled:opacity-50 ${
              useFluidShader && !reduceMotion
                ? 'bg-white/18 border-white/25 text-white'
                : 'bg-black/35 border-white/12 text-white/75 hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{tx(language, 'Nền Sóng 3D', 'Fluid Shader')}</span>
          </button>

          {/* Quick Cycle Click-Mix Mode + Hot Drop Right Inside Full-Screen Stage */}
          <button
            type="button"
            onClick={() => {
              const order: ClickMixStyle[] = ['auto', 'silk', 'club', 'dub', 'vinyl', 'off'];
              const next = order[(order.indexOf(clickMixStyle) + 1) % order.length]!;
              setClickMixStyle(next);
            }}
            title="Cycle Instant On-Click Live DJ Mix Style"
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-xl border border-white/14 text-xs font-semibold text-white transition"
          >
            <Zap className="w-3.5 h-3.5 text-amber-300" />
            <span>
              Click-Mix:{' '}
              {clickMixStyle === 'auto'
                ? 'Auto'
                : clickMixStyle === 'silk'
                  ? 'Silk'
                  : clickMixStyle === 'club'
                    ? 'Club'
                    : clickMixStyle === 'dub'
                      ? 'Dub'
                      : clickMixStyle === 'vinyl'
                        ? 'Vinyl'
                        : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setClickMixHotDrop(!clickMixHotDrop)}
            title="Hot Drop (+18% Chorus/Groove Entry when clicking any cover or song)"
            className={`hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold backdrop-blur-xl border transition ${
              clickMixHotDrop
                ? 'bg-amber-400 text-black border-amber-300 shadow'
                : 'bg-black/35 border-white/12 text-white/75 hover:text-white'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Hot Drop</span>
          </button>
        </div>

        {/* Right Controls: Fullscreen Test Mix + Romanize + Karaoke + Share + Exit */}
        <div className="flex items-center gap-1.5 shrink-0">
          {queue.length > 0 && !isTransitioning && (
            <button
              type="button"
              onClick={jumpToTransitionPreview}
              data-testid="fullscreen-test-mix-btn"
              title={tx(
                language,
                `Nghe thử chuyển bài sang "${queue[0]?.title ?? 'bài kế'}"`,
                `Preview Full-Screen Dual-Avatar Transition into "${queue[0]?.title ?? 'next track'}"`
              )}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-full bg-white text-black hover:bg-zinc-100 text-xs font-bold shadow-lg transition"
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>{tx(language, 'Thử Mix', 'Test Mix')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void toggleFavorite(currentTrack)}
            title={
              isLiked
                ? tx(language, 'Bỏ khỏi Yêu thích (L)', 'Remove from Favorites (L)')
                : tx(language, 'Thêm vào Yêu thích (L)', 'Add to Favorites (L)')
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold backdrop-blur-xl border transition ${
              isLiked
                ? 'bg-rose-500/25 border-rose-400/50 text-rose-200'
                : 'bg-black/35 border-white/12 text-white/80 hover:text-white'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-rose-400 text-rose-400' : ''}`} />
          </button>
          <SaveTrackButton track={currentTrack} className="rounded-full border border-white/12 bg-black/35" />

          <div className="hidden sm:inline-flex items-center rounded-full bg-black/35 backdrop-blur-xl border border-white/12 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDualLangLyrics(!showDualLangLyrics)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition ${
                showDualLangLyrics ? 'bg-white/20 text-white' : 'text-white/75 hover:text-white'
              }`}
            >
              {translatingLyrics ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Languages className="w-3.5 h-3.5" />
              )}
              <span className="hidden lg:inline">{tx(language, 'Dịch lời', 'Translate')}</span>
            </button>
            {showDualLangLyrics && (
              <button
                type="button"
                onClick={() => {
                  const nextLang = lyricsTranslateLang === 'vi' ? 'en' : 'vi';
                  setLyricsTranslateLang(nextLang);
                  if (lyrics) {
                    setLyrics({
                      ...lyrics,
                      lines: lyrics.lines.map((l) => ({ ...l, translation: undefined })),
                    });
                  }
                }}
                title="Đổi ngôn ngữ dịch (Tiếng Việt / English)"
                className="px-2 py-1.5 border-l border-white/15 text-[10.5px] font-mono-dsp font-bold text-amber-300 hover:bg-white/10 uppercase"
              >
                {lyricsTranslateLang}
              </button>
            )}
          </div>

          {stageMode === 'full_lyrics' && (
            <>
              <button type="button" onClick={() => setStudioTrack(currentTrack.id)}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-2.5 py-1.5 text-xs font-semibold hover:bg-black/55">
                <PencilLine size={14} /> {tx(language, 'Chỉnh lời', 'Edit lyrics')}
              </button>
              <div
                title={tx(language, 'Dấu + hiển thị lời sớm hơn, dấu − hiển thị muộn hơn', '+ shows lyrics earlier, − shows them later')}
                className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-full bg-black/35 backdrop-blur-xl border border-white/12 text-[10.5px] font-mono-dsp"
              >
                <button
                  type="button"
                  onClick={() => setLyricsOffsetSec(lyricsOffsetSec - 0.25)}
                  className="px-1.5 py-0.5 rounded-full hover:bg-white/15 text-zinc-300"
                >
                  -0.25s
                </button>
                <button
                  type="button"
                  onClick={() => setLyricsOffsetSec(0)}
                  className="px-1 text-amber-200 font-bold"
                  title="Reset offset về 0.0s"
                >
                  {lyricsOffsetSec >= 0 ? `+${lyricsOffsetSec.toFixed(2)}s` : `${lyricsOffsetSec.toFixed(2)}s`}
                </button>
                <button
                  type="button"
                  onClick={() => setLyricsOffsetSec(lyricsOffsetSec + 0.25)}
                  className="px-1.5 py-0.5 rounded-full hover:bg-white/15 text-zinc-300"
                >
                  +0.25s
                </button>
              </div>

              <button
                type="button"
                onClick={handleExportLrcFile}
                disabled={!lyrics?.lines.length || lyrics.syncType === 'plain'}
                title="Tải file lời bài hát (.LRC) về máy"
                className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-xl border border-white/12 text-xs font-semibold text-white transition disabled:opacity-40"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>.LRC</span>
              </button>
            </>
          )}

          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/35 backdrop-blur-xl border border-white/12">
            <MicOff className="w-3.5 h-3.5 text-amber-200" />
            <span className="text-[11px] font-medium text-white/85">Karaoke</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={dsp.karaokeLevel}
              onChange={(e) => updateDsp({ karaokeLevel: Number.parseFloat(e.target.value) })}
              className="aura-slider w-16"
            />
          </div>

          {stageMode === 'full_lyrics' &&
            (shareSelectMode ? (
              <button
                onClick={() => void handleExportCard()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white text-black text-xs font-bold shadow-lg"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>
                  {tx(language, 'Lưu Thẻ', 'Save Card')} ({selectedLineIndices.size || 3})
                </span>
              </button>
            ) : (
              <button
                onClick={() => {
                  setShareSelectMode(true);
                  showToast(
                    tx(
                      language,
                      'Chạm chọn tối đa 5 câu hát rồi bấm Lưu Thẻ',
                      'Click up to 5 lyric lines, then click Save Card'
                    )
                  );
                }}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-xl border border-white/12 text-xs font-semibold text-white transition"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{tx(language, 'Chia sẻ', 'Share')}</span>
              </button>
            ))}

          <button
            type="button"
            onClick={() => setLyricsOpen(false)}
            title={tx(language, 'Thu nhỏ Sân khấu (Esc)', 'Exit Full-Screen Stage (Esc)')}
            data-testid="close-fullscreen-stage-btn"
            className="p-2 rounded-full bg-black/40 hover:bg-black/65 border border-white/15 text-white transition"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Floating Left "Continue playing" Smoked-Glass Queue Card */}
      {showQueueCard && stageMode === 'cover_flow' && !isTransitioning && (
        <aside
          data-testid="fullscreen-continue-playing-card"
          className="hidden xl:flex flex-col fixed left-5 top-1/2 -translate-y-1/2 z-35 w-[236px] max-h-[410px] rounded-[24px] bg-[#141418]/88 backdrop-blur-2xl border border-white/14 p-3 shadow-[0_24px_64px_-12px_rgba(0,0,0,0.85)]"
        >
          <div className="px-1.5 pb-2 text-xs font-bold text-white/90 tracking-tight flex items-center justify-between">
            <span>{tx(language, 'Phát tiếp theo', 'Continue playing')}</span>
            <span className="text-[10px] font-mono-dsp text-white/45">{queue.length + 1}</span>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1 pr-0.5 no-scrollbar">
            {/* Active Playing Song Highlighted Pill */}
            <div
              style={{
                background: `linear-gradient(135deg, ${rgbStr(stagePrimaryRgb, 0.55)}, ${rgbStr(
                  stagePrimaryRgb,
                  0.28
                )})`,
              }}
              className="p-2 rounded-xl border border-white/20 flex items-center gap-2.5 shadow"
            >
              <img
                src={currentTrack.coverUrl}
                alt={currentTrack.title}
                className="w-9 h-9 aspect-square rounded-lg object-cover shrink-0 border border-white/20"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-white truncate">{currentTrack.title}</div>
                <div className="text-[10.5px] text-white/80 truncate">{currentTrack.artist}</div>
              </div>
              <span className="w-2 h-2 rounded-full bg-white shrink-0 animate-pulse" />
            </div>

            {queue.slice(0, 10).map((qTrack, qIdx) => (
              <button
                key={`${qTrack.id}-${qIdx}`}
                type="button"
                onClick={() =>
                  playTrack(
                    qTrack,
                    queue.slice(qIdx + 1),
                    activePlaylistContextId ?? activePlaylistId
                  )
                }
                className="w-full p-1.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-left transition"
              >
                <img
                  src={qTrack.coverUrl}
                  alt={qTrack.title}
                  loading="lazy"
                  className="w-8.5 h-8.5 aspect-square rounded-lg object-cover shrink-0 border border-white/10"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[11.5px] font-semibold text-white/90 truncate">
                    {qTrack.title}
                  </div>
                  <div className="text-[10px] text-white/55 truncate">{qTrack.artist}</div>
                </div>
              </button>
            ))}
          </div>
        </aside>
      )}

      {/* CENTER STAGE */}
      {stageMode === 'cover_flow' ? (
        <div className="stage-coverflow-center relative z-20 flex-1 min-h-0 flex flex-col items-center justify-center px-4 pb-2">
          {/* Monumental Retro-Editorial Digital Clock (Image 1 "17:38" centerpiece!) */}
          <div className="text-center">
            <div className="text-xs sm:text-[13px] font-semibold text-white/75 tracking-wide">
              {dateString}
            </div>
            <div
              data-testid="fullscreen-monumental-clock"
              style={{
                textShadow: `0 12px 42px rgba(0, 0, 0, 0.35), 0 2px 18px ${rgbStr(
                  stagePrimaryRgb,
                  0.35
                )}`,
              }}
              className="stage-monumental-clock font-clock text-[54px] sm:text-[74px] xl:text-[94px] 2xl:text-[106px] leading-[0.95] font-black text-[#F9EFCB] select-none mt-1"
            >
              {clockHHMM}
            </div>
          </div>

          {/* Glowing Synced Lyric Spotlight Line */}
          <button
            type="button"
            onClick={() => setStageMode('full_lyrics')}
            title={tx(language, 'Chạm để mở toàn bộ lời bài hát', 'Click to expand full scrolling kinetic lyrics')}
            data-testid="fullscreen-lyric-spotlight"
            className="mt-2 sm:mt-3 mb-2 sm:mb-5 max-w-3xl px-4 sm:px-8 py-1.5 sm:py-2 rounded-2xl hover:bg-white/[0.05] transition text-center group overflow-visible"
          >
            <div
              style={{
                textShadow: `0 0 22px rgba(255, 255, 255, 0.55), 0 0 46px ${rgbStr(
                  stagePrimaryRgb,
                  0.72
                )}, 0 4px 18px rgba(0, 0, 0, 0.45)`,
              }}
              className="font-display text-base sm:text-xl lg:text-[24px] font-extrabold text-white tracking-tight overflow-visible line-clamp-2"
            >
              {activeLyricText}
            </div>
            {activeRomanOrTrans && (
              <div className="text-xs sm:text-sm font-medium text-white/75 mt-1">
                {activeRomanOrTrans}
              </div>
            )}
          </button>

          {/* HERO VISUAL: Co-Located Simultaneous Layered Morph Between Dual-Avatar Vinyl Stage & 3D 5-Card Cover-Flow */}
          <div className="stage-coverflow-hero relative w-full max-w-5xl min-h-[235px] sm:min-h-[295px] xl:min-h-[332px] flex items-center justify-center">
            {/* Layer A: Dual-Avatar Vinyl Stage (stays mounted so AnimatePresence exit + center-hero glide run smoothly!) */}
            <div className="absolute inset-0 flex items-center justify-center z-30 pointer-events-none">
              <DualCoverFusionStage
                active={Boolean(isTransitioning && targetIncoming)}
                trackA={targetOutgoing}
                trackB={targetIncoming}
                held={transitionHeld}
                recipe={liveRecipeKey}
                reduceMotion={reduceMotion}
                variant="fullscreen"
              />
            </div>

            {/* Layer B: 3D 5-Card Cover-Flow Fan + Curved SVG Arc (smoothly fans out around the landed center hero!) */}
            <motion.div
              initial={false}
              animate={{
                opacity: isTransitioning ? 0 : 1,
                scale: isTransitioning ? 0.94 : 1,
                y: isTransitioning ? 10 : 0,
              }}
              transition={{
                duration: isTransitioning ? 0.28 : 0.48,
                ease: [0.22, 1, 0.36, 1],
              }}
              style={{
                willChange: 'transform, opacity',
                pointerEvents: isTransitioning ? 'none' : 'auto',
              }}
              className="w-full max-w-4xl flex flex-col items-center z-20"
            >
              <div
                data-testid="fullscreen-coverflow-stage"
                style={{ perspective: '1200px' }}
                className="relative flex items-center justify-center py-2"
              >
                {coverFlowSlots.map(({ offset, track, contextId }) => {
                  const isCenter = offset === 0;
                  const abs = Math.abs(offset);
                  const sizeClass = isCenter
                    ? 'w-44 h-44 sm:w-56 sm:h-56 lg:w-62 lg:h-62 rounded-[22px] z-30'
                    : abs === 1
                      ? 'w-32 h-32 sm:w-42 sm:h-42 lg:w-46 lg:h-46 rounded-[16px] z-20 -mx-3 sm:-mx-4'
                      : 'hidden sm:block w-26 h-26 sm:w-34 sm:h-34 lg:w-38 lg:h-38 rounded-[14px] z-10 -mx-3';

                  const rotY =
                    offset === -2 ? 22 : offset === -1 ? 13 : offset === 1 ? -13 : offset === 2 ? -22 : 0;
                  const scale = isCenter ? 1 : abs === 1 ? 0.93 : 0.85;
                  const brightness = isCenter
                    ? 'brightness-100'
                    : abs === 1
                      ? 'brightness-85 hover:brightness-100'
                      : 'brightness-70 hover:brightness-95';

                  return (
                    <motion.button
                      key={`slot-${offset}`}
                      type="button"
                      onClick={() => handleJumpToSlot(track, contextId)}
                      title={isCenter ? `${track.title} (Play / Pause)` : `Mix into "${track.title}"`}
                      initial={false}
                      animate={
                        reduceMotion
                          ? { scale, opacity: 1 }
                          : {
                              rotateY: rotY,
                              scale,
                              x: isTransitioning && !isCenter ? offset * -38 : 0,
                              opacity: isTransitioning && !isCenter ? 0 : 1,
                            }
                      }
                      transition={{
                        type: 'spring',
                        stiffness: 240,
                        damping: 28,
                        mass: 0.85,
                      }}
                      style={{
                        willChange: 'transform, opacity',
                        boxShadow: isCenter
                          ? `0 28px 68px -12px rgba(0, 0, 0, 0.82), 0 12px 38px -10px ${rgbStr(
                              stagePrimaryRgb,
                              0.65
                            )}`
                          : '0 18px 40px -12px rgba(0, 0, 0, 0.72)',
                      }}
                      className={`relative ${sizeClass} ${brightness} aspect-square overflow-hidden bg-zinc-900 border border-white/20 shrink-0 transition-[filter] duration-300 group`}
                    >
                      <AnimatePresence mode="popLayout" initial={false}>
                        <motion.img
                          key={track.coverUrl || track.id}
                          src={track.coverUrl}
                          alt={track.title}
                          decoding="async"
                          initial={reduceMotion ? false : { opacity: 0.15, scale: 1.05 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={reduceMotion ? undefined : { opacity: 0, scale: 0.96 }}
                          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                          className="w-full h-full aspect-square object-cover block group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      </AnimatePresence>
                      <div className="absolute inset-0 aura-vinyl-sheen opacity-40 pointer-events-none" />
                    </motion.button>
                  );
                })}
              </div>

              {/* Curved SVG Arc Progress Bar Underneath Cover-Flow (120fps direct-DOM orb + touch drag!) */}
              <div className="w-full max-w-[680px] px-2 mt-1">
                <svg
                  ref={arcSvgRef}
                  viewBox="0 0 680 72"
                  onPointerDown={(e) => {
                    arcDragPointerRef.current = e.pointerId;
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                    seekArcAtClientX(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if (arcDragPointerRef.current === e.pointerId) {
                      seekArcAtClientX(e.clientX);
                    }
                  }}
                  onPointerUp={(e) => {
                    if (arcDragPointerRef.current === e.pointerId) {
                      arcDragPointerRef.current = null;
                      try {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }
                  }}
                  onPointerCancel={() => {
                    arcDragPointerRef.current = null;
                  }}
                  className="w-full h-13 sm:h-15 cursor-pointer overflow-visible touch-none"
                >
                  <defs>
                    <linearGradient id="auraArcFillGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#FFF7DF" stopOpacity="0.95" />
                      <stop offset="100%" stopColor={rgbStr(stagePrimaryRgb, 1)} stopOpacity="1" />
                    </linearGradient>
                    <filter id="auraOrbGlow" x="-100%" y="-100%" width="300%" height="300%">
                      <feGaussianBlur stdDeviation="4.5" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>

                  <path
                    d="M 28,16 Q 340,62 652,16"
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.24)"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />

                  {queue.length > 0 && (
                    <path
                      d="M 28,16 Q 340,62 652,16"
                      fill="none"
                      stroke="rgba(250, 204, 21, 0.42)"
                      strokeWidth="3.8"
                      strokeLinecap="round"
                      pathLength={100}
                      strokeDasharray={`${(1 - mixTriggerRatio) * 100} 100`}
                      strokeDashoffset={-mixTriggerRatio * 100}
                    />
                  )}

                  <path
                    ref={arcPlayedPathRef}
                    d="M 28,16 Q 340,62 652,16"
                    fill="none"
                    stroke="url(#auraArcFillGrad)"
                    strokeWidth="3.8"
                    strokeLinecap="round"
                    pathLength={100}
                    strokeDasharray={`${progressRatio * 100} 100`}
                  />

                  <circle
                    ref={arcOrbGlowRef}
                    cx={arcOrb.x}
                    cy={arcOrb.y}
                    r="8"
                    fill={rgbStr(stagePrimaryRgb, 0.45)}
                    filter="url(#auraOrbGlow)"
                  />
                  <circle
                    ref={arcOrbCoreRef}
                    cx={arcOrb.x}
                    cy={arcOrb.y}
                    r="5.5"
                    fill="#FFF9E6"
                    stroke="rgba(255,255,255,0.9)"
                    strokeWidth="1.5"
                  />

                  <text
                    ref={arcTimeLeftRef}
                    x="32"
                    y="42"
                    fill="rgba(255,255,255,0.82)"
                    fontSize="12"
                    fontWeight="600"
                    className="font-mono-dsp"
                  >
                    {formatDuration(currentTime)}
                  </text>
                  <text
                    ref={arcTimeRightRef}
                    x="648"
                    y="42"
                    textAnchor="end"
                    fill="rgba(255,255,255,0.72)"
                    fontSize="12"
                    fontWeight="600"
                    className="font-mono-dsp"
                  >
                    -{formatDuration(remainingSec)}
                  </text>
                </svg>
              </div>
            </motion.div>
          </div>
        </div>
      ) : (
        <div className="lyrics-stage-scene relative z-20">
          {isTransitioning && targetIncoming && (
            <DualCoverFusionStage
              active={true}
              trackA={targetOutgoing}
              trackB={targetIncoming}
              held={transitionHeld}
              recipe={liveRecipeKey}
              reduceMotion={reduceMotion}
              variant="fullscreen"
            />
          )}

          <div className="lyrics-stage-layout" data-mixing={isTransitioning || undefined}>
            {!isTransitioning && (
              <aside className="lyrics-stage-cover" aria-label={tx(language, 'Bài đang phát', 'Now playing')}>
                <div className="lyrics-stage-art-frame">
                  <AnimatePresence initial={false}>
                    <motion.img
                      key={currentTrack.coverUrl || currentTrack.id}
                      src={currentTrack.coverUrl}
                      alt=""
                      decoding="async"
                      initial={reduceMotion ? false : { opacity: 0, scale: 1.07 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: reduceMotion ? 0 : 0.55, ease: [0.22, 1, 0.36, 1] }}
                    />
                  </AnimatePresence>
                </div>
                <div className="lyrics-stage-track">
                  <h2>{currentTrack.title}</h2>
                  <p>{currentTrack.artist}</p>
                </div>
              </aside>
            )}

            <section className="lyrics-stage-panel" aria-label={tx(language, 'Lời bài hát', 'Lyrics')}>
              {lyrics && lyrics.lines.length > 0 && (
                <div className="lyrics-stage-header">
                  <span className="lyrics-stage-sync">
                    <AlignCenter size={15} aria-hidden="true" />
                    {lyrics.syncType === 'syllable'
                      ? tx(language, 'Đồng bộ từng từ', 'Word timing')
                      : lyrics.syncType === 'line'
                        ? tx(language, 'Đồng bộ từng câu', 'Line timing')
                        : tx(language, 'Lời văn bản', 'Plain lyrics')}
                  </span>
                  {manualScrollYield ? (
                    <button type="button" onClick={handleResync} className="lyrics-stage-follow">
                      <Compass size={14} aria-hidden="true" />
                      {tx(language, 'Theo lời đang hát', 'Follow lyrics')}
                    </button>
                  ) : hasTimedLyrics && (
                    <span className="lyrics-stage-index">
                      {activeLineIdx >= 0
                        ? tx(language, `Câu ${activeLineIdx + 1} / ${lyrics.lines.length}`, `Line ${activeLineIdx + 1} / ${lyrics.lines.length}`)
                        : tx(language, 'Đoạn nhạc', 'Instrumental passage')}
                    </span>
                  )}
                </div>
              )}

              <div
                key={lyricsId}
                ref={lyricScrollerRef}
                data-testid="full-stage-lyrics"
                data-synced={hasTimedLyrics || undefined}
                aria-label={tx(language, 'Danh sách câu hát', 'Lyric lines')}
                tabIndex={0}
                onWheel={handleUserScroll}
                onTouchMove={handleUserScroll}
                onKeyDown={(event) => {
                  if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key) ||
                      (event.key === ' ' && event.target === event.currentTarget)) handleUserScroll();
                }}
                className="lyrics-stage-scroll no-scrollbar"
              >
                {lyrics?.syncType === 'plain' && (
                  <p className="lyrics-stage-hint">
                    {tx(language, 'Chọn Chỉnh lời để canh theo bản thu đang phát.', 'Choose Edit lyrics to sync this recording.')}
                  </p>
                )}
                {!lyrics?.lines.length ? (
                  <div className="lyrics-stage-empty">
                    <Disc3 className={`h-8 w-8 ${lyrics || reduceMotion ? '' : 'motion-safe:animate-spin'}`} />
                    <span>
                      {lyrics?.syncType === 'instrumental'
                        ? tx(language, 'Chưa tìm thấy lời cho bản thu này', 'No lyrics found for this recording')
                        : tx(language, 'Đang tìm lời bài hát…', 'Finding lyrics…')}
                    </span>
                  </div>
                ) : lyrics.lines.map((line, index) => (
                  <FullStageLyricLine
                    key={`${line.startTime}-${index}`}
                    line={line}
                    index={index}
                    position={!hasTimedLyrics ? undefined
                      : index === activeLineIdx ? 'current'
                        : index < activeLineIdx ? 'past'
                          : index === activeLineIdx + 1 ? 'next' : 'later'}
                    timed={hasTimedLyrics}
                    showTranslation={showDualLangLyrics}
                    selecting={shareSelectMode}
                    selected={selectedLineIndices.has(index)}
                    onActivate={activateLyric}
                    registerRow={registerLyricRow}
                    registerWord={registerLyricWord}
                    registerMeter={registerLyricMeter}
                  />
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* BOTTOM FLOATING GLASS PILL DOCK (Image 1 bottom capsule!) */}
      <div className="relative z-30 pb-2.5 sm:pb-3.5 px-2 sm:px-3 flex justify-center">
        <div className="w-[min(860px,calc(100vw-16px))] h-[58px] sm:h-[62px] px-2.5 sm:px-3.5 rounded-full bg-[#18181F]/76 backdrop-blur-2xl border border-white/15 shadow-[0_24px_60px_-10px_rgba(0,0,0,0.85)] flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: Active Song Avatar + Title/Artist */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 max-w-[40vw] sm:max-w-[250px]">
            <span className="w-5 h-5 rounded-full bg-emerald-400/20 border border-emerald-400/40 hidden sm:flex items-center justify-center shrink-0">
              <Disc3
                className={`w-3 h-3 text-emerald-300 ${isPlaying && !reduceMotion ? 'animate-spin' : ''}`}
                style={{ animationDuration: '5s' }}
              />
            </span>
            <div className="relative w-9 h-9 sm:w-10 sm:h-10 shrink-0 overflow-hidden rounded-xl border border-white/15 shadow">
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.img
                  key={currentTrack.coverUrl || currentTrack.id}
                  src={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  decoding="async"
                  initial={reduceMotion ? false : { opacity: 0, scale: 1.12 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={reduceMotion ? undefined : { opacity: 0, scale: 0.92 }}
                  transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full h-full aspect-square object-cover block"
                />
              </AnimatePresence>
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-[13px] font-bold text-white truncate">
                {currentTrack.title}
              </div>
              <div className="text-[11px] text-white/65 truncate">
                {isTransitioning && targetIncoming
                  ? `Mixing (${liveRecipeBadge}) → ${targetIncoming.title}`
                  : currentTrack.artist}
              </div>
            </div>
          </div>

          {/* Center: Transport + Linear Scrubber (0:14 ──── -1:21) */}
          <div className="flex items-center gap-2.5 sm:gap-3 flex-1 justify-center max-w-md min-w-0">
            <button
              onClick={toggleShuffle}
              className={`hidden sm:flex p-1 transition ${
                shuffle ? 'text-amber-300' : 'text-white/65 hover:text-white'
              }`}
              title="Shuffle"
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={playPrev}
              className="p-1 text-white/80 hover:text-white transition"
              title="Previous"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>
            <button
              onClick={togglePlayPause}
              className="w-8.5 h-8.5 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 transition shadow shrink-0"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isBuffering ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4 fill-black" />
              ) : (
                <Play className="w-4 h-4 fill-black ml-0.5" />
              )}
            </button>
            <button
              onClick={playNext}
              className="p-1 text-white/80 hover:text-white transition"
              title="Next"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>
            <button
              onClick={cycleRepeatMode}
              className={`hidden sm:flex p-1 transition ${
                repeatMode !== 'off' ? 'text-amber-300' : 'text-white/65 hover:text-white'
              }`}
              title={`Repeat: ${repeatMode}`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-3.5 h-3.5" />
              ) : (
                <Repeat className="w-3.5 h-3.5" />
              )}
            </button>

            <div className="hidden md:flex items-center gap-2 flex-1 min-w-[130px]">
              <span ref={dockTimeLeftRef} className="text-[10px] font-mono-dsp text-white/75">
                {formatDuration(currentTime)}
              </span>
              <div
                ref={dockBarRef}
                onPointerDown={(e) => {
                  dockDragPointerRef.current = e.pointerId;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // ignore
                  }
                  seekDockAtClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (dockDragPointerRef.current === e.pointerId) {
                    seekDockAtClientX(e.clientX);
                  }
                }}
                onPointerUp={(e) => {
                  if (dockDragPointerRef.current === e.pointerId) {
                    dockDragPointerRef.current = null;
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                  }
                }}
                onPointerCancel={() => {
                  dockDragPointerRef.current = null;
                }}
                className="relative flex-1 h-4 flex items-center cursor-pointer touch-none"
              >
                <div className="w-full h-[3px] rounded-full bg-white/20 overflow-hidden">
                  <div
                    ref={dockFillRef}
                    style={{ transform: `scaleX(${progressRatio.toFixed(4)})` }}
                    className="h-full w-full origin-left rounded-full bg-white will-change-transform"
                  />
                </div>
              </div>
              <span ref={dockTimeRightRef} className="text-[10px] font-mono-dsp text-white/60">
                -{formatDuration(remainingSec)}
              </span>
            </div>
          </div>

          {/* Right: Download / Lyrics / Queue / Volume / Exit */}
          <div className="flex items-center gap-1.5 shrink-0">
            {currentTrack.source !== 'local' && (
              <button
                type="button"
                onClick={() => downloadTrackToComputer(currentTrack)}
                title={tx(language, 'Tải tệp nhạc (.m4a)', 'Download Audio (.m4a)')}
                className="hidden sm:inline-flex p-1.5 rounded-full text-white/70 hover:text-emerald-300 hover:bg-white/10 transition"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setStageMode((m) => (m === 'cover_flow' ? 'full_lyrics' : 'cover_flow'))
              }
              title="Toggle Full Lyrics / Cover Stage"
              className={`p-1.5 rounded-full transition ${
                stageMode === 'full_lyrics'
                  ? 'bg-white/20 text-white'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <AlignCenter className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setShowQueueCard((v) => !v)}
              title="Toggle Continue Playing Card"
              className={`hidden xl:flex p-1.5 rounded-full transition ${
                showQueueCard ? 'bg-white/20 text-white' : 'text-white/70 hover:text-white'
              }`}
            >
              <ListMusic className="w-3.5 h-3.5" />
            </button>

            <div className="hidden sm:flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMute}
                className="p-1.5 text-white/75 hover:text-white"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-3.5 h-3.5" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={isMuted ? 0 : volume}
                onChange={(e) => setVolume(Number.parseFloat(e.target.value))}
                className="aura-slider w-16"
              />
            </div>

            <button
              type="button"
              onClick={() => setLyricsOpen(false)}
              title="Minimize to Studio Noir Desktop"
              className="hidden sm:inline-flex p-1.5 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
      {studioTrack === currentTrack.id && (
        <LyricStudio key={currentTrack.id} track={currentTrack} lyrics={lyrics}
          onClose={() => setStudioTrack(null)} onSave={(payload) => {
            setStudioTrack(null);
            if (useAuraStore.getState().currentTrack?.id !== currentTrack.id) return;
            setLyricsOffsetSec(0);
            setActiveLineIdx(-1);
            setSelectedLineIndices(new Set());
            if (payload) setLyrics(payload);
            else setReloadLyrics((value) => value + 1);
          }} />
      )}
    </div>
  );
});
