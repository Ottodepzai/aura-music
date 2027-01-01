import { ALCHEMY_RECIPE_META, transitionGuardFloor, type Track } from '@auramix/shared';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpDown,
  FastForward,
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  PanelRight,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Repeat,
  Repeat1,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { useAuraStore } from '../store/useAuraStore';
import { tx, type AppLanguage } from '../utils/i18n';
import { formatDuration } from './CamelotPill';
import { DualCoverFusionStage } from './DualCoverFusionStage';
import { SaveTrackButton } from './SaveTrackToPlaylist';
import { SpectrumVisualizer } from './SpectrumVisualizer';

function buildTrackShareUrl(track: Track): string {
  const raw = (track.streamId || track.id || '').replace(/^(ytm:|yt:|sp:|local:|demo:)/, '');
  if (track.source === 'spotify') {
    return raw
      ? `https://open.spotify.com/track/${raw}`
      : `https://open.spotify.com/search/${encodeURIComponent(`${track.title} ${track.artist}`)}`;
  }
  if (track.source === 'local') return '';
  return raw && /^[\w-]{11}$/.test(raw)
    ? `https://www.youtube.com/watch?v=${raw}`
    : `https://music.youtube.com/search?q=${encodeURIComponent(`${track.title} ${track.artist}`)}`;
}

async function shareOrCopyTrack(
  track: Track,
  language: AppLanguage,
  showToast: (msg: string) => void
) {
  const url = buildTrackShareUrl(track);
  const heading = `${track.title} — ${track.artist}`;
  const text = tx(
    language,
    `Nghe "${track.title}" của ${track.artist} trên AuraMix`,
    `Listen to "${track.title}" by ${track.artist} on AuraMix`
  );
  if (url && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: heading, text, url });
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }
  }
  const payload = url ? `${heading}\n${text}\n${url}` : `${heading}\n${text}`;
  let copied = false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(payload);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied && typeof document !== 'undefined') {
    const ta = document.createElement('textarea');
    ta.value = payload;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    document.body.removeChild(ta);
  }
  showToast(
    copied
      ? tx(language, `✓ Đã chép liên kết "${track.title}"`, `✓ Link copied for "${track.title}"`)
      : tx(language, 'Không thể chia sẻ bài hát lúc này', 'Could not share this track right now')
  );
}

export const PlayerBar: React.FC<{
  onTogglePip: () => void;
}> = React.memo(({ onTogglePip }) => {
  const {
    currentTrack,
    queue,
    isPlaying,
    isBuffering,
    playbackError,
    setPlaybackError,
    setSwapTargetTrack,
    playTrack,
    jumpToTransitionPreview,
    shuffle,
    repeatMode,
    currentTime,
    duration,
    volume,
    isMuted,
    isTransitioning,
    transitionHeld,
    activeRecipe,
    outgoingTrack,
    incomingTrack,
    upcomingTransition,
    togglePlayPause,
    playNext,
    playPrev,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeatMode,
    lyricsOpen,
    setLyricsOpen,
    nebulaStageOpen,
    setNebulaStageOpen,
    dspPopoverOpen,
    setDspPopoverOpen,
    rightPanel,
    setRightPanel,
    pipActive,
    dsp,
    reduceMotion,
    isLiked,
    toggleFavorite,
    abLoop,
    cycleAbLoop,
    clearAbLoop,
    sponsorBlockEnabled,
    currentSponsorSegments,
    visualizerEnabled,
    downloadTrackToComputer,
    language,
    showToast,
  } = useAuraStore(
    useShallow((s) => ({
      currentTrack: s.currentTrack,
      queue: s.queue,
      isPlaying: s.isPlaying,
      isBuffering: s.isBuffering,
      playbackError: s.playbackError,
      setPlaybackError: s.setPlaybackError,
      setSwapTargetTrack: s.setSwapTargetTrack,
      playTrack: s.playTrack,
      jumpToTransitionPreview: s.jumpToTransitionPreview,
      shuffle: s.shuffle,
      repeatMode: s.repeatMode,
      currentTime: s.currentTime,
      duration: s.duration,
      volume: s.volume,
      isMuted: s.isMuted,
      isTransitioning: s.isTransitioning,
      transitionHeld: s.transitionHeld,
      activeRecipe: s.activeRecipe,
      outgoingTrack: s.outgoingTrack,
      incomingTrack: s.incomingTrack,
      upcomingTransition: s.upcomingTransition,
      togglePlayPause: s.togglePlayPause,
      playNext: s.playNext,
      playPrev: s.playPrev,
      seekTo: s.seekTo,
      setVolume: s.setVolume,
      toggleMute: s.toggleMute,
      toggleShuffle: s.toggleShuffle,
      cycleRepeatMode: s.cycleRepeatMode,
      lyricsOpen: s.lyricsOpen,
      setLyricsOpen: s.setLyricsOpen,
      nebulaStageOpen: s.nebulaStageOpen,
      setNebulaStageOpen: s.setNebulaStageOpen,
      dspPopoverOpen: s.dspPopoverOpen,
      setDspPopoverOpen: s.setDspPopoverOpen,
      rightPanel: s.rightPanel,
      setRightPanel: s.setRightPanel,
      pipActive: s.pipActive,
      dsp: s.dsp,
      reduceMotion: s.reduceMotion,
      isLiked: Boolean(
        s.currentTrack &&
          (s.favoriteKeySet.has(s.currentTrack.id) ||
            (s.currentTrack.streamId && s.favoriteKeySet.has(s.currentTrack.streamId)))
      ),
      toggleFavorite: s.toggleFavorite,
      abLoop: s.abLoop,
      cycleAbLoop: s.cycleAbLoop,
      clearAbLoop: s.clearAbLoop,
      sponsorBlockEnabled: s.sponsorBlockEnabled,
      currentSponsorSegments: s.currentSponsorSegments,
      visualizerEnabled: s.visualizerEnabled,
      downloadTrackToComputer: s.downloadTrackToComputer,
      language: s.language,
      showToast: s.showToast,
    }))
  );

  const barRef = useRef<HTMLDivElement>(null);
  const hairlineFillRef = useRef<HTMLDivElement>(null);
  const scrubberFillRef = useRef<HTMLDivElement>(null);
  const scrubberThumbRef = useRef<HTMLSpanElement>(null);
  const timeElapsedRef = useRef<HTMLSpanElement>(null);
  const timeRemainRef = useRef<HTMLSpanElement>(null);
  const scrubPointerIdRef = useRef<number | null>(null);
  const [volOpen, setVolOpen] = useState(false);

  // 120fps Direct-DOM Scrubber & Hairline Glide (zero layout thrash, zero React re-renders!)
  useEffect(() => {
    if (lyricsOpen || nebulaStageOpen || !currentTrack) return;
    let raf = 0;
    let lastSec = -1;

    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) return;
      const eng = getGlobalAudioEngine();
      const t = eng ? eng.getActiveCurrentTime() : useAuraStore.getState().currentTime;
      const dur = Math.max(1, useAuraStore.getState().duration || currentTrack.duration || 1);
      const r = Math.max(0, Math.min(1, t / dur));

      if (hairlineFillRef.current) {
        hairlineFillRef.current.style.transform = `scaleX(${r.toFixed(4)})`;
      }
      if (scrubberFillRef.current) {
        scrubberFillRef.current.style.transform = `scaleX(${r.toFixed(4)})`;
      }
      if (scrubberThumbRef.current) {
        scrubberThumbRef.current.style.left = `${(r * 100).toFixed(2)}%`;
      }
      const s = Math.floor(t);
      if (s !== lastSec) {
        lastSec = s;
        if (timeElapsedRef.current) timeElapsedRef.current.textContent = formatDuration(t);
        if (timeRemainRef.current) {
          timeRemainRef.current.textContent = `-${formatDuration(Math.max(0, dur - t))}`;
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [lyricsOpen, nebulaStageOpen, currentTrack?.id, currentTrack?.duration]);

  // Full-Screen Stage / Aura Nebula render their own harmonized floating pill console when a track is active
  if ((lyricsOpen || nebulaStageOpen) && currentTrack) return null;

  const effectiveDuration = Math.max(1, duration || currentTrack?.duration || 1);
  const progressPct = Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100));
  const remainingSec = Math.max(0, effectiveDuration - currentTime);

  const overlapSec = upcomingTransition?.overlapSeconds ?? 5;
  const guardFloor = transitionGuardFloor(effectiveDuration, currentTrack?.realEnd);
  const effectiveCueOut =
    currentTrack?.cueOut && currentTrack.cueOut >= guardFloor && currentTrack.cueOut <= effectiveDuration
      ? currentTrack.cueOut
      : Math.max(guardFloor, effectiveDuration - 6.5);
  const triggerSec = Math.max(guardFloor, effectiveCueOut - overlapSec);
  const transitionStartPct = Math.max(0, Math.min(98, (triggerSec / effectiveDuration) * 100));

  const hasActiveDsp =
    dsp.slowedReverb ||
    dsp.nightcore ||
    Math.abs((dsp.playbackRate ?? 1) - 1) > 0.005 ||
    dsp.spatial8D ||
    Boolean(dsp.reverbEnabled) ||
    Boolean(dsp.delayEnabled) ||
    (dsp.preampDb ?? 0) !== 0 ||
    (dsp.autoEqProfile && dsp.autoEqProfile !== 'none') ||
    dsp.karaokeLevel > 0.02 ||
    dsp.eqPreset !== 'Flat' ||
    Object.values(dsp.ambient).some((v) => v > 0.01);

  const liveRecipeKey = activeRecipe ?? upcomingTransition?.recipe ?? null;
  const liveRecipeBadge = liveRecipeKey
    ? ALCHEMY_RECIPE_META[liveRecipeKey]?.badge ?? 'Alchemy'
    : 'Velvet Wash';
  const hudOutgoing = outgoingTrack ?? currentTrack;
  const hudIncoming = incomingTrack ?? queue[0] ?? null;

  const seekAtClientX = (clientX: number) => {
    const rect = barRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    seekTo(ratio * effectiveDuration);
  };

  const handleBarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    scrubPointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if synthetic event
    }
    seekAtClientX(e.clientX);
  };

  const handleBarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubPointerIdRef.current !== e.pointerId) return;
    seekAtClientX(e.clientX);
  };

  const handleBarPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubPointerIdRef.current !== e.pointerId) return;
    scrubPointerIdRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed bottom-[calc(60px+env(safe-area-inset-bottom))] md:bottom-3 left-1/2 -translate-x-1/2 z-30 md:z-40 w-[calc(100vw-12px)] md:w-[min(1040px,calc(100vw-20px))] pointer-events-auto">
      {/* Dual-Avatar Vinyl Fusion Portal Rising Above Centered Pill Dock During Transitions */}
      <DualCoverFusionStage
        active={isTransitioning}
        trackA={hudOutgoing}
        trackB={hudIncoming}
        held={transitionHeld}
        recipe={liveRecipeKey}
        reduceMotion={reduceMotion}
        variant="dock"
      />

      {playbackError && (
        <div className="mb-2 px-3.5 py-2 rounded-2xl bg-rose-950/95 border border-rose-500/40 flex flex-wrap items-center justify-between gap-2 text-xs shadow-2xl">
          <div className="flex items-center gap-2 text-rose-200 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="truncate">
              <strong>
                {tx(language, 'Không thể phát', 'Playback failed')} ({playbackError.track.title}):
              </strong>{' '}
              {playbackError.message}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setSwapTargetTrack(playbackError.track)}
              className="px-2.5 py-1 rounded-full bg-amber-400 text-black font-bold text-[11px] inline-flex items-center gap-1 hover:bg-amber-300 transition"
            >
              <ArrowUpDown className="w-3 h-3" /> {tx(language, 'Đổi nguồn', 'Swap')}
            </button>
            <button
              onClick={() => playTrack(playbackError.track)}
              className="px-2.5 py-1 rounded-full bg-white text-black font-bold text-[11px] inline-flex items-center gap-1 transition"
            >
              <RefreshCw className="w-3 h-3" /> {tx(language, 'Thử lại', 'Retry')}
            </button>
            <button
              onClick={() => setPlaybackError(null)}
              className="p-1 text-rose-300 hover:text-white"
              title={tx(language, 'Đóng', 'Dismiss')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Centered Floating Pill Console Capsule (Image 1 & Image 2 signature dock) */}
      <footer
        data-testid="floating-spatial-console"
        className="w-full h-[62px] sm:h-[64px] px-2.5 sm:px-4 aura-console-dock rounded-[20px] sm:rounded-[22px] flex items-center justify-between gap-2 sm:gap-3.5 select-none relative overflow-hidden"
      >
        {/* Subtle Bottom Progress Hairline (GPU scaleX, zero width reflow!) */}
        <div className="absolute inset-x-4 bottom-0 h-[2px] bg-white/[0.06] pointer-events-none overflow-hidden">
          <div
            ref={hairlineFillRef}
            style={{
              transform: `scaleX(${(progressPct / 100).toFixed(4)})`,
              background: 'var(--aura-accent)',
            }}
            className="h-full w-full origin-left will-change-transform"
          />
        </div>

        {/* Left: Compact Transport Cluster (Shuffle, Prev, Play/Pause, Next, Repeat — Image 2 order) */}
        <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
          <button
            onClick={toggleShuffle}
            title={tx(language, 'Trộn bài', 'Shuffle')}
            className={`hidden sm:flex p-1.5 rounded-full transition ${
              shuffle ? 'text-[var(--aura-accent)] bg-white/[0.08]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={playPrev}
            title={tx(language, 'Bài trước', 'Previous')}
            className="p-1.5 text-zinc-300 hover:text-white transition"
          >
            <SkipBack className="w-4 h-4 fill-current" />
          </button>

          <button
            onClick={togglePlayPause}
            title={
              isBuffering
                ? tx(language, 'Đang nạp nhạc...', 'Buffering...')
                : isPlaying
                  ? tx(language, 'Tạm dừng', 'Pause')
                  : tx(language, 'Phát nhạc', 'Play')
            }
            className="w-9 h-9 rounded-full bg-white text-black hover:scale-105 active:scale-95 flex items-center justify-center transition shadow-md shrink-0"
          >
            {isBuffering ? (
              <Loader2 className="w-4 h-4 animate-spin text-black" />
            ) : isPlaying ? (
              <Pause className="w-4 h-4 fill-black" />
            ) : (
              <Play className="w-4 h-4 fill-black ml-0.5" />
            )}
          </button>

          <button
            onClick={playNext}
            title={tx(language, 'Bài kế tiếp', 'Next')}
            className="p-1.5 text-zinc-300 hover:text-white transition"
          >
            <SkipForward className="w-4 h-4 fill-current" />
          </button>

          <button
            onClick={cycleRepeatMode}
            title={`${tx(language, 'Lặp lại', 'Repeat')}: ${
              repeatMode === 'one'
                ? tx(language, 'Một bài', 'One')
                : repeatMode === 'all'
                  ? tx(language, 'Tất cả', 'All')
                  : tx(language, 'Tắt', 'Off')
            }`}
            className={`hidden sm:flex p-1.5 rounded-full transition ${
              repeatMode !== 'off'
                ? 'text-[var(--aura-accent)] bg-white/[0.08]'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="w-3.5 h-3.5" />
            ) : (
              <Repeat className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <div className="h-6 w-px bg-white/[0.08] shrink-0 hidden sm:block" />

        {/* Center: 1:1 Square Song Avatar + Title / Crossfading Status + Scrubber */}
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={() => setRightPanel('nowPlaying')}
                title={tx(language, 'Đang phát', 'Now playing')}
                aria-label={tx(language, 'Mở bảng đang phát', 'Open now playing')}
                aria-expanded={rightPanel === 'nowPlaying'}
                className="relative w-11 h-11 shrink-0 group"
              >
                {isTransitioning && hudIncoming && hudOutgoing ? (
                  <div className="relative w-11 h-11">
                    <motion.img
                      key={`out-${hudOutgoing.id}`}
                      src={hudOutgoing.coverUrl}
                      alt={hudOutgoing.title}
                      initial={reduceMotion ? false : { opacity: 0.4, scale: 0.9 }}
                      animate={{ opacity: 0.78, scale: 1 }}
                      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                      className="w-8 h-8 aspect-square rounded-lg object-cover border border-white/20 absolute top-0 left-0"
                    />
                    <motion.img
                      key={`in-${hudIncoming.id}`}
                      src={hudIncoming.coverUrl}
                      alt={hudIncoming.title}
                      initial={reduceMotion ? false : { opacity: 0, scale: 0.78, x: 6, y: 6 }}
                      animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
                      transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                      className="w-8.5 h-8.5 aspect-square rounded-lg object-cover border border-sky-300/60 shadow-lg absolute bottom-0 right-0 z-10"
                    />
                  </div>
                ) : (
                  <div className="relative w-11 h-11 rounded-xl overflow-hidden border border-white/15 shadow-md">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.img
                        key={currentTrack.coverUrl || currentTrack.id}
                        src={currentTrack.coverUrl}
                        alt={currentTrack.title}
                        decoding="async"
                        initial={reduceMotion ? false : { opacity: 0, scale: 0.86, x: 5, y: 5 }}
                        animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
                        exit={reduceMotion ? undefined : { opacity: 0, scale: 0.92 }}
                        transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                        className="w-full h-full aspect-square object-cover group-hover:scale-105 transition-transform duration-300 block"
                      />
                    </AnimatePresence>
                  </div>
                )}
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setLyricsOpen(true)}
                      className="text-[13px] font-bold text-white hover:text-[var(--aura-accent)] truncate text-left transition"
                    >
                      {currentTrack.title}
                    </button>

                    <button
                      type="button"
                      data-testid="dock-favorite-btn"
                      onClick={() => void toggleFavorite(currentTrack)}
                      title={
                        isLiked
                          ? tx(language, 'Bỏ Yêu thích (L)', 'Remove from Favorites (L)')
                          : tx(language, 'Thêm vào Yêu thích (L)', 'Add to Favorites (L)')
                      }
                      className={`p-1 rounded-full transition shrink-0 ${
                        isLiked
                          ? 'text-rose-400 hover:bg-rose-500/15'
                          : 'text-zinc-500 hover:text-rose-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${isLiked ? 'fill-rose-500 text-rose-500' : ''}`} />
                    </button>

                    <button
                      type="button"
                      data-testid="dock-share-btn"
                      onClick={() => void shareOrCopyTrack(currentTrack, language, showToast)}
                      title={tx(language, 'Chia sẻ bài hát', 'Share track')}
                      aria-label={tx(language, 'Chia sẻ bài hát', 'Share track')}
                      className="p-1 rounded-full transition shrink-0 text-zinc-500 hover:text-sky-300 hover:bg-white/[0.06]"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>

                    {visualizerEnabled && !reduceMotion && (
                      <SpectrumVisualizer
                        active={isPlaying}
                        bars={11}
                        width={34}
                        height={14}
                        className="hidden lg:block ml-0.5"
                      />
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      data-testid="dock-ab-loop-btn"
                      onClick={cycleAbLoop}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        clearAbLoop();
                      }}
                      title={tx(
                        language,
                        'Lặp đoạn A–B (Ấn lần 1: Điểm A • Lần 2: Điểm B • Lần 3: Tắt)',
                        'A–B Segment Loop (1st tap: Point A • 2nd: Point B • 3rd: Off)'
                      )}
                      className={`hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-full border text-[9.5px] font-mono-dsp font-bold transition ${
                        abLoop?.end !== null && abLoop
                          ? 'bg-cyan-400 text-black border-cyan-300 shadow'
                          : abLoop
                            ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50 animate-pulse'
                            : 'bg-white/[0.05] hover:bg-white/[0.12] border-white/10 text-zinc-400 hover:text-white'
                      }`}
                    >
                      {abLoop?.end !== null && abLoop ? 'A–B' : abLoop ? 'A…' : 'A-B'}
                    </button>

                    {queue.length > 0 && !isTransitioning && (
                      <button
                        type="button"
                        onClick={jumpToTransitionPreview}
                        data-testid="dock-test-mix-btn"
                        title={tx(
                          language,
                          `Nghe thử đoạn chuyển sang "${queue[0]?.title ?? 'bài kế'}"`,
                          `Preview transition into "${queue[0]?.title ?? 'next song'}"`
                        )}
                        className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 text-[10px] font-semibold text-[var(--aura-accent)] transition shrink-0"
                      >
                        <FastForward className="w-2.5 h-2.5" />
                        <span>{tx(language, 'Thử Mix', 'Test Mix')}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="text-[11px] text-zinc-400 truncate">
                  {isTransitioning && hudIncoming ? (
                    <span className="text-[var(--aura-accent)] font-semibold">
                      {currentTrack.artist} • {tx(language, 'Đang trộn', 'Crossfading')} ({liveRecipeBadge}) →{' '}
                      {hudIncoming.title}
                    </span>
                  ) : (
                    <span>
                      {currentTrack.artist} •{' '}
                      <span className="font-mono-dsp text-[10px] text-zinc-500">
                        {Math.round(currentTrack.bpm || 120)} BPM • {currentTrack.camelotKey}
                      </span>
                    </span>
                  )}
                </div>

                {/* Inline Sleek Scrubber with 120fps GPU scaleX, Touch Drag & Musical Outro Sweet-Spot Indicator */}
                <div className="mt-1 flex items-center gap-2">
                  <span ref={timeElapsedRef} className="text-[9.5px] font-mono-dsp text-zinc-400 shrink-0">
                    {formatDuration(currentTime)}
                  </span>
                  <div
                    ref={barRef}
                    onPointerDown={handleBarPointerDown}
                    onPointerMove={handleBarPointerMove}
                    onPointerUp={handleBarPointerUp}
                    onPointerCancel={handleBarPointerUp}
                    title={tx(language, 'Chạm hoặc kéo để tua nhạc', 'Tap or drag to seek')}
                    className="relative flex-1 h-3.5 flex items-center cursor-pointer group touch-none"
                  >
                    <div className="w-full h-[3px] rounded-full bg-white/15 relative overflow-hidden">
                      {/* SponsorBlock Non-Music Segment Markers (Lime/Emerald) */}
                      {sponsorBlockEnabled &&
                        currentSponsorSegments.map((seg, i) => {
                          const leftPct = Math.max(0, Math.min(100, (seg.start / effectiveDuration) * 100));
                          const widthPct = Math.max(
                            0.8,
                            Math.min(100 - leftPct, ((seg.end - seg.start) / effectiveDuration) * 100)
                          );
                          return (
                            <div
                              key={`sb-${i}-${seg.start}`}
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              title={`SponsorBlock Auto-Skip (${formatDuration(seg.start)} → ${formatDuration(seg.end)})`}
                              className="absolute inset-y-0 bg-emerald-400/75 z-[1]"
                            />
                          );
                        })}

                      {/* Active A-B Loop Highlight Region */}
                      {abLoop && (
                        <div
                          style={{
                            left: `${Math.max(0, Math.min(99, (abLoop.start / effectiveDuration) * 100))}%`,
                            width: `${Math.max(
                              1.2,
                              Math.min(
                                100,
                                (((abLoop.end ?? effectiveDuration) - abLoop.start) / effectiveDuration) * 100
                              )
                            )}%`,
                          }}
                          className="absolute inset-y-0 bg-cyan-400/65 z-[2]"
                        />
                      )}

                      {queue.length > 0 && !abLoop?.end && (
                        <div
                          style={{
                            left: `${transitionStartPct}%`,
                            width: `${100 - transitionStartPct}%`,
                          }}
                          className="absolute inset-y-0 bg-amber-400/35"
                        />
                      )}
                      <div
                        ref={scrubberFillRef}
                        style={{ transform: `scaleX(${(progressPct / 100).toFixed(4)})` }}
                        className="h-full w-full origin-left rounded-full bg-white group-hover:bg-[var(--aura-accent)] transition-colors will-change-transform relative z-[3]"
                      />
                    </div>
                    <span
                      ref={scrubberThumbRef}
                      style={{ left: `${progressPct}%` }}
                      className="w-2.5 h-2.5 rounded-full bg-white shadow -translate-x-1/2 absolute opacity-90 group-hover:scale-125 transition-transform pointer-events-none"
                    />
                  </div>
                  <span ref={timeRemainRef} className="text-[9.5px] font-mono-dsp text-zinc-500 shrink-0">
                    -{formatDuration(remainingSec)}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="text-xs text-zinc-500 truncate">
              {tx(language, 'Chọn một bài nhạc để bắt đầu phối DJ', 'Select a song to start mixing')}
            </div>
          )}
        </div>

        {/* Right: Queue, Full Stage, DSP, PiP, Volume */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {currentTrack && <SaveTrackButton track={currentTrack} />}
          <button type="button" onClick={() => setRightPanel('nowPlaying')}
            title={tx(language, 'Đang phát', 'Now playing')} aria-pressed={rightPanel === 'nowPlaying'}
            className={`hidden rounded-xl p-2 transition lg:inline-flex ${rightPanel === 'nowPlaying'
              ? 'bg-white/14 text-white' : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'}`}>
            <PanelRight size={16} aria-hidden />
          </button>
          <button
            onClick={() => setRightPanel('queue')}
            title={tx(language, 'Danh sách phát tiếp theo', 'Continue Playing Queue')}
            className={`p-1.5 sm:p-2 rounded-xl transition ${
              rightPanel === 'queue'
                ? 'bg-white/14 text-white'
                : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <ListMusic className="w-4 h-4" />
          </button>

          <button
            onClick={() => setNebulaStageOpen(true)}
            title={tx(
              language,
              'Aura Nebula Stage — Sân khấu vũ trụ đầy màu sắc',
              'Aura Nebula Stage — Colorful cosmic stage'
            )}
            data-testid="dock-nebula-btn"
            className="p-1.5 sm:p-2 rounded-xl bg-gradient-to-br from-[var(--aura-accent)]/25 via-transparent to-[var(--aura-accent-2)]/25 text-white hover:from-[var(--aura-accent)]/40 hover:to-[var(--aura-accent-2)]/40 border border-white/15 transition"
          >
            <Sparkles className="w-4 h-4 text-[var(--aura-accent)]" />
          </button>

          <button
            onClick={() => setLyricsOpen(true)}
            title={tx(
              language,
              'Sân Khấu Đĩa Than & Lời Nhạc Toàn Màn Hình',
              'Full-Screen Cover-Flow & Dual-Avatar Stage'
            )}
            data-testid="dock-fullscreen-btn"
            className="p-1.5 sm:p-2 rounded-xl text-zinc-300 hover:text-white hover:bg-white/[0.06] transition"
          >
            <Maximize2 className="w-4 h-4" />
          </button>

          <button
            onClick={() => setDspPopoverOpen(!dspPopoverOpen)}
            title={tx(
              language,
              'Hiệu ứng Âm thanh DSP, 8D & EQ 10 dải',
              'Audiophile DSP, 10-Band EQ & Ambient Lab'
            )}
            className={`p-1.5 sm:p-2 rounded-xl transition relative ${
              dspPopoverOpen || hasActiveDsp
                ? 'bg-white/14 text-[var(--aura-accent)]'
                : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            {hasActiveDsp && (
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--aura-accent)] absolute top-1.5 right-1.5" />
            )}
          </button>

          {currentTrack && currentTrack.source !== 'local' && (
            <button
              type="button"
              onClick={() => downloadTrackToComputer(currentTrack)}
              title={tx(
                language,
                'Tải tệp nhạc (.m4a) trực tiếp về thiết bị',
                'Download audio file (.m4a) to your device'
              )}
              className="hidden sm:flex p-2 rounded-xl text-zinc-400 hover:text-emerald-300 hover:bg-white/[0.06] transition"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            onClick={onTogglePip}
            data-testid="dock-pip-btn"
            title={tx(language, 'Trình phát thu gọn nổi (Mini-Player PiP)', 'Floating Mini-Player (PiP)')}
            className={`hidden md:flex p-2 rounded-xl transition ${
              pipActive
                ? 'bg-white/14 text-[var(--aura-accent)]'
                : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <PictureInPicture2 className="w-3.5 h-3.5" />
          </button>

          {/* Compact Volume Button + Slider (supports Mouse-Wheel Precise Volume ±3%) */}
          <div
            className="hidden sm:flex items-center gap-1.5 pl-1"
            onMouseEnter={() => setVolOpen(true)}
            onMouseLeave={() => setVolOpen(false)}
            onWheel={(e) => {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.03 : -0.03;
              setVolume(Math.max(0, Math.min(1, (isMuted ? 0 : volume) + delta)));
            }}
            title={`Âm lượng: ${Math.round((isMuted ? 0 : volume) * 100)}% (Lăn chuột để chỉnh mượt ±3%)`}
          >
            <button
              onClick={toggleMute}
              className="text-zinc-300 hover:text-white p-1.5 rounded-xl hover:bg-white/[0.06]"
              title={isMuted ? 'Unmute' : 'Mute'}
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : volume < 0.5 ? (
                <Volume1 className="w-4 h-4" />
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
              onChange={(e) => setVolume(Number.parseFloat(e.target.value))}
              className={`aura-slider transition-all duration-200 ${volOpen ? 'w-20 opacity-100' : 'w-14 opacity-80'}`}
            />
          </div>
        </div>
      </footer>
    </div>
  );
});
