import {
  findActiveLyricLine,
  type LyricLine,
  type LyricsPayload,
} from '@auramix/shared';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  ListMusic,
  Loader2,
  Music2,
  Palette,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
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

const iconBtnClass =
  'w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition disabled:opacity-30 disabled:pointer-events-none cursor-pointer';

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
    setLyricsOffsetSec,
    setVisualizerEnabled,
    setNebulaQuality,
    visualizerEnabled,
    nebulaQuality,
    setCommandPaletteOpen,
    activePlaylistContextId,
    language,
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
      setLyricsOffsetSec: s.setLyricsOffsetSec,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      activePlaylistContextId: s.activePlaylistContextId,
      language: s.language,
    }))
  );

  const t = useCallback(
    (vi: string, en: string) => tx(language, vi, en),
    [language]
  );

  const [clockDate, setClockDate] = useState(() => new Date());
  const [loadedLyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [activeLineIdx, setActiveLineIdx] = useState(-1);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= 1280
  );
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [orbQuip, setOrbQuip] = useState<string | null>(null);
  const [orbKey, setOrbKey] = useState(0);

  const stageRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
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

  // Load synced lyrics for the active track
  useEffect(() => {
    if (!nebulaStageOpen || !currentTrack) return;
    const track = currentTrack;
    const controller = new AbortController();
    setActiveLineIdx(-1);
    setLyrics(null);
    const rawOffset = profileStorage.getItem(`auramix.lyricsOffset.${lyricsId}`);
    const parsedOffset = rawOffset !== null ? Number(rawOffset) : 0;
    useAuraStore.setState({
      lyricsOffsetSec: Number.isFinite(parsedOffset)
        ? Math.max(-5, Math.min(5, Math.round(parsedOffset * 4) / 4))
        : 0,
    });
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

  // Live rAF loop: karaoke word fill, dock progress/time, lyric sync, audio-reactive CSS vars
  useEffect(() => {
    if (!nebulaStageOpen || !currentTrack) return;
    const playbackTrackId = currentTrack.id;
    const trackDuration = currentTrack.duration;
    const lines = timedLines;
    let frame = 0;
    let lastLyricTime: number | undefined;
    let lastLine = -2;
    let lastRatio = -1;
    let lastSecond = -1;
    let lastDuration = -1;
    let lastWordKey = '';
    let lastWordProgress: number[] = [];
    let bass = 0;
    let energy = 0;

    const schedule = () => {
      if (!frame && !document.hidden) frame = requestAnimationFrame(update);
    };

    function update() {
      frame = 0;
      if (document.hidden) return;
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

      const stage = stageRef.current;
      if (stage) {
        if (engine && state.isPlaying) {
          const freq = engine.getFrequencyData();
          let low = 0;
          let mid = 0;
          const lowN = Math.min(6, freq.length);
          for (let i = 0; i < lowN; i++) low += freq[i] ?? 0;
          low = lowN ? low / lowN / 255 : 0;
          const midEnd = Math.min(28, freq.length);
          for (let i = lowN; i < midEnd; i++) mid += freq[i] ?? 0;
          mid = midEnd > lowN ? mid / (midEnd - lowN) / 255 : 0;
          bass += (low - bass) * (low > bass ? 0.45 : 0.08);
          energy += (low * 0.65 + mid * 0.6 - energy) * 0.12;
        } else {
          bass *= 0.92;
          energy *= 0.92;
        }
        stage.style.setProperty('--nebula-bass', bass.toFixed(3));
        stage.style.setProperty('--nebula-energy', Math.max(0, Math.min(1, energy)).toFixed(3));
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
  }, [nebulaStageOpen, activeLyrics, currentTrack?.id, currentTrack?.duration, timedLines]);

  if (!nebulaStageOpen || !currentTrack) return null;

  const effectiveDuration = Math.max(1, duration || currentTrack.duration || 1);
  const activeLine = activeLineIdx >= 0 ? timedLines[activeLineIdx] : undefined;
  const prevLine = activeLineIdx > 0 ? timedLines[activeLineIdx - 1] : undefined;
  const nextLine =
    activeLineIdx >= 0 ? timedLines[activeLineIdx + 1] : timedLines[0];
  const nextNext = activeLineIdx >= 0 ? timedLines[activeLineIdx + 2] : timedLines[1];
  const upNext = queue.slice(0, 2);
  const offsetSec = useAuraStore.getState().lyricsOffsetSec;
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
    if (reduceMotion) return;
    const rect = heroRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      x: Math.max(-10, Math.min(10, -py * 18)),
      y: Math.max(-10, Math.min(10, px * 18)),
    });
  };
  const resetTilt = () => setTilt({ x: 0, y: 0 });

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

  const renderHero = (extraClass: string) => (
    <div
      ref={heroRef}
      className={`nebula-hero ${extraClass}`}
      onMouseMove={onHeroMove}
      onMouseLeave={resetTilt}
    >
      <div className="nebula-cover-glow" aria-hidden />
      <div className="nebula-hero-float relative w-full aspect-square">
        <div className="nebula-tilt w-full h-full" style={tiltStyle}>
          {upNext
            .map((queuedTrack, qi) => ({ queuedTrack, qi }))
            .reverse()
            .map(({ queuedTrack, qi }) =>
              queuedTrack.coverUrl ? (
                <div
                  key={queuedTrack.id}
                  className="nebula-stack-card"
                  style={{
                    transform: qi === 0
                      ? 'rotate(4.5deg) translate(16px, -12px) scale(0.93)'
                      : 'rotate(-5deg) translate(-16px, 12px) scale(0.96)',
                    opacity: qi === 0 ? 0.55 : 0.75,
                  }}
                >
                  <img src={queuedTrack.coverUrl} alt="" draggable={false} />
                </div>
              ) : null
            )}
          <div
            className={`nebula-vinyl hidden sm:block ${!isPlaying ? 'nebula-paused' : ''}`}
            aria-hidden
          />
          <div className="nebula-holo-frame relative z-10">
            <div className="nebula-cover-inner">
              {currentTrack.coverUrl ? (
                <img src={currentTrack.coverUrl} alt={currentTrack.title} draggable={false} />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[var(--aura-accent)]/40 via-black to-[var(--aura-accent-2)]/40">
                  <Music2 className="w-12 h-12 text-white/70" />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const renderInstrumental = () => (
    <div className="flex flex-col items-start gap-3">
      <div className="nebula-eq" aria-hidden>
        {Array.from({ length: 7 }).map((_, i) => (
          <span key={i} style={{ height: `${25 + ((i * 37) % 60)}%` }} />
        ))}
      </div>
      <p className="text-white/70 text-sm sm:text-base font-semibold tracking-wide">
        {t('Nhạc không lời — Thả hồn vào giai điệu', 'Instrumental — Drift with the melody')}
      </p>
      <p className="nebula-text-flow text-2xl sm:text-4xl font-extrabold">
        {currentTrack.title}
      </p>
      <p className="text-white/60 text-sm sm:text-base">{currentTrack.artist}</p>
    </div>
  );

  const renderPlain = () => (
    <div className="max-h-[50vh] overflow-y-auto no-scrollbar space-y-2 pr-2">
      {plainLines.map((line, idx) => (
        <p key={idx} className="text-base sm:text-xl font-semibold text-white/75 leading-relaxed">
          {line.text}
        </p>
      ))}
    </div>
  );

  const renderLoading = () => (
    <div className="flex items-center gap-2 text-white/60 text-sm">
      <Loader2 className="w-4 h-4 animate-spin" />
      <span>{t('Đang tải lời bài hát...', 'Loading lyrics...')}</span>
    </div>
  );

  const renderAmbientLyrics = () => {
    if (!activeLyrics) return renderLoading();
    if (isInstrumental) return renderInstrumental();
    if (plainLines.length > 0) return renderPlain();
    return (
      <div className="flex flex-col items-start gap-4 sm:gap-5 min-w-0 w-full">
        <button
          type="button"
          onClick={toggleLayout}
          title={t('Chạm để chuyển sang Lyric Focus', 'Tap to switch to Lyric Focus')}
          className="block w-full text-left cursor-pointer group"
        >
          {activeLine ? (
            <>
              <span
                key={`ambient-${activeLineIdx}`}
                className={`nebula-lyric-spotlight nebula-line-active block ${
                  activeLine.words?.length ? 'text-white' : 'nebula-text-flow'
                }`}
              >
                {activeLine.words?.length
                  ? renderWords(activeLine, `ambient-${activeLineIdx}`)
                  : activeLine.text}
              </span>
              {activeLine.translation && (
                <span className="mt-2 block text-sm sm:text-base font-medium text-white/60">
                  {activeLine.translation}
                </span>
              )}
            </>
          ) : (
            <span className="nebula-lyric-spotlight nebula-text-flow block">
              {currentTrack.title}
            </span>
          )}
        </button>

        {nextLine ? (
          <button
            type="button"
            onClick={() => seekTo(Math.max(0, nextLine.startTime - offsetSec))}
            className="nebula-next-pill nebula-glass inline-flex items-center gap-2.5 rounded-2xl px-3.5 py-2 text-sm sm:text-base text-white/75 max-w-full cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5 text-[var(--aura-accent)] shrink-0" />
            <span className="truncate">{nextLine.text}</span>
          </button>
        ) : (
          <div className="nebula-glass rounded-2xl px-3.5 py-2 text-xs sm:text-sm text-white/65 inline-flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
            <span>{t('Chạm vào lời bài hát để mở Lyric Focus', 'Tap the lyric to open Lyric Focus')}</span>
          </div>
        )}

        <div className="flex items-center gap-2 text-white/60 text-xs sm:text-sm min-w-0">
          <span className="font-bold text-white/90 truncate">{currentTrack.title}</span>
          <span className="opacity-50">•</span>
          <span className="truncate">{currentTrack.artist}</span>
        </div>
      </div>
    );
  };

  const renderFocusLyrics = () => {
    if (!activeLyrics) return renderLoading();
    if (isInstrumental) return renderInstrumental();
    if (plainLines.length > 0) return renderPlain();
    return (
      <div className="flex flex-col justify-center gap-3 sm:gap-4 min-w-0 w-full">
        {prevLine && (
          <button
            type="button"
            onClick={() => seekTo(Math.max(0, prevLine.startTime - offsetSec))}
            className="block text-left cursor-pointer"
          >
            <span className="nebula-line-far text-base sm:text-xl font-semibold line-clamp-1">
              {prevLine.text}
            </span>
          </button>
        )}
        {activeLine ? (
          <button
            type="button"
            key={`focus-${activeLineIdx}`}
            onClick={() => seekTo(Math.max(0, activeLine.startTime - offsetSec))}
            className="block text-left cursor-pointer"
          >
            <span
              className={`nebula-lyric-focus-active nebula-line-active block ${
                activeLine.words?.length ? 'text-white' : 'nebula-text-flow'
              }`}
            >
              {activeLine.words?.length
                ? renderWords(activeLine, `focus-${activeLineIdx}`)
                : activeLine.text}
            </span>
            {activeLine.translation && (
              <span className="mt-2 block text-sm sm:text-lg font-medium text-white/55">
                {activeLine.translation}
              </span>
            )}
          </button>
        ) : (
          <span className="nebula-lyric-focus-active nebula-text-flow block">
            {nextLine?.text ?? currentTrack.title}
          </span>
        )}
        {nextLine && activeLine && (
          <button
            type="button"
            onClick={() => seekTo(Math.max(0, nextLine.startTime - offsetSec))}
            className="block text-left cursor-pointer"
          >
            <span className="nebula-line-dim text-lg sm:text-2xl font-bold line-clamp-2">
              {nextLine.text}
            </span>
          </button>
        )}
        {nextNext && activeLine && (
          <span className="nebula-line-far text-base sm:text-lg font-semibold line-clamp-1 hidden sm:block">
            {nextNext.text}
          </span>
        )}
      </div>
    );
  };

  const layoutLabel =
    nebulaLayout === 'ambient'
      ? t('Ambient', 'Ambient')
      : t('Lyric Focus', 'Lyric Focus');

  const renderSpectrum = (extraClass = '') => {
    if (!visualizerEnabled || reduceMotion || !nebulaEffectsOn) return null;
    return (
      <div className={`nebula-spectrum ${extraClass}`} aria-hidden="true">
        <SpectrumVisualizer active={isPlaying} bars={22} width={220} height={40} />
      </div>
    );
  };

  return (
    <div
      ref={stageRef}
      className="nebula-root nebula-enter fixed inset-0 z-[60] overflow-hidden select-none"
      data-testid="nebula-stage"
      data-layout={nebulaLayout}
    >
      {/* ---------- Living backdrop ---------- */}
      {nebulaBackdropOn && currentTrack.coverUrl && (
        <img
          src={currentTrack.coverUrl}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="nebula-art-layer pointer-events-none"
        />
      )}
      <div className="nebula-aurora" aria-hidden="true">
        <span className="nebula-blob nebula-blob-1" />
        <span className="nebula-blob nebula-blob-2" />
        <span className="nebula-blob nebula-blob-3" />
      </div>
      <div className="nebula-conic" aria-hidden="true" />
      <NebulaParticles
        active={nebulaStageOpen}
        enabled={nebulaEffectsOn}
        reduceMotion={reduceMotion}
        quality={nebulaQuality}
        className="z-[1]"
      />
      <div className="nebula-grain" aria-hidden="true" />
      <div className="nebula-vignette" aria-hidden="true" />

      {/* ---------- Floating pill top bar ---------- */}
      <div className="absolute top-0 left-0 right-0 z-30 flex items-center justify-between gap-2 sm:gap-3 p-3 sm:p-4 pointer-events-none">
        <div className="nebula-glass pointer-events-auto rounded-full flex items-center gap-0.5 sm:gap-1 pl-2.5 pr-1.5 h-11 sm:h-12 shrink-0">
          <span className="flex items-center gap-2 pr-2">
            <Waves className="w-4 h-4 sm:w-5 sm:h-5 text-[var(--aura-accent)]" />
            <span className="nebula-logo-text hidden sm:inline font-display font-black text-xs sm:text-sm tracking-wider whitespace-nowrap">
              AURA NEBULA
            </span>
          </span>
          <button
            type="button"
            onClick={playPrev}
            title={t('Bài trước', 'Previous track')}
            className={iconBtnClass}
          >
            <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
          <button
            type="button"
            onClick={playNext}
            title={t('Bài tiếp theo', 'Next track')}
            className={iconBtnClass}
          >
            <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
          <button
            type="button"
            data-testid="nebula-search-btn"
            onClick={() => {
              setNebulaStageOpen(false);
              setCommandPaletteOpen(true);
            }}
            title={t('Tìm kiếm', 'Search')}
            className={iconBtnClass}
          >
            <Search className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
          </button>
        </div>

        <div className="nebula-glass pointer-events-auto rounded-full flex items-center gap-0.5 sm:gap-1 px-1.5 sm:px-2 h-11 sm:h-12 shrink-0">
          <button
            type="button"
            onClick={() => void toggleFavorite(currentTrack)}
            title={isLiked ? t('Bỏ yêu thích', 'Remove from favorites') : t('Yêu thích', 'Add to favorites')}
            className={`${iconBtnClass} ${isLiked ? 'text-rose-400 hover:text-rose-300' : ''}`}
          >
            <Heart className={`w-4 h-4 sm:w-[18px] sm:h-[18px] ${isLiked ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            data-testid="nebula-layout-toggle-btn"
            onClick={toggleLayout}
            title={t('Đổi bố cục Ambient / Lyric Focus', 'Switch Ambient / Lyric Focus layout')}
            className="h-8 sm:h-9 px-2.5 rounded-full flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-white/85 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            {nebulaLayout === 'ambient' ? (
              <Waves className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
            ) : (
              <Type className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
            )}
            <span className="hidden md:inline whitespace-nowrap">{layoutLabel}</span>
          </button>

          <div ref={settingsRef} className="relative">
            <button
              type="button"
              data-testid="nebula-settings-btn"
              onClick={() => setSettingsOpen((v) => !v)}
              title={t('Màu sắc & hiệu ứng', 'Colors & effects')}
              className={`${iconBtnClass} ${settingsOpen ? 'bg-white/15 text-white' : ''}`}
            >
              <Palette className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
            </button>

            {settingsOpen && (
              <div className="nebula-settings nebula-glass-deep absolute right-0 top-12 sm:top-14 w-[268px] rounded-3xl p-3 z-50 space-y-2.5 shadow-2xl">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[10px] font-mono-dsp uppercase tracking-wider text-white/60">
                    {t('Màu chủ đề', 'Color theme')}
                  </span>
                  <span className="text-[11px] font-bold text-white">
                    {currentPresetMeta.name}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {presetList.map((p) => {
                    const active = normalizedTheme === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        title={`${p.name} — ${p.tagline}`}
                        onClick={() => setThemePreset(p.id)}
                        className={`nebula-swatch-btn aspect-square rounded-xl border border-white/25 cursor-pointer ${
                          active ? 'nebula-swatch-active' : ''
                        }`}
                        style={{ background: p.swatch }}
                      />
                    );
                  })}
                </div>
                <p className="px-1 text-[10.5px] leading-snug text-white/55">
                  {currentPresetMeta.tagline}
                </p>

                <div className="pt-1 border-t border-white/10 space-y-0.5">
                  <NebulaToggle
                    label={t('Đồng hồ lớn', 'Giant clock')}
                    checked={nebulaShowClock}
                    onChange={setNebulaShowClock}
                  />
                  <NebulaToggle
                    label={t('Ảnh bìa nền mờ', 'Blurred album backdrop')}
                    checked={nebulaBackdropOn}
                    onChange={setNebulaBackdropOn}
                  />
                  <NebulaToggle
                    label={t('Aura Sprite', 'Aura Sprite buddy')}
                    checked={nebulaBuddiesOn}
                    onChange={setNebulaBuddiesOn}
                  />
                  <NebulaToggle
                    label={t('Hạt sao & hiệu ứng', 'Star particles & effects')}
                    checked={nebulaEffectsOn}
                    onChange={setNebulaEffectsOn}
                  />
                  <NebulaToggle
                    label={t('Biểu tần âm thanh', 'Audio spectrum')}
                    checked={visualizerEnabled}
                    onChange={setVisualizerEnabled}
                  />
                  <NebulaToggle
                    label={t('Giảm chuyển động', 'Reduce motion')}
                    checked={reduceMotion}
                    onChange={setReduceMotion}
                  />

                  <div className="pt-1 border-t border-white/10 space-y-0.5">
                    <span className="px-1 text-[10px] font-mono-dsp uppercase tracking-wider text-white/60">
                      {t('Chất lượng hiệu ứng', 'Effect quality')}
                    </span>
                    <div className="grid grid-cols-3 gap-1 px-1">
                    {QUALITY_LABELS.map((q) => {
                      const active = nebulaQuality === q.id;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => setNebulaQuality(q.id)}
                          title={t(q.vi, q.en)}
                          className={`nebula-swatch-btn aspect-square rounded-xl border border-white/25 cursor-pointer text-[10px] font-medium ${
                            active
                              ? 'bg-white/20 text-white shadow-[0_0_12px_rgba(var(--nebula-c1),0.55)]'
                              : 'text-white/60 hover:text-white'
                          }`}
                        >
                          {q.id}
                        </button>
                      );
                    })}
                  </div>
                  </div>

                  <div className="pt-1 border-t border-white/10 space-y-0.5">
                    <span className="px-1 text-[10px] font-mono-dsp uppercase tracking-wider text-white/60">
                      {t('Đồng bộ lời (giây)', 'Lyric sync (sec)')}
                    </span>
                    <div className="flex items-center gap-2 px-1">
                      <button
                        type="button"
                        onClick={() => setLyricsOffsetSec(offsetSec - 0.25)}
                        className="w-6 h-6 rounded-lg bg-white/10 text-white text-xs font-bold flex items-center justify-center hover:bg-white/20 transition cursor-pointer disabled:opacity-30 disabled:pointer-events-none"
                        disabled={offsetSec <= -5}
                      >
                        −
                      </button>
                      <span className="w-8 text-[10px] font-mono-dsp text-white text-center">
                        {offsetSec.toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setLyricsOffsetSec(offsetSec + 0.25)}
                        className="w-6 h-6 rounded-lg bg-white/10 text-white text-xs font-bold flex items-center justify-center hover:bg-white/20 transition cursor-pointer disabled:opacity-30 disabled:pointer-events-none"
                        disabled={offsetSec >= 5}
                      >
                        +
                      </button>
                    </div>
                    <p className="px-1 text-[10px] leading-none text-white/45">
                      {t('Chỉnh độ trễ lời bài hát so với nhạc', 'Shift lyric timing against the music')}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            data-testid="nebula-close-btn"
            onClick={() => setNebulaStageOpen(false)}
            title={t('Thoát Nebula (Esc)', 'Exit Nebula (Esc)')}
            className={iconBtnClass}
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>
      </div>

      {/* ---------- Stage content ---------- */}
      <div className="relative z-10 h-full w-full flex flex-col pt-16 sm:pt-20 pb-24 sm:pb-24 px-4 sm:px-8 lg:px-12 overflow-hidden">
        {nebulaLayout === 'ambient' ? (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] gap-5 lg:gap-10 items-center">
            {/* Left: giant clock + cover hero */}
            <div className="flex flex-col items-center justify-center gap-4 sm:gap-6 min-w-0">
              {nebulaShowClock && (
                <div className="text-center lg:text-left">
                  <p className="nebula-clock-date">{dateString}</p>
                  <p className="nebula-clock-time">{clockHHMM}</p>
                </div>
              )}
              {renderHero('hidden sm:block w-full max-w-[min(44vh,360px)] mx-auto')}
            </div>

            {/* Right: lyric spotlight */}
            <div className="flex flex-col justify-center min-w-0 w-full">
              {renderAmbientLyrics()}
              {renderSpectrum('mt-8 sm:mt-10 self-center')}
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] gap-5 lg:gap-12 items-center">
            {/* Left: compact cover + track meta */}
            <div className="hidden lg:flex flex-col items-center justify-center gap-5 min-w-0">
              {renderHero('w-full max-w-[min(36vh,290px)] mx-auto')}
              <div className="text-center min-w-0 max-w-full">
                <p className="nebula-text-flow font-display font-extrabold text-lg sm:text-xl truncate">
                  {currentTrack.title}
                </p>
                <p className="text-white/60 text-sm truncate">{currentTrack.artist}</p>
              </div>
            </div>

            {/* Right: giant stacked karaoke lyrics */}
            <div className="flex flex-col justify-center min-w-0 w-full">
              <div className="lg:hidden mb-5 text-center min-w-0">
                <p className="nebula-text-flow font-display font-extrabold text-lg truncate">
                  {currentTrack.title}
                </p>
                <p className="text-white/60 text-xs truncate">{currentTrack.artist}</p>
              </div>
              {renderFocusLyrics()}
              {renderSpectrum('mt-8 sm:mt-10 self-center')}
            </div>
          </div>
        )}
      </div>

      {/* ---------- Queue panel (xl) ---------- */}
      {queueOpen && (
        <aside className="nebula-glass-deep hidden xl:flex flex-col absolute right-4 top-20 bottom-28 w-72 rounded-3xl p-3 z-20">
          <div className="flex items-center justify-between px-1 pb-2">
            <span className="text-[10px] font-mono-dsp uppercase tracking-wider text-white/60">
              {t('Tiếp theo', 'Up next')} • {queue.length}
            </span>
            <ListMusic className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
          </div>
          <div className="flex-1 overflow-y-auto no-scrollbar space-y-1">
            {queue.length === 0 ? (
              <p className="text-xs text-white/50 px-2 py-3">
                {t('Hàng chờ đang trống', 'Queue is empty')}
              </p>
            ) : (
              queue.slice(0, 30).map((queuedTrack, idx) => (
                <button
                  key={`${queuedTrack.id}-${idx}`}
                  type="button"
                  onClick={() =>
                    playTrack(
                      queuedTrack,
                      queue.slice(idx + 1),
                      activePlaylistContextId
                    )
                  }
                  className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-white/[0.08] text-left transition cursor-pointer"
                >
                  {queuedTrack.coverUrl ? (
                    <img
                      src={queuedTrack.coverUrl}
                      alt=""
                      className="w-9 h-9 rounded-lg object-cover shrink-0 border border-white/15"
                      draggable={false}
                    />
                  ) : (
                    <span className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                      <Music2 className="w-4 h-4 text-white/60" />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-bold text-white truncate">
                      {queuedTrack.title}
                    </span>
                    <span className="block text-[10.5px] text-white/55 truncate">
                      {queuedTrack.artist}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>
      )}

      {/* ---------- Aura Sprite orb buddy ---------- */}
      {nebulaBuddiesOn && (
        <div
          className={`absolute bottom-24 sm:bottom-28 z-30 flex flex-col items-end gap-2 right-4 sm:right-6 ${
            queueOpen ? 'xl:right-[19.5rem]' : ''
          }`}
        >
          {orbQuip && (
            <div
              key={`quip-${orbKey}`}
              className="nebula-bubble nebula-glass rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed text-white/90 max-w-[230px] shadow-2xl"
              role="status"
            >
              {orbQuip}
            </div>
          )}
          <div className="nebula-orb-wrap nebula-orb-float">
            <div className="nebula-sat-orbit" aria-hidden>
              <span className="nebula-sat nebula-sat-1" />
            </div>
            <div className="nebula-sat-orbit-rev" aria-hidden>
              <span className="nebula-sat nebula-sat-2" />
            </div>
            {orbKey > 0 && <span key={orbKey} className="nebula-burst-ring" aria-hidden />}
            <button
              type="button"
              data-testid="nebula-orb-btn"
              aria-label={t('Aura Sprite — chạm để trò chuyện', 'Aura Sprite — tap to say hi')}
              onClick={handleOrbClick}
              className="nebula-orb"
            />
          </div>
        </div>
      )}

      {/* ---------- Floating capsule dock ---------- */}
      <div className="absolute bottom-0 left-0 right-0 z-30 px-3 pb-3 sm:pb-4 flex justify-center pointer-events-none">
        <div
          className="nebula-dock pointer-events-auto flex items-center gap-2 sm:gap-3 w-full max-w-4xl pl-2.5 pr-2 sm:pl-3.5 sm:pr-2.5 py-2 sm:py-2.5"
          data-testid="nebula-dock"
        >
          {/* Mini spinning cover */}
          <div
            className={`nebula-mini-disc shrink-0 w-10 h-10 sm:w-12 sm:h-12 rounded-full overflow-hidden border-2 border-white/30 shadow-lg ${
              !isPlaying ? 'nebula-paused' : ''
            }`}
          >
            {currentTrack.coverUrl ? (
              <img
                src={currentTrack.coverUrl}
                alt=""
                className="w-full h-full object-cover"
                draggable={false}
              />
            ) : (
              <span className="w-full h-full flex items-center justify-center bg-black/60">
                <Music2 className="w-4 h-4 text-white/70" />
              </span>
            )}
          </div>

          {/* Title + artist */}
          <div className="hidden md:block min-w-0 w-36 lg:w-44 shrink-0">
            <p className="text-xs font-bold text-white truncate">{currentTrack.title}</p>
            <p className="text-[10.5px] text-white/55 truncate">{currentTrack.artist}</p>
          </div>

          {/* Transport + scrubber */}
          <div className="flex-1 min-w-0 flex flex-col gap-1">
            <div className="flex items-center justify-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={toggleShuffle}
                title={t('Phát ngẫu nhiên', 'Shuffle')}
                className={`${iconBtnClass} ${shuffle ? 'text-[var(--aura-accent)]' : ''}`}
              >
                <Shuffle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
              <button
                type="button"
                onClick={playPrev}
                title={t('Bài trước', 'Previous')}
                className={iconBtnClass}
              >
                <SkipBack className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
              </button>
              <button
                type="button"
                data-testid="nebula-play-btn"
                onClick={togglePlayPause}
                title={isPlaying ? t('Tạm dừng', 'Pause') : t('Phát', 'Play')}
                className="nebula-playbtn w-10 h-10 sm:w-11 sm:h-11 rounded-full p-[2.5px] shrink-0 cursor-pointer"
              >
                <span className="w-full h-full rounded-full bg-[#090910]/90 flex items-center justify-center text-white">
                  {isBuffering ? (
                    <Loader2 className="w-4 h-4 sm:w-[18px] sm:h-[18px] animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-4 h-4 sm:w-[18px] sm:h-[18px] fill-current" />
                  ) : (
                    <Play className="w-4 h-4 sm:w-[18px] sm:h-[18px] fill-current translate-x-[1px]" />
                  )}
                </span>
              </button>
              <button
                type="button"
                onClick={playNext}
                title={t('Bài tiếp theo', 'Next')}
                className={iconBtnClass}
              >
                <SkipForward className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
              </button>
              <button
                type="button"
                onClick={cycleRepeatMode}
                title={t('Chế độ lặp', 'Repeat mode')}
                className={`${iconBtnClass} ${repeatMode !== 'off' ? 'text-[var(--aura-accent)]' : ''}`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                ) : (
                  <Repeat className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                )}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span
                ref={dockTimeLeftRef}
                className="font-mono-dsp text-[10px] text-white/65 w-8 text-right shrink-0"
              >
                0:00
              </span>
              <div
                ref={dockBarRef}
                className="relative flex-1 h-4 flex items-center cursor-pointer touch-none select-none"
                onPointerDown={(e) => {
                  dockDragRef.current = e.pointerId;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  seekDockAtClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (dockDragRef.current === e.pointerId) seekDockAtClientX(e.clientX);
                }}
                onPointerUp={(e) => {
                  if (dockDragRef.current === e.pointerId) dockDragRef.current = null;
                }}
                onPointerCancel={() => {
                  dockDragRef.current = null;
                }}
              >
                <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    ref={dockFillRef}
                    className="nebula-progress-fill h-full w-full origin-left rounded-full"
                    style={{ transform: 'scaleX(0)' }}
                  />
                </div>
              </div>
              <span
                ref={dockTimeRightRef}
                className="font-mono-dsp text-[10px] text-white/50 w-9 shrink-0"
              >
                -0:00
              </span>
            </div>
          </div>

          {/* Volume */}
          <div className="hidden lg:flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleMute}
              title={isMuted ? t('Bỏ tắt tiếng', 'Unmute') : t('Tắt tiếng', 'Mute')}
              className={iconBtnClass}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label={t('Âm lượng', 'Volume')}
              className="aura-slider w-20"
            />
          </div>

          {/* Queue toggle */}
          <button
            type="button"
            onClick={() => setQueueOpen((v) => !v)}
            title={t('Hàng chờ phát', 'Play queue')}
            className={`${iconBtnClass} hidden xl:flex ${queueOpen ? 'text-[var(--aura-accent)] bg-white/10' : ''}`}
          >
            <ListMusic className="w-[18px] h-[18px]" />
          </button>
        </div>
      </div>
    </div>
  );
});
