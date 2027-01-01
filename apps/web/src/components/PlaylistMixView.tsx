import {
  ALCHEMY_RECIPE_META,
  createPresetTransition,
  deduplicatePlaylistTracks,
  DJ_SET_ARCS,
  formatPlaylistM3u8,
  formatPlaylistSetlist,
  getHarmonicCompatibility,
  normalizeMusicText,
  type AlchemyRecipe,
  type DjSetArcId,
  type Track,
  type TransitionConfig,
} from '@auramix/shared';
import {
  ArrowDown,
  ArrowDownCircle,
  ArrowUp,
  ArrowUpDown,
  AudioWaveform,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Disc3,
  Download,
  FastForward,
  FileDown,
  GripVertical,
  Heart,
  Import,
  ListChecks,
  ListPlus,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { useAuraStore, type PlaylistSortMode } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { prefetchTrackStreams } from '../utils/prefetch';
import { CamelotPill, formatDuration, SourceBadge } from './CamelotPill';
import { SaveTrackButton } from './SaveTrackToPlaylist';

const PLAYLIST_SORT_OPTIONS: { mode: PlaylistSortMode; vi: string; en: string }[] = [
  { mode: 'title_asc', vi: 'Tên bài A → Z', en: 'Title A → Z' },
  { mode: 'title_desc', vi: 'Tên bài Z → A', en: 'Title Z → A' },
  { mode: 'artist_asc', vi: 'Ca sĩ A → Z', en: 'Artist A → Z' },
  { mode: 'bpm_asc', vi: 'BPM thấp → cao', en: 'BPM low → high' },
  { mode: 'bpm_desc', vi: 'BPM cao → thấp', en: 'BPM high → low' },
  { mode: 'duration_asc', vi: 'Thời lượng ngắn → dài', en: 'Duration short → long' },
  { mode: 'duration_desc', vi: 'Thời lượng dài → ngắn', en: 'Duration long → short' },
  { mode: 'camelot', vi: 'Khóa Camelot (1A → 12B)', en: 'Camelot key (1A → 12B)' },
  { mode: 'date_added_desc', vi: 'Mới thêm gần đây', en: 'Recently added' },
  { mode: 'reverse', vi: 'Đảo ngược thứ tự', en: 'Reverse order' },
];

function resolveRowTransition(
  playlistId: string,
  fromTrack: Track,
  toTrack: Track,
  saved: TransitionConfig | undefined,
  harmonicLabel: 'Perfect Lock' | 'Harmonic' | 'Energy Boost' | 'Clash Risk'
): TransitionConfig {
  if (!saved || (saved.preset === 'Auto' && !saved.recipe)) {
    return createPresetTransition(playlistId, fromTrack, toTrack, 'Auto');
  }
  // Hard UI + Audio invariant: Clash Risk pairs NEVER display or run Sub Swap!
  if (harmonicLabel === 'Clash Risk' && saved.eqMode === 'center_bass_swap') {
    return createPresetTransition(playlistId, fromTrack, toTrack, 'Velvet Wash');
  }
  return saved;
}

function getRecipeBadgeInfo(cfg: TransitionConfig): { title: string; badge: string; detail: string } {
  const key: AlchemyRecipe =
    cfg.recipe ??
    (cfg.fxMode === 'ping_pong_dub'
      ? 'cosmic_dub_tail'
      : cfg.fxMode === 'vinyl_brake'
        ? 'vinyl_brake_drop'
        : cfg.fxMode === 'dreamscape_pad'
          ? 'dreamscape_ambient_bridge'
          : cfg.filterMode === 'band_sweep'
            ? 'air_bridge_lift'
            : cfg.eqMode === 'center_bass_swap'
              ? 'liquid_harmonic_morph'
              : 'velvet_ethereal_wash');
  const meta = ALCHEMY_RECIPE_META[key];
  const detail =
    key === 'liquid_harmonic_morph'
      ? '<=110Hz -10dB Sub'
      : key === 'velvet_ethereal_wash'
        ? '<=20% Velvet Reverb'
        : key === 'cosmic_dub_tail'
          ? '3/8 Stereo Dub'
          : key === 'air_bridge_lift'
            ? '320Hz Air Lift'
            : key === 'vinyl_brake_drop'
              ? 'Tape Filter Drop'
              : '-24dB Sine Bloom';
  return { title: meta.title, badge: meta.badge, detail };
}

/**
 * Bioluminescent left-edge Micro-FFT ribbon rendered ONLY on the active playing track row (60fps GPU canvas).
 */
const ActiveRowFftRibbon: React.FC<{ isPlaying: boolean; reduceMotion: boolean }> = ({
  isPlaying,
  reduceMotion,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    const render = (ts: number) => {
      const w = 4;
      const h = canvas.clientHeight || 48;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);

      const accent =
        getComputedStyle(document.documentElement).getPropertyValue('--aura-accent').trim() ||
        '#7C5CFF';
      const accent2 =
        getComputedStyle(document.documentElement).getPropertyValue('--aura-accent-2').trim() ||
        '#38E2FF';

      let energy = 0.45;
      const eng = getGlobalAudioEngine();
      if (eng && isPlaying && !reduceMotion) {
        energy = Math.min(1, 0.25 + eng.getBassEnergy() * 1.35);
      } else if (isPlaying && !reduceMotion) {
        energy = 0.45 + 0.35 * Math.sin(ts * 0.006);
      }

      const barH = Math.max(10, h * (0.35 + energy * 0.62));
      const y0 = (h - barH) / 2;
      const grad = ctx.createLinearGradient(0, y0, 0, y0 + barH);
      grad.addColorStop(0, accent2);
      grad.addColorStop(0.5, accent);
      grad.addColorStop(1, accent2);
      ctx.fillStyle = grad;
      ctx.fillRect(0, y0, w, barH);

      if (isPlaying && !reduceMotion) {
        raf = requestAnimationFrame(render);
      }
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, reduceMotion]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute left-0 inset-y-1.5 w-1 rounded-r-full pointer-events-none"
      style={{ boxShadow: '0 0 12px var(--aura-accent)' }}
    />
  );
};

export const PlaylistMixView: React.FC<{
  onSaveTrackOffline: (track: Track) => void;
  onSavePlaylistOffline: (playlistId: string) => void;
  onDropLocalFiles: (files: FileList) => void;
  onResyncPlaylist: (playlistId: string) => void;
}> = React.memo(({
  onSaveTrackOffline,
  onSavePlaylistOffline,
  onDropLocalFiles,
  onResyncPlaylist,
}) => {
  const {
    playlists,
    activePlaylistId,
    currentTrack,
    incomingTrack,
    activePlaylistContextId,
    isPlaying,
    isBuffering,
    isTransitioning,
    clickMixStyle,
    shuffle,
    toggleShuffle,
    playTrack,
    playTrackNext,
    togglePlayPause,
    jumpToTransitionPreview,
    togglePlaylistMixMode,
    craftPlaylistMixSet,
    openTransitionEditor,
    editingPair,
    rightPanel,
    offlineTrackIds,
    offlinePlaylistIds,
    setSwapTargetTrack,
    setDeleteTargetPlaylist,
    renamePlaylist,
    removeTrackFromPlaylist,
    reorderPlaylistTracks,
    sortPlaylistTracks,
    removeTracksFromPlaylist,
    enqueueTracks,
    deduplicatePlaylist,
    duplicatePlaylist,
    createPlaylist,
    setSyncModalOpen,
    mixCascadeTick,
    reduceMotion,
    favoriteKeySet,
    toggleFavorite,
    showToast,
    language,
  } = useAuraStore(
    useShallow((s) => ({
      playlists: s.playlists,
      activePlaylistId: s.activePlaylistId,
      currentTrack: s.currentTrack,
      incomingTrack: s.incomingTrack,
      activePlaylistContextId: s.activePlaylistContextId,
      isPlaying: s.isPlaying,
      isBuffering: s.isBuffering,
      isTransitioning: s.isTransitioning,
      clickMixStyle: s.clickMixStyle,
      shuffle: s.shuffle,
      toggleShuffle: s.toggleShuffle,
      playTrack: s.playTrack,
      playTrackNext: s.playTrackNext,
      togglePlayPause: s.togglePlayPause,
      jumpToTransitionPreview: s.jumpToTransitionPreview,
      togglePlaylistMixMode: s.togglePlaylistMixMode,
      craftPlaylistMixSet: s.craftPlaylistMixSet,
      openTransitionEditor: s.openTransitionEditor,
      editingPair: s.editingPair,
      rightPanel: s.rightPanel,
      offlineTrackIds: s.offlineTrackIds,
      offlinePlaylistIds: s.offlinePlaylistIds,
      setSwapTargetTrack: s.setSwapTargetTrack,
      setDeleteTargetPlaylist: s.setDeleteTargetPlaylist,
      renamePlaylist: s.renamePlaylist,
      removeTrackFromPlaylist: s.removeTrackFromPlaylist,
      reorderPlaylistTracks: s.reorderPlaylistTracks,
      sortPlaylistTracks: s.sortPlaylistTracks,
      removeTracksFromPlaylist: s.removeTracksFromPlaylist,
      enqueueTracks: s.enqueueTracks,
      deduplicatePlaylist: s.deduplicatePlaylist,
      duplicatePlaylist: s.duplicatePlaylist,
      createPlaylist: s.createPlaylist,
      setSyncModalOpen: s.setSyncModalOpen,
      mixCascadeTick: s.mixCascadeTick,
      reduceMotion: s.reduceMotion,
      favoriteKeySet: s.favoriteKeySet,
      toggleFavorite: s.toggleFavorite,
      showToast: s.showToast,
      language: s.language,
    }))
  );

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [craftMenuOpen, setCraftMenuOpen] = useState(false);
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [playlistFilter, setPlaylistFilter] = useState('');
  const [setlistCopied, setSetlistCopied] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedRows, setSelectedRows] = useState<Set<number>>(() => new Set());
  const [dragRowIndex, setDragRowIndex] = useState<number | null>(null);
  const [dragOverRowIndex, setDragOverRowIndex] = useState<number | null>(null);
  const craftMenuRef = useRef<HTMLDivElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const playlist = playlists.find((p) => p.id === activePlaylistId) ?? playlists[0];

  const duplicateCount = useMemo(
    () => deduplicatePlaylistTracks(playlist?.tracks ?? []).removedIds.length,
    [playlist?.tracks]
  );

  const handleCopySetlist = async () => {
    if (!playlist || playlist.tracks.length === 0) return;
    const text = formatPlaylistSetlist(playlist.name, playlist.tracks);
    let copied = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied && typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = text;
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
    if (copied) {
      setSetlistCopied(true);
      setTimeout(() => setSetlistCopied(false), 2000);
      showToast(
        tx(
          language,
          `Đã chép DJ Setlist (${playlist.tracks.length} bài kèm mốc giờ & BPM)`,
          `Copied DJ Setlist (${playlist.tracks.length} tracks with timestamps & BPM)`
        )
      );
    } else {
      showToast(
        tx(
          language,
          'Trình duyệt không cho phép sao chép vào bộ nhớ tạm',
          'Browser blocked clipboard access'
        )
      );
    }
  };

  const handleExportM3u8 = () => {
    if (!playlist || playlist.tracks.length === 0 || typeof document === 'undefined') return;
    const m3uContent = formatPlaylistM3u8(playlist.name, playlist.tracks);
    const safeFileBase =
      playlist.name
        .replace(/[\\/:*?"<>|]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || 'AuraMix-Set';
    const blob = new Blob([m3uContent], { type: 'audio/x-mpegurl;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeFileBase}.m3u8`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(
      tx(
        language,
        `✓ Đã xuất tệp "${safeFileBase}.m3u8" (${playlist.tracks.length} bài)`,
        `✓ Exported "${safeFileBase}.m3u8" (${playlist.tracks.length} tracks)`
      )
    );
  };

  useEffect(() => {
    setIsRenaming(false);
    setDraftName(playlist?.name ?? '');
  }, [playlist?.id, playlist?.name]);

  useEffect(() => {
    setPlaylistFilter('');
    setSelectMode(false);
    setSelectedRows(new Set());
    setSortMenuOpen(false);
  }, [playlist?.id]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [sortMenuOpen]);

  const indexedRows = useMemo(() => {
    if (!playlist) return [];
    const seenCounts = new Map<string, number>();
    return playlist.tracks.map((track, idx) => {
      const occurrence = seenCounts.get(track.id) ?? 0;
      seenCounts.set(track.id, occurrence + 1);
      const uniqueRowKey = occurrence === 0 ? track.id : `${track.id}__dup${occurrence}`;
      return { track, idx, uniqueRowKey };
    });
  }, [playlist]);

  const isFiltering = playlistFilter.trim().length > 0;
  const visibleRows = useMemo(() => {
    const raw = playlistFilter.trim();
    if (!raw) return indexedRows;
    const qLower = raw.toLowerCase();
    const qFolded = normalizeMusicText(raw);
    return indexedRows.filter(({ track }) => {
      const hay = `${track.title} ${track.artist} ${track.album} ${track.camelotKey} ${Math.round(track.bpm || 0)}`;
      if (hay.toLowerCase().includes(qLower)) return true;
      return Boolean(qFolded && normalizeMusicText(hay).includes(qFolded));
    });
  }, [indexedRows, playlistFilter]);

  useEffect(() => {
    if (!craftMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (craftMenuRef.current && !craftMenuRef.current.contains(e.target as Node)) {
        setCraftMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [craftMenuOpen]);

  const scheduleHoverPrefetch = (track: Track) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      prefetchTrackStreams([track]);
    }, 180);
  };

  const clearHoverPrefetch = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  const selectedIndices = useMemo(() => {
    const total = playlist?.tracks.length ?? 0;
    return [...selectedRows].filter((i) => i >= 0 && i < total).sort((a, b) => a - b);
  }, [selectedRows, playlist?.tracks.length]);

  const toggleRowSelection = (idx: number) => {
    setSelectedRows((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleSelectMode = () => {
    setSelectMode((v) => !v);
    setSelectedRows(new Set());
  };

  const handleMoveSelected = (dir: -1 | 1) => {
    if (!playlist || selectedIndices.length !== 1) return;
    const idx = selectedIndices[0]!;
    const target = idx + dir;
    if (target < 0 || target >= playlist.tracks.length) return;
    reorderPlaylistTracks(playlist.id, idx, target);
    setSelectedRows(new Set([target]));
  };

  const handleBulkRemove = () => {
    if (!playlist || selectedIndices.length === 0) return;
    const ids = [
      ...new Set(
        selectedIndices
          .map((i) => playlist.tracks[i]?.id)
          .filter((id): id is string => Boolean(id))
      ),
    ];
    void removeTracksFromPlaylist(playlist.id, ids);
    setSelectedRows(new Set());
  };

  const handleBulkQueue = () => {
    if (!playlist || selectedIndices.length === 0) return;
    const tracks = selectedIndices
      .map((i) => playlist.tracks[i])
      .filter((t): t is Track => Boolean(t));
    enqueueTracks(tracks);
    setSelectedRows(new Set());
  };

  const handleBulkOffline = () => {
    if (!playlist || selectedIndices.length === 0) return;
    selectedIndices
      .map((i) => playlist.tracks[i])
      .filter((t): t is Track => t !== undefined && t.source !== 'local')
      .forEach((t) => onSaveTrackOffline(t));
  };

  const handleRowDrop = (targetIdx: number) => {
    if (playlist && dragRowIndex !== null && dragRowIndex !== targetIdx) {
      reorderPlaylistTracks(playlist.id, dragRowIndex, targetIdx);
      if (selectMode) setSelectedRows(new Set([targetIdx]));
    }
    setDragRowIndex(null);
    setDragOverRowIndex(null);
  };

  // Stylish Empty Library State when all playlists have been deleted
  if (!playlist) {
    return (
      <div className="h-full aura-glass rounded-2xl flex flex-col items-center justify-center p-8 text-center select-none">
        <div className="w-16 h-16 rounded-2xl aura-prism-pill flex items-center justify-center mb-4">
          <Disc3 className="w-8 h-8 text-[var(--aura-accent)]" />
        </div>
        <h2 className="font-display font-bold text-xl text-white">
          {tx(language, 'Kho Nhạc Phối DJ Đang Trống', 'Your Obsidian Mix Vault Is Empty')}
        </h2>
        <p className="text-xs sm:text-sm text-zinc-400 max-w-md mt-1.5">
          {tx(
            language,
            'Tạo mới một bộ phối AuraMix Alchemy, đồng bộ playlist từ Spotify hoặc YouTube Music, hoặc kéo thả tệp nhạc trực tiếp vào đây.',
            'Create a fresh AuraMix Alchemy set, sync a Spotify or YouTube Music playlist URL, or drop lossless local audio files directly onto the stage.'
          )}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            onClick={() => void createPlaylist('Midnight Prism Set')}
            className="h-10 px-5 rounded-full aura-accent-btn text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> {tx(language, 'Tạo Bộ Mix Mới', 'Create New Mix Set')}
          </button>
          <button
            onClick={() => setSyncModalOpen(true)}
            className="h-10 px-5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition"
          >
            <Import className="w-4 h-4 text-[var(--aura-accent)]" />{' '}
            {tx(language, 'Nhập Spotify / YT Music', 'Import Spotify / YT Music')}
          </button>
        </div>
      </div>
    );
  }

  const isPlaylistPlaying = activePlaylistContextId === playlist.id && isPlaying;
  const heroBpm =
    activePlaylistContextId === playlist.id && currentTrack?.bpm
      ? currentTrack.bpm
      : playlist.tracks[0]?.bpm || 120;
  // 1 orbital revolution = 4 beats (1 bar) synced to the active track's BPM
  const orbitPeriodSec = Number(((60 / Math.max(65, Math.min(175, heroBpm))) * 4).toFixed(2));

  const totalSeconds = playlist.tracks.reduce((acc, t) => acc + (t.duration || 0), 0);
  const totalMins = Math.max(1, Math.round(totalSeconds / 60));
  const allOffline =
    offlinePlaylistIds.has(playlist.id) ||
    (playlist.tracks.length > 0 && playlist.tracks.every((t) => offlineTrackIds.has(t.id)));

  const handleHeaderPlay = () => {
    if (activePlaylistContextId === playlist.id && currentTrack) {
      togglePlayPause();
      return;
    }
    if (playlist.tracks[0]) {
      playTrack(playlist.tracks[0], playlist.tracks.slice(1), playlist.id);
    }
  };

  const commitRename = () => {
    setIsRenaming(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== playlist.name) {
      void renamePlaylist(playlist.id, trimmed);
    } else {
      setDraftName(playlist.name);
    }
  };

  return (
    <main
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files?.length) {
          onDropLocalFiles(e.dataTransfer.files);
        }
      }}
      className={`w-full min-w-0 h-full aura-glass rounded-2xl overflow-y-auto overflow-x-hidden relative transition ${
        isDraggingOver ? 'ring-2 ring-[var(--aura-accent)]' : ''
      }`}
    >
      {isDraggingOver && (
        <div className="absolute inset-0 z-30 bg-black/80 backdrop-blur-md flex flex-col items-center justify-center gap-2 pointer-events-none">
          <UploadCloud className="w-12 h-12 text-[var(--aura-accent)] animate-bounce" />
          <p className="font-display text-lg font-bold text-white">
            Drop Audio Files Into AuraMix Prism
          </p>
          <p className="text-xs text-zinc-400">
            Instant browser BPM, Camelot Key & backward vocal-band outro analysis
          </p>
        </div>
      )}

      {/* Luxury Editorial Header with Hero Floating Glass Album Pedestal & Colored Surface Reflection */}
      <div
        className="relative px-5 sm:px-7 pt-7 pb-6 border-b border-white/[0.07]"
        style={{
          background:
            'radial-gradient(125% 115% at 4% 0%, var(--aura-glow-1) 0%, rgba(12,15,24,0.38) 56%, transparent 100%)',
        }}
      >
        <div className="flex flex-col sm:flex-row items-start sm:items-end gap-6">
          {/* Hero Floating Glass Album Pedestal + Real Colored Ambient Reflection Beneath */}
          <div className="relative shrink-0 pb-2">
            {playlist.coverUrl && (
              <img
                src={playlist.coverUrl}
                alt=""
                aria-hidden="true"
                className="pointer-events-none select-none absolute -bottom-3 left-2 right-2 h-16 w-[calc(100%-16px)] object-cover rounded-full blur-2xl opacity-65 scale-y-50"
              />
            )}
            <div className="relative w-34 h-34 sm:w-44 sm:h-44 aspect-square rounded-2xl overflow-hidden shadow-2xl bg-zinc-950 border border-white/20 group">
              {playlist.coverUrl && (
                <img
                  src={playlist.coverUrl}
                  alt={playlist.name}
                  className="w-full h-full aspect-square object-cover group-hover:scale-105 transition duration-500 block"
                />
              )}
              <div className="absolute inset-0 aura-vinyl-sheen opacity-55 pointer-events-none" />
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  boxShadow:
                    'inset 0 1px 0 0 rgba(255,255,255,0.34), inset 0 -1px 0 0 rgba(0,0,0,0.45)',
                }}
              />
            </div>
          </div>

          <div className="w-full min-w-0 flex-1">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
              {playlist.mixMode ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full aura-prism-pill text-[var(--aura-accent)]">
                  <AudioWaveform className="w-3 h-3" /> Aetherial Alchemy Set
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full aura-frosted-pill">
                  Standard Set
                </span>
              )}
              {playlist.sourceUrl && (
                <span className="text-zinc-400 font-normal normal-case">• Synced Catalog</span>
              )}
            </div>

            {/* Inline Click-to-Rename Sculptural Editorial Title */}
            {isRenaming ? (
              <div className="mt-2.5 flex items-center gap-2 max-w-xl">
                <input
                  type="text"
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename();
                    if (e.key === 'Escape') {
                      setDraftName(playlist.name);
                      setIsRenaming(false);
                    }
                  }}
                  className="w-full font-editorial text-2xl sm:text-3xl font-extrabold bg-white/[0.08] border border-[var(--aura-accent)]/60 rounded-xl px-3 py-1 text-white outline-none"
                />
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitRename();
                  }}
                  className="p-2 rounded-xl aura-accent-btn shrink-0"
                  title="Save Name"
                >
                  <Check className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="mt-2.5 flex items-center gap-2 group/title min-w-0">
                <h1
                  onClick={() => setIsRenaming(true)}
                  title="Click to rename playlist"
                  className="font-editorial text-2xl sm:text-4xl font-extrabold tracking-tight text-white truncate cursor-text hover:text-[var(--aura-accent)] transition"
                >
                  {playlist.name}
                </h1>
                <button
                  type="button"
                  onClick={() => setIsRenaming(true)}
                  title="Rename Playlist"
                  className="opacity-0 group-hover/title:opacity-100 p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <p className="text-xs sm:text-sm text-zinc-300/85 mt-1.5 line-clamp-2">
              {playlist.description}
            </p>

            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300 mt-3 font-mono-dsp">
              <span className="font-sans font-semibold text-white">Dual-Deck DSP</span>
              <span>•</span>
              <span>
                {playlist.tracks.length} {tx(language, 'bài hát', 'tracks')}
              </span>
              <span>•</span>
              <span>
                ~{totalMins} {tx(language, 'phút', 'min')}
              </span>
              <span>•</span>
              <span className="text-[var(--aura-accent)]">{Math.round(heroBpm)} BPM</span>
            </div>
          </div>
        </div>

        {/* Action Toolbar: BPM-Orbiting Hero Play, Shuffle, Alchemy Mix Toggle, Craft Signature Mix Set, Offline, Re-Sync, Delete */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {/* Signature Animation #4: BPM-Synced Orbiting Luminous Ring Hero Play Button */}
            <div
              className="relative w-13 h-13 flex items-center justify-center shrink-0"
              style={{ ['--aura-orbit-period' as string]: `${orbitPeriodSec}s` }}
            >
              <div
                className={`absolute inset-0 rounded-full pointer-events-none ${
                  isPlaylistPlaying && !reduceMotion ? 'aura-orbit-ring opacity-100' : 'opacity-45'
                }`}
                style={{
                  background:
                    'conic-gradient(from 0deg, transparent 0deg, var(--aura-accent) 110deg, var(--aura-accent-2) 190deg, transparent 290deg)',
                  padding: '2px',
                  WebkitMask:
                    'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
                  WebkitMaskComposite: 'xor',
                  maskComposite: 'exclude',
                }}
              />
              <button
                onClick={handleHeaderPlay}
                className="w-11 h-11 rounded-full aura-accent-btn hover:scale-105 active:scale-95 flex items-center justify-center relative z-10"
                title={isPlaylistPlaying ? 'Pause' : 'Play Alchemy Mix'}
              >
                {isPlaylistPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>
            </div>

            <button
              onClick={toggleShuffle}
              title="Toggle Shuffle"
              className={`w-9 h-9 rounded-full flex items-center justify-center border transition ${
                shuffle
                  ? 'aura-prism-pill text-[var(--aura-accent)]'
                  : 'bg-white/[0.05] hover:bg-white/[0.11] border-white/10 text-zinc-300'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>

            {/* Alchemy Mix Toggle */}
            <button
              onClick={() => void togglePlaylistMixMode(playlist.id)}
              className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full text-xs font-bold tracking-wide border transition ${
                playlist.mixMode
                  ? 'aura-accent-btn border-transparent'
                  : 'bg-white/[0.05] hover:bg-white/[0.11] text-white border-white/12'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{tx(language, 'Phối Alchemy Mix', 'Alchemy Mix')}</span>
            </button>

            {/* "Craft Signature Mix Set" Dropdown (4 DJ Set Arcs) */}
            <div ref={craftMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setCraftMenuOpen((v) => !v)}
                data-testid="craft-mix-set-btn"
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full aura-prism-pill hover:brightness-110 text-xs font-semibold text-white transition"
              >
                <Wand2 className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
                <span>{tx(language, 'Sắp xếp Khóa Nhạc DJ', 'Craft Signature Mix Set')}</span>
                <ChevronDown className="w-3.5 h-3.5 text-zinc-300" />
              </button>

              {craftMenuOpen && (
                <div className="absolute left-0 top-11 w-80 max-w-[88vw] aura-glass-strong rounded-2xl p-2.5 z-40 space-y-1">
                  <div className="px-2 py-1 text-[10px] font-mono-dsp uppercase tracking-wider text-zinc-400">
                    {tx(language, 'Chọn Kịch Bản Phối Nhạc DJ', 'Choose DJ Set Narrative Arc')}
                  </div>
                  {DJ_SET_ARCS.map((arc) => (
                    <button
                      key={arc.id}
                      type="button"
                      data-testid={`dj-arc-${arc.id}`}
                      onClick={() => {
                        setCraftMenuOpen(false);
                        void craftPlaylistMixSet(playlist.id, arc.id as DjSetArcId);
                      }}
                      className="w-full p-2.5 rounded-xl hover:bg-white/[0.08] border border-transparent hover:border-[var(--aura-accent)]/35 text-left transition group"
                    >
                      <div className="text-xs font-bold text-white group-hover:text-[var(--aura-accent)] flex items-center justify-between">
                        <span>{arc.name}</span>
                        <Sparkles className="w-3 h-3 opacity-60 group-hover:opacity-100" />
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{arc.subtitle}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Save Entire Playlist Offline */}
            <button
              onClick={() => onSavePlaylistOffline(playlist.id)}
              title={tx(
                language,
                'Lưu toàn bộ playlist để nghe không cần mạng',
                'Save entire playlist to Offline Vault'
              )}
              className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border text-xs font-semibold transition ${
                allOffline
                  ? 'aura-prism-pill text-[var(--aura-accent)]'
                  : 'bg-white/[0.05] hover:bg-white/[0.11] border-white/10 text-zinc-200'
              }`}
            >
              <ArrowDownCircle className="w-4 h-4" />
              <span>
                {allOffline
                  ? tx(language, 'Đã lưu Offline', 'Offline Ready')
                  : tx(language, 'Lưu Ngoại tuyến', 'Vault All')}
              </span>
            </button>

            {playlist.sourceUrl && (
              <button
                onClick={() => onResyncPlaylist(playlist.id)}
                title={tx(
                  language,
                  'Đồng bộ lại các bài mới từ Spotify / YouTube Music',
                  'Incremental Re-Sync from upstream Spotify/YTM playlist'
                )}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-xs font-semibold text-zinc-200 transition"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[var(--aura-accent-2)]" />
                <span>{tx(language, 'Đồng bộ lại', 'Re-Sync')}</span>
              </button>
            )}

            {duplicateCount > 0 && (
              <button
                type="button"
                data-testid="playlist-deduplicate-btn"
                onClick={() => void deduplicatePlaylist(playlist.id)}
                title={tx(
                  language,
                  `Tự động lọc bỏ ${duplicateCount} bài trùng stream hoặc tên bài hát`,
                  `Remove ${duplicateCount} duplicate tracks from this playlist`
                )}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-amber-500/12 hover:bg-amber-500/22 border border-amber-400/35 text-xs font-semibold text-amber-200 transition"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>
                  {tx(
                    language,
                    `Dọn ${duplicateCount} bài trùng`,
                    `Clean ${duplicateCount} Duplicates`
                  )}
                </span>
              </button>
            )}

            <button
              type="button"
              data-testid="playlist-clone-btn"
              onClick={() => void duplicatePlaylist(playlist.id)}
              title={tx(
                language,
                'Nhân bản thành một playlist độc lập để thử phối DJ mà không ảnh hưởng bản gốc',
                'Clone into an independent playlist copy with all DJ transitions'
              )}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-xs font-semibold text-zinc-200 transition"
            >
              <Plus className="w-3.5 h-3.5 text-zinc-300" />
              <span>{tx(language, 'Nhân bản', 'Clone Set')}</span>
            </button>

            {playlist.tracks.length > 0 && (
              <>
                <button
                  type="button"
                  data-testid="playlist-copy-setlist-btn"
                  onClick={() => void handleCopySetlist()}
                  title={tx(
                    language,
                    'Sao chép danh sách bài hát kèm mốc thời gian, BPM & Camelot Key cho YouTube/livestream',
                    'Copy formatted DJ Setlist with timestamps, BPM & Camelot keys'
                  )}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-xs font-semibold text-zinc-200 transition"
                >
                  {setlistCopied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-zinc-300" />
                  )}
                  <span>
                    {setlistCopied
                      ? tx(language, 'Đã chép', 'Copied')
                      : tx(language, 'Chép Setlist', 'Copy Setlist')}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="playlist-export-m3u8-btn"
                  onClick={handleExportM3u8}
                  title={tx(
                    language,
                    'Xuất tệp .M3U8 chuẩn UTF-8 cho Rekordbox, VirtualDJ, Serato, VLC hoặc chia sẻ playlist',
                    'Export UTF-8 .M3U8 playlist file for Rekordbox, VirtualDJ, Serato, VLC, or sharing'
                  )}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-xs font-semibold text-zinc-200 transition"
                >
                  <FileDown className="w-3.5 h-3.5 text-zinc-300" />
                  <span>{tx(language, 'Xuất .M3U8', 'Export .M3U8')}</span>
                </button>
              </>
            )}
          </div>

          {/* Header Delete Playlist Control (Right of Toolbar / Next to Re-Sync) */}
          <button
            type="button"
            onClick={() => setDeleteTargetPlaylist(playlist)}
            title={tx(language, `Xóa "${playlist.name}"`, `Delete "${playlist.name}"`)}
            data-testid="header-delete-playlist-btn"
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-rose-500/10 hover:bg-rose-500/22 border border-rose-400/30 text-xs font-semibold text-rose-300 hover:text-rose-200 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{tx(language, 'Xóa', 'Delete')}</span>
          </button>
        </div>
      </div>

      {/* Mix Table (Zero-Overflow Responsive Grid; adapts cleanly when Right Panel drawer is open!) */}
      <div className="px-2.5 sm:px-5 pb-44 md:pb-32 min-w-0">
        {playlist.tracks.length > 0 && (
          <div className="pt-3 pb-1.5 px-1 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid="playlist-track-filter-input"
                value={playlistFilter}
                onChange={(e) => setPlaylistFilter(e.target.value)}
                placeholder={tx(
                  language,
                  'Lọc bài trong playlist (tên, ca sĩ, album, tông 8A…)',
                  'Filter playlist tracks (title, artist, album, Camelot key…)'
                )}
                className="w-full h-8 pl-8.5 pr-7 rounded-xl bg-white/[0.04] hover:bg-white/[0.06] focus:bg-[#17171E] border border-white/[0.08] focus:border-[var(--aura-accent)]/50 text-xs text-white placeholder-zinc-500 outline-none transition"
              />
              {isFiltering && (
                <button
                  type="button"
                  onClick={() => setPlaylistFilter('')}
                  aria-label={tx(language, 'Xóa bộ lọc playlist', 'Clear playlist filter')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-zinc-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {isFiltering && (
              <span className="text-[11px] font-mono-dsp text-zinc-400 px-1">
                {tx(
                  language,
                  `${visibleRows.length} / ${playlist.tracks.length} bài khớp`,
                  `${visibleRows.length} / ${playlist.tracks.length} matching`
                )}
              </span>
            )}
            <div className="flex items-center gap-1.5">
              <div ref={sortMenuRef} className="relative">
                <button
                  type="button"
                  data-testid="playlist-sort-btn"
                  onClick={() => setSortMenuOpen((v) => !v)}
                  title={tx(language, 'Sắp xếp lại thứ tự bài hát', 'Sort playlist tracks')}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-semibold text-zinc-200 transition"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-[var(--aura-accent-2)]" />
                  <span>{tx(language, 'Sắp xếp', 'Sort')}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
                </button>
                {sortMenuOpen && (
                  <div className="absolute right-0 top-9 w-56 aura-glass-strong rounded-2xl p-2 z-40 space-y-0.5">
                    <div className="px-2 py-1 text-[10px] font-mono-dsp uppercase tracking-wider text-zinc-400">
                      {tx(language, 'Sắp xếp thứ tự bài hát', 'Reorder tracks')}
                    </div>
                    {PLAYLIST_SORT_OPTIONS.map((opt) => (
                      <button
                        key={opt.mode}
                        type="button"
                        data-testid={`playlist-sort-${opt.mode}`}
                        onClick={() => {
                          setSortMenuOpen(false);
                          sortPlaylistTracks(playlist.id, opt.mode);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] text-left text-xs text-zinc-200 hover:text-white transition"
                      >
                        {tx(language, opt.vi, opt.en)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                data-testid="playlist-select-mode-btn"
                onClick={toggleSelectMode}
                title={tx(language, 'Chọn nhiều bài để xóa / thêm hàng chờ / lưu ngoại tuyến', 'Select multiple tracks to remove, queue, or save offline')}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border text-xs font-semibold transition ${
                  selectMode
                    ? 'aura-accent-btn border-transparent'
                    : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-zinc-200'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>
                  {selectMode ? tx(language, 'Xong', 'Done') : tx(language, 'Chọn nhiều', 'Select')}
                </span>
              </button>
            </div>
          </div>
        )}

        {playlist.tracks.length > 0 && selectMode && (
          <div
            data-testid="playlist-bulk-bar"
            className="mt-1.5 mb-1 px-3 py-2 rounded-2xl bg-white/[0.05] border border-[var(--aura-accent)]/30 flex flex-wrap items-center gap-2 text-xs"
          >
            <span className="font-semibold text-white px-1">
              {tx(
                language,
                `Đã chọn ${selectedIndices.length} bài`,
                `${selectedIndices.length} selected`
              )}
            </span>
            <button
              type="button"
              data-testid="playlist-bulk-select-all-btn"
              onClick={() => setSelectedRows(new Set(visibleRows.map((r) => r.idx)))}
              className="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-zinc-200 transition"
            >
              {tx(language, 'Chọn tất cả', 'Select all')}
            </button>
            {selectedIndices.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedRows(new Set())}
                className="px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-zinc-200 transition"
              >
                {tx(language, 'Bỏ chọn', 'Clear')}
              </button>
            )}
            <div className="flex-1" />
            {selectedIndices.length === 1 && (
              <>
                <button
                  type="button"
                  data-testid="playlist-move-up-btn"
                  onClick={() => handleMoveSelected(-1)}
                  disabled={selectedIndices[0] === 0}
                  title={tx(language, 'Đưa bài lên trên', 'Move up')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-35 disabled:cursor-not-allowed text-zinc-200 transition"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  {tx(language, 'Lên', 'Up')}
                </button>
                <button
                  type="button"
                  data-testid="playlist-move-down-btn"
                  onClick={() => handleMoveSelected(1)}
                  disabled={selectedIndices[0] === playlist.tracks.length - 1}
                  title={tx(language, 'Đưa bài xuống dưới', 'Move down')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-35 disabled:cursor-not-allowed text-zinc-200 transition"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  {tx(language, 'Xuống', 'Down')}
                </button>
              </>
            )}
            <button
              type="button"
              data-testid="playlist-bulk-queue-btn"
              disabled={selectedIndices.length === 0}
              onClick={handleBulkQueue}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-35 disabled:cursor-not-allowed text-zinc-200 transition"
            >
              <ListPlus className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
              {tx(language, 'Thêm vào hàng chờ', 'Queue')}
            </button>
            <button
              type="button"
              data-testid="playlist-bulk-offline-btn"
              disabled={selectedIndices.length === 0}
              onClick={handleBulkOffline}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.07] hover:bg-white/[0.14] disabled:opacity-35 disabled:cursor-not-allowed text-zinc-200 transition"
            >
              <Download className="w-3.5 h-3.5 text-[var(--aura-accent-2)]" />
              {tx(language, 'Lưu ngoại tuyến', 'Save offline')}
            </button>
            <button
              type="button"
              data-testid="playlist-bulk-remove-btn"
              disabled={selectedIndices.length === 0}
              onClick={handleBulkRemove}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/12 hover:bg-rose-500/22 disabled:opacity-35 disabled:cursor-not-allowed border border-rose-400/30 text-rose-200 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {tx(language, 'Xóa khỏi bộ mix', 'Remove')}
            </button>
          </div>
        )}

        <div
          className={`grid ${
            rightPanel !== 'none'
              ? 'grid-cols-[28px_minmax(0,1fr)_44px_48px_52px] sm:grid-cols-[32px_minmax(0,1fr)_50px_54px_138px]'
              : 'grid-cols-[28px_minmax(0,1fr)_44px_48px_52px] sm:grid-cols-[32px_minmax(0,1fr)_50px_54px_138px] xl:grid-cols-[34px_minmax(0,2.3fr)_52px_56px_minmax(0,0.9fr)_142px] 2xl:grid-cols-[36px_minmax(0,2.4fr)_56px_60px_minmax(0,1fr)_80px_144px]'
          } gap-2 sm:gap-2.5 px-2.5 py-2.5 text-[10px] font-mono-dsp font-semibold uppercase tracking-wider text-zinc-400 border-b border-white/[0.08]`}
        >
          <div className="text-center">#</div>
          <div className="min-w-0">{tx(language, 'Bài hát', 'Track')}</div>
          <div className="text-right">BPM</div>
          <div className="text-center">{tx(language, 'Khóa', 'Key')}</div>
          {rightPanel === 'none' && <div className="hidden xl:block min-w-0">Album</div>}
          {rightPanel === 'none' && (
            <div className="hidden 2xl:block">{tx(language, 'Đã thêm', 'Added')}</div>
          )}
          <div className="flex items-center justify-end">
            <Clock3 className="w-3.5 h-3.5" />
          </div>
        </div>

        {playlist.tracks.length === 0 ? (
          <div className="py-16 text-center text-zinc-400 text-sm">
            <p className="font-display font-semibold text-zinc-200">
              {tx(language, 'Bộ Mix này đang trống', 'This mix set is empty')}
            </p>
            <p className="text-xs mt-1">
              {tx(
                language,
                'Tìm kiếm bài hát phía trên, dán link Spotify / YouTube hoặc kéo thả tệp âm thanh vào đây.',
                'Search above, paste a Spotify / YouTube link, or drag & drop local audio files here.'
              )}
            </p>
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="py-14 text-center space-y-2.5 text-xs text-zinc-400">
            <p>
              {tx(
                language,
                `Không có bài hát nào trong playlist khớp với “${playlistFilter.trim()}”.`,
                `No tracks in this playlist match “${playlistFilter.trim()}”.`
              )}
            </p>
            <button
              type="button"
              onClick={() => setPlaylistFilter('')}
              className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-white font-semibold transition"
            >
              {tx(language, 'Xóa bộ lọc', 'Clear filter')}
            </button>
          </div>
        ) : (
          <div key={playlist.id} className="mt-1.5">
            {visibleRows.map(({ track, idx, uniqueRowKey }) => {
              const isActive = currentTrack?.id === track.id;
              const isMixingIn = isTransitioning && incomingTrack?.id === track.id;
              const liveHarm =
                isPlaying && currentTrack && !isActive && clickMixStyle !== 'off'
                  ? getHarmonicCompatibility(currentTrack.camelotKey, track.camelotKey)
                  : null;
              const isOffline = offlineTrackIds.has(track.id) || track.source === 'local';
              const nextTrack = !isFiltering ? playlist.tracks[idx + 1] : undefined;
              const pairId = nextTrack ? `${track.id}->${nextTrack.id}` : null;
              const harmonic = nextTrack
                ? getHarmonicCompatibility(track.camelotKey, nextTrack.camelotKey)
                : null;
              const transitionCfg =
                nextTrack && pairId && harmonic
                  ? resolveRowTransition(
                      playlist.id,
                      track,
                      nextTrack,
                      playlist.transitions[pairId],
                      harmonic.label
                    )
                  : null;
              const recipeInfo = transitionCfg ? getRecipeBadgeInfo(transitionCfg) : null;

              const isEditingThisPair =
                rightPanel === 'transition' &&
                editingPair?.playlistId === playlist.id &&
                editingPair?.fromTrack.id === track.id &&
                editingPair?.toTrack.id === nextTrack?.id;

              const addedDate = track.addedAt
                ? new Date(track.addedAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })
                : 'Today';
              const isSelected = selectMode && selectedRows.has(idx);
              const isDragOver =
                dragOverRowIndex === idx && dragRowIndex !== null && dragRowIndex !== idx;

              return (
                <div key={uniqueRowKey} className="min-w-0 aura-track-virtual">
                  {/* Track Row with Zero-Lag Cursor-Following Specular Glass Spotlight */}
                  <div
                    onMouseEnter={() => scheduleHoverPrefetch(track)}
                    onMouseMove={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      e.currentTarget.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
                      e.currentTarget.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
                    }}
                    onMouseLeave={clearHoverPrefetch}
                    onClick={() => {
                      if (selectMode) {
                        toggleRowSelection(idx);
                        return;
                      }
                      if (!isActive) {
                        playTrack(track, playlist.tracks.slice(idx + 1), playlist.id);
                      }
                    }}
                    onDragOver={(e) => {
                      if (dragRowIndex === null) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverRowIndex !== idx) setDragOverRowIndex(idx);
                    }}
                    onDrop={(e) => {
                      if (dragRowIndex === null) return;
                      e.preventDefault();
                      handleRowDrop(idx);
                    }}
                    className={`aura-row-spotlight relative group grid ${
                      rightPanel !== 'none'
                        ? 'grid-cols-[28px_minmax(0,1fr)_44px_48px_52px] sm:grid-cols-[32px_minmax(0,1fr)_50px_54px_138px]'
                        : 'grid-cols-[28px_minmax(0,1fr)_44px_48px_52px] sm:grid-cols-[32px_minmax(0,1fr)_50px_54px_138px] xl:grid-cols-[34px_minmax(0,2.3fr)_52px_56px_minmax(0,0.9fr)_142px] 2xl:grid-cols-[36px_minmax(0,2.4fr)_56px_60px_minmax(0,1fr)_80px_144px]'
                    } gap-2 sm:gap-2.5 items-center px-2.5 sm:px-3 py-2.5 rounded-xl transition cursor-pointer min-w-0 ${
                      isSelected
                        ? 'bg-[var(--aura-accent)]/12 border border-[var(--aura-accent)]/55'
                        : isMixingIn
                          ? 'bg-sky-500/12 border border-sky-400/45 shadow-md'
                          : isActive
                            ? 'bg-white/[0.085] border border-[var(--aura-accent)]/35'
                            : 'border border-transparent hover:border-white/[0.07]'
                    } ${dragRowIndex === idx ? 'opacity-45' : ''} ${
                      isDragOver ? 'ring-2 ring-[var(--aura-accent)]/60' : ''
                    }`}
                  >
                    {/* Signature Animation #3a: Active Row Micro-FFT Bioluminescent Left-Edge Ribbon */}
                    {isActive && (
                      <ActiveRowFftRibbon isPlaying={isPlaying} reduceMotion={reduceMotion} />
                    )}

                    {/* # / Play Icon / Bulk-select Checkbox */}
                    <div className="flex items-center justify-center text-xs font-mono-dsp text-zinc-400">
                      {selectMode ? (
                        <button
                          type="button"
                          data-testid={`playlist-row-checkbox-${idx}`}
                          aria-pressed={isSelected}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleRowSelection(idx);
                          }}
                          className={`w-5 h-5 rounded-md border flex items-center justify-center transition ${
                            isSelected
                              ? 'bg-[var(--aura-accent)] border-[var(--aura-accent)] text-black'
                              : 'border-white/25 bg-white/[0.04] hover:border-white/50'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" />}
                        </button>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isActive) togglePlayPause();
                            else playTrack(track, playlist.tracks.slice(idx + 1), playlist.id);
                          }}
                          className="w-6 h-6 flex items-center justify-center"
                        >
                          {isActive && isBuffering ? (
                            <Loader2 className="w-3.5 h-3.5 text-[var(--aura-accent)] animate-spin" />
                          ) : isActive && isPlaying ? (
                            <span className="inline-flex items-end gap-[2px] h-3">
                              <span className="w-[2.5px] h-3 bg-[var(--aura-accent)] animate-pulse" />
                              <span className="w-[2.5px] h-2 bg-[var(--aura-accent-2)] animate-bounce" />
                              <span className="w-[2.5px] h-3 bg-[var(--aura-accent)] animate-pulse" />
                            </span>
                          ) : (
                            <>
                              <span
                                className={`group-hover:hidden ${
                                  isActive ? 'text-[var(--aura-accent)] font-bold' : ''
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <Play className="w-3.5 h-3.5 text-white fill-white hidden group-hover:block" />
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Title + Crisp 1:1 Square Song Avatar + Artist + Source Badge */}
                    <div className="flex items-center gap-3 min-w-0 overflow-hidden">
                      {!isFiltering && (
                        <span
                          draggable
                          data-testid={`playlist-row-drag-${idx}`}
                          onClick={(e) => e.stopPropagation()}
                          onDragStart={(e) => {
                            e.stopPropagation();
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', String(idx));
                            setDragRowIndex(idx);
                          }}
                          onDragEnd={() => {
                            setDragRowIndex(null);
                            setDragOverRowIndex(null);
                          }}
                          title={tx(language, 'Kéo để đổi thứ tự bài', 'Drag to reorder')}
                          className="hidden sm:inline-flex items-center justify-center w-4 h-8 -ml-1 shrink-0 text-zinc-500 hover:text-[var(--aura-accent)] cursor-grab active:cursor-grabbing"
                        >
                          <GripVertical className="w-4 h-4" />
                        </span>
                      )}
                      <div
                        className={`relative w-11 h-11 aspect-square rounded-xl overflow-hidden bg-zinc-950 shrink-0 border border-white/15 shadow-md ${
                          isActive && isBuffering ? 'ring-2 ring-[var(--aura-accent)]' : ''
                        }`}
                      >
                        <img
                          src={track.coverUrl}
                          alt={track.title}
                          loading="lazy"
                          className="w-full h-full aspect-square object-cover block"
                        />
                      </div>
                      <div className="min-w-0 flex-1 overflow-hidden">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`text-sm font-semibold truncate ${
                              isMixingIn
                                ? 'text-sky-300'
                                : isActive
                                  ? 'text-[var(--aura-accent)]'
                                  : 'text-white'
                            }`}
                          >
                            {track.title}
                          </div>
                          {isMixingIn ? (
                            <span className="px-1.5 py-0.5 rounded-md bg-sky-400/20 border border-sky-300/35 text-[9.5px] font-mono-dsp font-bold text-sky-200 animate-pulse shrink-0">
                              MIXING IN
                            </span>
                          ) : liveHarm ? (
                            <span
                              className={`hidden sm:inline-flex opacity-0 group-hover:opacity-100 transition px-1.5 py-0.5 rounded-md text-[9.5px] font-mono-dsp font-semibold shrink-0 ${
                                liveHarm.score >= 90
                                  ? 'bg-emerald-500/18 text-emerald-300'
                                  : liveHarm.label === 'Clash Risk'
                                    ? 'bg-amber-500/18 text-amber-300'
                                    : 'bg-sky-500/18 text-sky-300'
                              }`}
                            >
                              ⚡ Mix • {liveHarm.score >= 90 ? `${liveHarm.score}% Lock` : liveHarm.label}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate mt-0.5 min-w-0">
                          {isOffline && (
                            <span title="Saved in Offline Vault" className="inline-flex shrink-0">
                              <ArrowDownCircle className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
                            </span>
                          )}
                          <SourceBadge source={track.source} />
                          <span className="truncate">{track.artist}</span>
                        </div>
                      </div>
                    </div>

                    {/* BPM (JetBrains Mono) */}
                    <div
                      title={
                        track.analyzed
                          ? `Verified PCM Audio BPM${track.cueOut ? ` • smartCueOut ${formatDuration(track.cueOut)}` : ''}`
                          : 'Estimated BPM (analyzes full audio on play)'
                      }
                      className={`text-right text-xs font-mono-dsp font-semibold ${
                        track.analyzed ? 'text-[var(--aura-accent)]' : 'text-zinc-300'
                      }`}
                    >
                      {Math.round(track.bpm || 120)}
                    </div>

                    {/* Camelot Key Pill (lightweight CSS pulse on Mix Set Craft, 0 Framer projection overhead) */}
                    <div
                      key={mixCascadeTick > 0 ? `${track.id}-k-${mixCascadeTick}` : undefined}
                      className="flex justify-center"
                    >
                      <CamelotPill camelotKey={track.camelotKey} compact />
                    </div>

                    {/* Album */}
                    {rightPanel === 'none' && (
                      <div className="hidden xl:block text-xs text-zinc-400 truncate min-w-0">
                        {track.album}
                      </div>
                    )}

                    {/* Date Added */}
                    {rightPanel === 'none' && (
                      <div className="hidden 2xl:block text-xs font-mono-dsp text-zinc-400 truncate">
                        {addedDate}
                      </div>
                    )}

                    {/* Duration and quick actions */}
                    <div className="flex items-center justify-end gap-0.5 min-w-0 overflow-hidden">
                      <SaveTrackButton track={track} className="max-sm:hidden" />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void toggleFavorite(track);
                        }}
                        title={tx(language, 'Thêm / Bỏ Yêu thích', 'Add / Remove Favorite')}
                        className={`p-1 rounded hover:bg-rose-500/15 transition shrink-0 ${
                          favoriteKeySet.has(track.id) ||
                          (track.streamId && favoriteKeySet.has(track.streamId))
                            ? 'text-rose-400'
                            : 'hidden sm:group-hover:inline-flex text-zinc-400 hover:text-rose-300'
                        }`}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${
                            favoriteKeySet.has(track.id) ||
                            (track.streamId && favoriteKeySet.has(track.streamId))
                              ? 'fill-rose-500 text-rose-500'
                              : ''
                          }`}
                        />
                      </button>
                      <div className="hidden sm:group-hover:flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playTrackNext(track);
                          }}
                          title={tx(language, 'Phát tiếp theo', 'Play Next')}
                          className="p-1 rounded hover:bg-white/10 text-zinc-300 hover:text-white"
                        >
                          <FastForward className="w-3.5 h-3.5" />
                        </button>
                        {track.source !== 'local' && (
                          <>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onSaveTrackOffline(track);
                              }}
                              title={tx(language, 'Lưu Kho Ngoại tuyến', 'Save to Offline Vault')}
                              className="p-1 rounded hover:bg-white/10 text-zinc-300 hover:text-[var(--aura-accent)]"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setSwapTargetTrack(track);
                              }}
                              title={tx(language, 'Đổi nguồn âm thanh thay thế', 'Swap Alternate Audio Stream')}
                              className="p-1 rounded hover:bg-white/10 text-zinc-300 hover:text-amber-300"
                            >
                              <ArrowUpDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                useAuraStore.getState().downloadTrackToComputer(track);
                              }}
                              title={tx(language, 'Tải tệp nhạc (.m4a)', 'Download Audio (.m4a)')}
                              className="p-1 rounded hover:bg-white/10 text-zinc-300 hover:text-cyan-300"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void removeTrackFromPlaylist(playlist.id, track.id);
                          }}
                          title={tx(language, 'Xóa khỏi danh sách phát', 'Remove track from playlist')}
                          className="p-1 rounded hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="text-xs font-mono-dsp text-zinc-400 sm:group-hover:hidden">
                        {formatDuration(track.duration)}
                      </span>
                    </div>
                  </div>

                  {/* Inline AuraMix Alchemy Transition Connector Pill between Track i and Track i+1 */}
                  {playlist.mixMode && nextTrack && transitionCfg && harmonic && recipeInfo && (
                    <div className="relative flex items-center gap-1.5 pl-11 pr-3 py-0.5 my-0.5 min-w-0 overflow-hidden">
                      <div
                        className="w-px h-5 mr-2 shrink-0"
                        style={{
                          background:
                            'linear-gradient(to bottom, rgba(255,255,255,0.12), var(--aura-accent), rgba(255,255,255,0.12))',
                        }}
                      />
                      <button
                        onClick={() => openTransitionEditor(playlist.id, track, nextTrack)}
                        data-harmonic={harmonic.label}
                        data-recipe={transitionCfg.recipe || recipeInfo.badge}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition min-w-0 truncate ${
                          isEditingThisPair
                            ? 'aura-accent-btn border-transparent'
                            : 'bg-white/[0.035] hover:bg-white/[0.08] text-zinc-200 border-white/[0.09] hover:border-[var(--aura-accent)]/50'
                        }`}
                      >
                        <SlidersHorizontal className="w-3 h-3 shrink-0" />
                        <span>{recipeInfo.title}</span>
                        <span
                          className={`font-mono-dsp ${
                            isEditingThisPair ? 'opacity-80' : 'text-zinc-400'
                          }`}
                        >
                          • {transitionCfg.overlapSeconds}s
                        </span>
                        <span
                          className={`hidden sm:inline font-mono-dsp text-[10px] ${
                            isEditingThisPair ? 'opacity-85' : 'text-[var(--aura-accent-2)]'
                          }`}
                        >
                          • {recipeInfo.detail}
                        </span>
                        <span
                          className={`px-1.5 py-[1px] rounded-full text-[10px] shrink-0 ${
                            isEditingThisPair
                              ? 'bg-black/20 text-current'
                              : harmonic.score >= 90
                                ? 'bg-emerald-400/15 text-emerald-300 border border-emerald-400/25'
                                : harmonic.score >= 75
                                  ? 'bg-amber-500/15 text-amber-300 border border-amber-400/25'
                                  : 'bg-violet-400/15 text-violet-200 border border-violet-400/25'
                          }`}
                        >
                          {harmonic.label}
                        </span>
                      </button>

                      {isActive && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            jumpToTransitionPreview();
                          }}
                          title="Jump to 5s before smartCueOut transition"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full aura-prism-pill text-[10px] font-bold text-[var(--aura-accent)] shrink-0 hover:brightness-110 transition"
                        >
                          <FastForward className="w-2.5 h-2.5" /> {tx(language, 'Thử Mix', 'Test Mix')}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
});
