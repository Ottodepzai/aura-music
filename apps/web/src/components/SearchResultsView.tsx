import {
  DJ_SET_ARCS,
  getHarmonicCompatibility,
  type ClickMixStyle,
  type CommunityPlaylistSummary,
  type DjSetArcId,
  type Playlist,
  type Track,
  type TrendingCategory,
  type TrendingFeedResponse,
} from '@auramix/shared';
import {
  ArrowDownToLine,
  ArrowUpDown,
  AudioWaveform,
  Disc3,
  Download,
  Flame,
  Globe2,
  Heart,
  Import,
  ListPlus,
  Loader2,
  Maximize2,
  Play,
  Plus,
  RefreshCw,
  Volume2,
  Wand2,
  Zap,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore } from '../store/useAuraStore';
import { MOOD_CHIP_LABELS, tx, type AppLanguage } from '../utils/i18n';
import { prefetchTrackStreams } from '../utils/prefetch';
import { CamelotPill, formatDuration, SourceBadge } from './CamelotPill';
import { SearchRecommendations } from './SearchRecommendations';

const MOOD_CHIPS = [
  'Relax',
  'Sleep',
  'Energize',
  'Sad',
  'Romance',
  'Feel Good',
  'Workout',
  'Party',
  'Commute',
  'Focus',
] as const;

type MoodChip = (typeof MOOD_CHIPS)[number];

function matchesMood(track: Track, mood: MoodChip | null): boolean {
  if (!mood) return true;
  const text = `${track.title} ${track.artist} ${track.album}`.toLowerCase();
  const bpm = track.bpm || 115;
  const energy = track.energy ?? 0.55;

  switch (mood) {
    case 'Relax':
      return bpm <= 108 || energy < 0.52 || /lofi|chill|relax|acoustic|mưa|êm/.test(text);
    case 'Sleep':
      return bpm <= 98 || energy < 0.42 || /sleep|rain|night|dream|piano|lofi/.test(text);
    case 'Energize':
      return bpm >= 116 || energy >= 0.58;
    case 'Sad':
      return bpm <= 104 || /buồn|khóc|nhớ|chia tay|cô đơn|sad|hurt|mất/.test(text);
    case 'Romance':
      return /yêu|tình|em|anh|hôn|romance|love|sweet|thương/.test(text) || (bpm >= 82 && bpm <= 116);
    case 'Feel Good':
      return (bpm >= 102 && bpm <= 128) || track.camelotKey.endsWith('B');
    case 'Workout':
      return bpm >= 122 || energy >= 0.62;
    case 'Party':
      return bpm >= 120 || /remix|club|mix|mashup|house|dance|party/.test(text);
    case 'Commute':
      return bpm >= 98 && bpm <= 126;
    case 'Focus':
      return bpm <= 118 || /focus|lofi|study|kyoto|ambient|instrumental/.test(text);
  }
}

function getTimeGreeting(lang: AppLanguage): string {
  const h = new Date().getHours();
  if (h < 5) return tx(lang, 'Đêm khuya vẫn đang lên nhạc chứ?', 'Still up, late-night mixer?');
  if (h < 12) return tx(lang, 'Chào buổi sáng', 'Good morning');
  if (h < 18) return tx(lang, 'Buổi chiều thư giãn', 'Afternoon session');
  if (h < 22) return tx(lang, 'Phòng thu buổi tối', 'Evening studio session');
  return tx(lang, 'Cảm hứng đêm muộn', 'Late night vibe');
}

export const SearchResultsView: React.FC<{
  mode: 'search' | 'home';
  onSaveTrackOffline: (track: Track) => void;
}> = React.memo(({ mode, onSaveTrackOffline }) => {
  const {
    playlists,
    activePlaylistId,
    currentTrack,
    currentTrackId,
    incomingTrackId,
    isPlaying,
    isTransitioning,
    clickMixStyle,
    setClickMixStyle,
    clickMixHotDrop,
    setClickMixHotDrop,
    selectPlaylist,
    searchQuery,
    searchSource,
    setSearchSource,
    searchResults,
    isSearching,
    playTrack,
    enqueueTrack,
    addTrackToPlaylist,
    craftPlaylistMixSet,
    fetchPlaylists,
    showToast,
    setSyncModalOpen,
    setLyricsOpen,
    setSwapTargetTrack,
    setTiktokModalOpen,
    favoriteKeySet,
    toggleFavorite,
    downloadTrackToComputer,
    language,
  } = useAuraStore(
    useShallow((s) => ({
      playlists: s.playlists,
      activePlaylistId: s.activePlaylistId,
      currentTrack: s.currentTrack,
      currentTrackId: s.currentTrack?.id ?? null,
      incomingTrackId: s.incomingTrack?.id ?? null,
      isPlaying: s.isPlaying,
      isTransitioning: s.isTransitioning,
      clickMixStyle: s.clickMixStyle,
      setClickMixStyle: s.setClickMixStyle,
      clickMixHotDrop: s.clickMixHotDrop,
      setClickMixHotDrop: s.setClickMixHotDrop,
      selectPlaylist: s.selectPlaylist,
      searchQuery: s.searchQuery,
      searchSource: s.searchSource,
      setSearchSource: s.setSearchSource,
      searchResults: s.searchResults,
      isSearching: s.isSearching,
      playTrack: s.playTrack,
      enqueueTrack: s.enqueueTrack,
      addTrackToPlaylist: s.addTrackToPlaylist,
      craftPlaylistMixSet: s.craftPlaylistMixSet,
      fetchPlaylists: s.fetchPlaylists,
      showToast: s.showToast,
      setSyncModalOpen: s.setSyncModalOpen,
      setLyricsOpen: s.setLyricsOpen,
      setSwapTargetTrack: s.setSwapTargetTrack,
      setTiktokModalOpen: s.setTiktokModalOpen,
      favoriteKeySet: s.favoriteKeySet,
      toggleFavorite: s.toggleFavorite,
      downloadTrackToComputer: s.downloadTrackToComputer,
      language: s.language,
    }))
  );

  const [selectedMood, setSelectedMood] = useState<MoodChip | null>(null);
  const [radioSeed, setRadioSeed] = useState(0);
  const [openAddMenuTrackId, setOpenAddMenuTrackId] = useState<string | null>(null);
  const [trendingCategory, setTrendingCategory] = useState<TrendingCategory>('vn');
  const [trendingTracks, setTrendingTracks] = useState<Track[]>([]);
  const [communityPlaylists, setCommunityPlaylists] = useState<CommunityPlaylistSummary[]>([]);
  const [trendingLoading, setTrendingLoading] = useState(false);
  const [importingCommId, setImportingCommId] = useState<string | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fetch live online trending tracks & community playlists when on Home
  useEffect(() => {
    if (mode !== 'home') return;
    let cancelled = false;
    setTrendingLoading(true);
    void fetch(`/api/trending?category=${trendingCategory}`)
      .then((r) => (r.ok ? (r.json() as Promise<TrendingFeedResponse>) : null))
      .then((feed) => {
        if (cancelled || !feed) return;
        setTrendingTracks(feed.tracks ?? []);
        setCommunityPlaylists(feed.communityPlaylists ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setTrendingLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, trendingCategory]);

  const handleOpenCommunityPlaylist = async (
    comm: CommunityPlaylistSummary,
    autoPlay = false
  ) => {
    setImportingCommId(comm.id);
    showToast(
      tx(
        language,
        `Đang tải playlist cộng đồng "${comm.title}"...`,
        `Loading community playlist "${comm.title}"...`
      )
    );
    try {
      const resp = await fetch('/api/trending/import-playlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playlistId: comm.playlistId,
          title: comm.title,
          author: comm.author,
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { playlist?: Playlist };
        await fetchPlaylists();
        if (json.playlist) {
          if (autoPlay && json.playlist.tracks[0]) {
            playTrack(
              json.playlist.tracks[0],
              json.playlist.tracks.slice(1),
              json.playlist.id
            );
          } else {
            selectPlaylist(json.playlist.id);
          }
        }
      }
    } catch {
      showToast(
        tx(
          language,
          'Không thể tải playlist cộng đồng trực tuyến',
          'Failed to load online community playlist'
        )
      );
    } finally {
      setImportingCommId(null);
    }
  };

  // Deduplicated pool of all library tracks (preferring user/synced playlists first)
  const allLibraryTracks = useMemo(() => {
    const orderedPlaylists = [...playlists].sort((a, b) => {
      const aUser = a.sourceType !== 'starter' ? 0 : 1;
      const bUser = b.sourceType !== 'starter' ? 0 : 1;
      return aUser - bUser || b.tracks.length - a.tracks.length;
    });
    const seen = new Set<string>();
    const list: Array<{ track: Track; playlistId: string }> = [];
    for (const pl of orderedPlaylists) {
      for (const tr of pl.tracks) {
        const key = tr.streamId || tr.id;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ track: tr, playlistId: pl.id });
      }
    }
    return list;
  }, [playlists]);

  const radioMixTracks = useMemo(() => {
    const filtered = allLibraryTracks.filter((item) => matchesMood(item.track, selectedMood));
    const pool = filtered.length >= 4 ? filtered : allLibraryTracks;
    if (pool.length <= 16 && radioSeed === 0) return pool.slice(0, 16);

    const rotated = [...pool];
    if (radioSeed > 0 && rotated.length > 1) {
      const step = (radioSeed * 7) % rotated.length;
      const head = rotated.splice(0, step);
      rotated.push(...head);
    }
    return rotated.slice(0, 16);
  }, [allLibraryTracks, selectedMood, radioSeed]);

  if (mode === 'home') {
    const greeting = getTimeGreeting(language);
    const primaryPl =
      playlists.find((p) => p.id === activePlaylistId) ??
      playlists.find((p) => p.sourceType !== 'starter' && p.tracks.length > 0) ??
      playlists[0];

    return (
      <main
        data-testid="home-noir-dashboard"
        className="w-full min-w-0 h-full bg-[#0E0E12]/94 border border-white/[0.06] rounded-2xl overflow-y-auto overflow-x-hidden px-4 sm:px-7 pt-4 sm:pt-5 pb-44 md:pb-32 select-none"
      >
        {/* Top Greeting & Quick Studio Triggers */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {primaryPl?.coverUrl && (
              <img
                src={primaryPl.coverUrl}
                alt=""
                className="w-9 h-9 rounded-full object-cover border border-white/15 shadow"
              />
            )}
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-white">
                {greeting}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              className="px-3 sm:px-3.5 py-1.5 rounded-full bg-[#1C1C22] hover:bg-[#272730] border border-white/[0.08] text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 transition"
            >
              <Import className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
              <span>{tx(language, 'Đồng bộ Spotify / YT', 'Sync Spotify / YT')}</span>
            </button>
            {primaryPl && (
              <button
                type="button"
                onClick={() => selectPlaylist(primaryPl.id)}
                className="px-3 sm:px-3.5 py-1.5 rounded-full bg-[#26262E] hover:bg-[#32323C] border border-white/[0.1] text-xs font-bold text-white inline-flex items-center gap-1.5 transition"
              >
                <AudioWaveform className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
                <span>{tx(language, 'Bàn Phối DJ', 'Mix Studio')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setLyricsOpen(true)}
              className="px-3 sm:px-3.5 py-1.5 rounded-full bg-white text-black hover:bg-zinc-200 text-xs font-bold inline-flex items-center gap-1.5 transition shadow"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>{tx(language, 'Sân khấu Full', 'Full Stage')}</span>
            </button>
          </div>
        </div>

        {/* 10 Mood Filter Chips (Image 2 signature bar) */}
        <div className="mt-4 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {MOOD_CHIPS.map((chip) => {
            const active = selectedMood === chip;
            const label = MOOD_CHIP_LABELS[chip]?.[language] ?? chip;
            return (
              <button
                key={chip}
                type="button"
                onClick={() => setSelectedMood((prev) => (prev === chip ? null : chip))}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                  active
                    ? 'bg-white text-black shadow-sm'
                    : 'bg-[#202026] hover:bg-[#2B2B33] text-zinc-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Section 1: LET'S START WITH A RADIO -> Song mixes (4-column compact grid with Instant On-Click DJ Mix!) */}
        <section className="mt-6 sm:mt-7">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
            <div>
              <div className="text-[10.5px] font-mono-dsp uppercase tracking-widest text-zinc-500">
                {tx(language, 'ĐÀI RADIO PHỐI NHẠC TỨC THÌ', "LET'S START WITH A RADIO")}{' '}
                {selectedMood
                  ? `• ${(MOOD_CHIP_LABELS[selectedMood]?.[language] ?? selectedMood).toUpperCase()}`
                  : ''}
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white mt-0.5">
                {tx(language, 'Bản phối dành cho bạn', 'Song mixes')}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Quick Live On-Click DJ Mix Flavor Bar */}
              <div className="hidden md:inline-flex items-center gap-1 p-1 rounded-xl bg-[#18181F] border border-white/[0.07]">
                <span className="px-2 text-[10px] font-mono-dsp text-zinc-400 inline-flex items-center gap-1">
                  <Zap className="w-3 h-3 text-[var(--aura-accent)]" />{' '}
                  {tx(language, 'Phối nhanh:', 'Click-Mix:')}
                </span>
                {(
                  [
                    { id: 'auto', label: tx(language, 'Tự động', 'Auto') },
                    { id: 'silk', label: 'Silk' },
                    { id: 'club', label: 'Club' },
                    { id: 'dub', label: 'Dub' },
                    { id: 'vinyl', label: 'Vinyl' },
                    { id: 'off', label: tx(language, 'Tắt', 'Off') },
                  ] as Array<{ id: ClickMixStyle; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setClickMixStyle(m.id)}
                    className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold transition ${
                      clickMixStyle === m.id
                        ? 'bg-white text-black shadow-sm'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setClickMixHotDrop(!clickMixHotDrop)}
                  title="Hot Drop: Mix thẳng vào đoạn cao trào (+18%) của bài vừa chọn"
                  className={`ml-0.5 px-2 py-0.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 transition ${
                    clickMixHotDrop
                      ? 'bg-amber-400 text-black'
                      : 'text-zinc-400 hover:text-amber-300'
                  }`}
                >
                  <Flame className="w-3 h-3" />
                  <span>Hot Drop</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setRadioSeed((s) => s + 1)}
                title={tx(language, 'Đổi gợi ý Radio mới', 'Refresh Radio Selection')}
                className="w-8 h-8 rounded-full bg-[#1E1E24] hover:bg-[#2A2A33] border border-white/[0.07] flex items-center justify-center text-zinc-300 hover:text-white transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (radioMixTracks.length > 0) {
                    const first = radioMixTracks[0]!;
                    playTrack(
                      first.track,
                      radioMixTracks.slice(1).map((x) => x.track),
                      first.playlistId
                    );
                  }
                }}
                className="px-3 py-1.5 rounded-full hover:bg-white/[0.07] text-xs font-semibold text-zinc-300 hover:text-white transition"
              >
                {tx(language, 'Phát tất cả', 'Play all')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-2">
            {radioMixTracks.map((item, idx) => {
              const { track, playlistId } = item;
              const isCurrent = currentTrackId === track.id;
              const isMixingIn = isTransitioning && incomingTrackId === track.id;
              const harmWithCurrent =
                isPlaying && currentTrack && !isCurrent && clickMixStyle !== 'off'
                  ? getHarmonicCompatibility(currentTrack.camelotKey, track.camelotKey)
                  : null;

              return (
                <button
                  key={`${track.id}-${idx}`}
                  type="button"
                  data-testid={`home-song-mix-card-${idx}`}
                  onMouseEnter={() => {
                    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
                    hoverTimerRef.current = setTimeout(() => prefetchTrackStreams([track]), 120);
                  }}
                  onMouseLeave={() => {
                    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
                  }}
                  onClick={() => {
                    const rest = radioMixTracks
                      .slice(idx + 1)
                      .concat(radioMixTracks.slice(0, idx))
                      .map((x) => x.track);
                    playTrack(track, rest, playlistId);
                  }}
                  className={`group p-2 rounded-xl flex items-center gap-3 text-left transition min-w-0 border ${
                    isMixingIn
                      ? 'bg-sky-500/12 border-sky-400/45 shadow-md'
                      : isCurrent
                        ? 'bg-[#23232B] border-white/10'
                        : 'border-transparent hover:bg-[#1B1B22] hover:border-white/[0.06]'
                  }`}
                >
                  <div className="relative w-12 h-12 aspect-square rounded-lg overflow-hidden bg-zinc-900 shrink-0 border border-white/10">
                    <img
                      src={track.coverUrl}
                      alt={track.title}
                      loading="lazy"
                      className="w-full h-full aspect-square object-cover block"
                    />
                    <span
                      className={`absolute inset-0 bg-black/58 flex items-center justify-center transition ${
                        (isCurrent && isPlaying) || isMixingIn
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {isMixingIn ? (
                        <Disc3 className="w-4.5 h-4.5 text-sky-300 animate-spin" />
                      ) : isCurrent && isPlaying ? (
                        <Volume2 className="w-4 h-4 text-[var(--aura-accent)] animate-pulse" />
                      ) : harmWithCurrent ? (
                        <Zap className="w-4 h-4 text-[var(--aura-accent)] fill-current" />
                      ) : (
                        <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                      )}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[13px] font-bold truncate ${
                        isMixingIn
                          ? 'text-sky-300'
                          : isCurrent
                            ? 'text-[var(--aura-accent)]'
                            : 'text-white'
                      }`}
                    >
                      {track.title}
                    </div>
                    <div className="flex items-center justify-between gap-1.5 mt-0.5 min-w-0">
                      <span className="text-[11.5px] text-zinc-400 truncate">{track.artist}</span>
                      {isMixingIn ? (
                        <span className="px-1.5 py-[1px] rounded bg-sky-400/20 text-sky-300 text-[9.5px] font-mono-dsp font-bold shrink-0 animate-pulse">
                          MIXING IN
                        </span>
                      ) : harmWithCurrent ? (
                        <span
                          className={`opacity-0 group-hover:opacity-100 transition px-1.5 py-[1px] rounded text-[9.5px] font-mono-dsp font-semibold shrink-0 ${
                            harmWithCurrent.score >= 90
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : harmWithCurrent.label === 'Clash Risk'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-sky-500/20 text-sky-300'
                          }`}
                        >
                          ⚡ {harmWithCurrent.score >= 90 ? `${harmWithCurrent.score}% Lock` : 'Mix In'}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 1.5: LIVE ONLINE TRENDING SONGS & COMMUNITY PLAYLISTS (Image 6 aesthetic!) */}
        <div className="my-7 border-t border-white/[0.06]" />

        <section data-testid="online-trending-section">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-3.5">
            <div>
              <div className="text-[10.5px] font-mono-dsp uppercase tracking-widest text-zinc-500 inline-flex items-center gap-1.5">
                <Globe2 className="w-3 h-3 text-[var(--aura-accent)]" />
                <span>
                  {tx(
                    language,
                    'BẢNG XẾP HẠNG TRỰC TUYẾN & XU HƯỚNG',
                    'LIVE CHARTS & VIRAL DISCOVERY'
                  )}
                </span>
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white mt-0.5">
                {tx(language, 'Bài hát thịnh hành trực tuyến', 'Trending songs online')}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'vn', label: tx(language, '🔥 Nhạc Hot VN', '🔥 VN Hits') },
                  { id: 'tiktok', label: '🎵 Hot TikTok' },
                  { id: 'global', label: tx(language, '🌏 Quốc Tế', '🌏 Global Hits') },
                  { id: 'remix', label: '🎧 Remix & DJ' },
                  { id: 'chill', label: '🌙 Lofi & Chill' },
                ] as Array<{ id: TrendingCategory; label: string }>
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  data-testid={`trending-tab-${cat.id}`}
                  onClick={() => setTrendingCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    trendingCategory === cat.id
                      ? 'bg-white text-black shadow-sm'
                      : 'bg-[#1D1D24] hover:bg-[#282832] text-zinc-300'
                  }`}
                >
                  {cat.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setTiktokModalOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-cyan-500/20 to-pink-500/20 hover:from-cyan-500/30 hover:to-pink-500/30 border border-pink-400/35 text-xs font-bold text-pink-100 transition"
              >
                {tx(language, '+ Dán link / Tải TikTok', '+ Paste / Save TikTok')}
              </button>

              {trendingTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => playTrack(trendingTracks[0]!, trendingTracks.slice(1), null)}
                  className="px-3 py-1.5 rounded-full hover:bg-white/[0.07] text-xs font-semibold text-zinc-300 hover:text-white transition"
                >
                  {tx(language, 'Phát tất cả', 'Play all')}
                </button>
              )}
            </div>
          </div>

          {trendingLoading && trendingTracks.length === 0 ? (
            <div className="py-10 flex items-center justify-center gap-2.5 text-xs text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-white" />
              <span>
                {tx(
                  language,
                  'Đang tải danh sách nhạc thịnh hành mới nhất...',
                  'Fetching hot trending songs online...'
                )}
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-2">
              {trendingTracks.slice(0, 12).map((track, idx) => {
                const isCurrent = currentTrackId === track.id;
                const isMixingIn = isTransitioning && incomingTrackId === track.id;
                const harm =
                  isPlaying && currentTrack && !isCurrent && clickMixStyle !== 'off'
                    ? getHarmonicCompatibility(currentTrack.camelotKey, track.camelotKey)
                    : null;

                return (
                  <button
                    key={`trend-${track.id}-${idx}`}
                    type="button"
                    data-testid={`online-trending-card-${idx}`}
                    onMouseEnter={() => {
                      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
                      hoverTimerRef.current = setTimeout(() => prefetchTrackStreams([track]), 120);
                    }}
                    onMouseLeave={() => {
                      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
                    }}
                    onClick={() => {
                      const rest = trendingTracks
                        .slice(idx + 1)
                        .concat(trendingTracks.slice(0, idx));
                      playTrack(track, rest, null);
                    }}
                    className={`group p-2 rounded-xl flex items-center gap-3 text-left transition-colors min-w-0 border ${
                      isMixingIn
                        ? 'bg-sky-500/12 border-sky-400/45'
                        : isCurrent
                          ? 'bg-[#23232B] border-white/10'
                          : 'border-transparent hover:bg-[#1B1B22]'
                    }`}
                  >
                    <div className="relative w-12 h-12 aspect-square rounded-lg overflow-hidden bg-zinc-900 shrink-0 border border-white/10">
                      <img
                        src={track.coverUrl}
                        alt={track.title}
                        decoding="async"
                        className="w-full h-full aspect-square object-cover block"
                      />
                      <span
                        className={`absolute inset-0 bg-black/58 flex items-center justify-center transition-opacity ${
                          (isCurrent && isPlaying) || isMixingIn
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isMixingIn ? (
                          <Disc3 className="w-4.5 h-4.5 text-sky-300 animate-spin" />
                        ) : harm ? (
                          <Zap className="w-4 h-4 text-[var(--aura-accent)] fill-current" />
                        ) : (
                          <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                        )}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-[13px] font-bold truncate ${
                          isMixingIn
                            ? 'text-sky-300'
                            : isCurrent
                              ? 'text-[var(--aura-accent)]'
                              : 'text-white'
                        }`}
                      >
                        {track.title}
                      </div>
                      <div className="flex items-center justify-between gap-1.5 mt-0.5 min-w-0">
                        <span className="text-[11.5px] text-zinc-400 truncate">{track.artist}</span>
                        {isMixingIn ? (
                          <span className="px-1.5 py-[1px] rounded bg-sky-400/20 text-sky-300 text-[9.5px] font-mono-dsp font-bold shrink-0">
                            MIXING IN
                          </span>
                        ) : harm ? (
                          <span className="opacity-0 group-hover:opacity-100 transition-opacity px-1.5 py-[1px] rounded bg-white/10 text-[9.5px] font-mono-dsp font-semibold text-zinc-200 shrink-0">
                            ⚡ Mix
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Trending Community Playlists (2x2 Collage Cards matching Image 6!) */}
          {communityPlaylists.length > 0 && (
            <div className="mt-7" data-testid="trending-community-playlists">
              <h3 className="font-display text-lg sm:text-xl font-bold text-white mb-3.5">
                {tx(language, 'Playlist cộng đồng nổi bật', 'Trending community playlists')}
              </h3>

              <div className="flex items-start gap-4 overflow-x-auto pb-2 no-scrollbar">
                {communityPlaylists.map((comm) => {
                  const isBusy = importingCommId === comm.id;
                  const quad = comm.coverUrls;
                  return (
                    <div
                      key={comm.id}
                      onClick={() => void handleOpenCommunityPlaylist(comm, false)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handleOpenCommunityPlaylist(comm, false);
                        }
                      }}
                      className="group w-[170px] sm:w-[188px] shrink-0 cursor-pointer"
                    >
                      <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-zinc-900 border border-white/10 shadow-lg">
                        {quad.length >= 4 ? (
                          <div className="w-full h-full grid grid-cols-2 grid-rows-2">
                            {quad.slice(0, 4).map((u, qIdx) => (
                              <img
                                key={`${comm.id}-q-${qIdx}`}
                                src={u}
                                alt=""
                                decoding="async"
                                className="w-full h-full object-cover block"
                              />
                            ))}
                          </div>
                        ) : (
                          <img
                            src={quad[0]}
                            alt={comm.title}
                            decoding="async"
                            className="w-full h-full object-cover block"
                          />
                        )}

                        <button
                          type="button"
                          title={`Play & Mix "${comm.title}"`}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleOpenCommunityPlaylist(comm, true);
                          }}
                          className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-white text-black flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-opacity duration-200 shadow-xl"
                        >
                          {isBusy ? (
                            <Loader2 className="w-4 h-4 animate-spin text-black" />
                          ) : (
                            <Play className="w-4 h-4 fill-black ml-0.5" />
                          )}
                        </button>
                      </div>

                      <div className="mt-2.5 min-w-0">
                        <div className="text-[13px] font-bold text-white truncate">
                          {comm.title}
                        </div>
                        <div className="text-[11.5px] text-zinc-400 truncate mt-0.5">
                          {comm.statsLabel}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Section 2: YOUR HARMONIC LIBRARY -> Large Square Mix Set Cards (Image 2 showcase row) */}
        <section className="mt-8">
          <div className="text-[10.5px] font-mono-dsp uppercase tracking-widest text-zinc-500">
            {tx(language, 'BỘ SƯU TẬP PHỐI NHẠC LIÊN TỤC', 'CONTINUOUS DUAL-DECK SETS')}
          </div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white mt-0.5 mb-3.5">
            {tx(language, 'Bộ Mix & Playlist của bạn', 'Your mix sets & playlists')}
          </h2>

          <div className="flex items-start gap-4 overflow-x-auto pb-2 no-scrollbar">
            {playlists.map((pl) => {
              const artistPreview = Array.from(
                new Set(pl.tracks.slice(0, 4).map((t) => t.artist))
              ).join(', ');
              return (
                <div
                  key={pl.id}
                  onClick={() => selectPlaylist(pl.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      selectPlaylist(pl.id);
                    }
                  }}
                  className="group w-[166px] sm:w-[184px] shrink-0 p-2.5 rounded-2xl bg-[#141419] hover:bg-[#1D1D24] border border-white/[0.05] transition cursor-pointer"
                >
                  <div className="relative w-full aspect-square rounded-xl overflow-hidden bg-zinc-900 border border-white/10 shadow-lg">
                    <img
                      src={pl.coverUrl}
                      alt={pl.name}
                      className="w-full h-full aspect-square object-cover block group-hover:scale-[1.03] transition duration-300"
                    />
                    <button
                      type="button"
                      title={`Play ${pl.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (pl.tracks[0]) {
                          playTrack(pl.tracks[0], pl.tracks.slice(1), pl.id);
                        } else {
                          selectPlaylist(pl.id);
                        }
                      }}
                      className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-white text-black flex items-center justify-center opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition shadow-xl"
                    >
                      <Play className="w-4 h-4 fill-black ml-0.5" />
                    </button>
                  </div>
                  <div className="mt-2.5 min-w-0">
                    <div className="text-[13px] font-bold text-white truncate">{pl.name}</div>
                    <div className="text-[11px] text-zinc-400 line-clamp-2 mt-0.5 leading-snug">
                      {artistPreview || `${pl.tracks.length} tracks`}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 3: Signature DJ Alchemy Journeys */}
        {primaryPl && primaryPl.tracks.length >= 2 && (
          <section className="mt-7">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="text-[10.5px] font-mono-dsp uppercase tracking-widest text-zinc-500">
                  {tx(language, 'TỰ ĐỘNG SẮP XẾP KHÓA NHẠC DJ', 'INSTANT AI DJ SEQUENCING')}
                </div>
                <h2 className="font-display text-lg font-bold text-white mt-0.5">
                  {tx(language, 'Kiến tạo hành trình phối nhạc', 'Craft a signature mix journey')}
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {DJ_SET_ARCS.map((arc) => (
                <button
                  key={arc.id}
                  type="button"
                  onClick={() => {
                    selectPlaylist(primaryPl.id);
                    void craftPlaylistMixSet(primaryPl.id, arc.id as DjSetArcId);
                  }}
                  className="p-3.5 rounded-2xl bg-[#15151B] hover:bg-[#1F1F28] border border-white/[0.06] text-left transition group"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white group-hover:text-[var(--aura-accent)] transition">
                      {arc.name}
                    </span>
                    <Wand2 className="w-3.5 h-3.5 text-[var(--aura-accent)] shrink-0" />
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-1 line-clamp-2">{arc.subtitle}</p>
                </button>
              ))}
            </div>
          </section>
        )}
      </main>
    );
  }

  const tabs: Array<{
    id: 'all' | 'ytm' | 'tiktok' | 'spotify' | 'youtube';
    label: string;
  }> = [
    { id: 'all', label: tx(language, 'Tất cả nguồn', 'All Sources') },
    { id: 'ytm', label: 'YouTube Music' },
    { id: 'tiktok', label: tx(language, '🎵 Nhạc TikTok', '🎵 TikTok Sounds') },
    { id: 'spotify', label: 'Spotify Smart-Match' },
    { id: 'youtube', label: 'YouTube Audio' },
  ];

  return (
    <main className="w-full min-w-0 h-full bg-[#0E0E12]/94 rounded-2xl overflow-y-auto overflow-x-hidden p-4 sm:p-6 pb-44 md:pb-32 border border-white/[0.06]">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-white">
            {tx(language, 'Tìm kiếm Đa Nền Tảng', 'Universal Search')}{' '}
            {searchQuery
              ? tx(language, `cho "${searchQuery}"`, `for "${searchQuery}"`)
              : ''}
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            {tx(
              language,
              'Nghe, phối DJ & tải nhạc chất lượng cao từ YouTube Music, TikTok, Spotify & YouTube',
              'Unified playback & download across YouTube Music, TikTok, Spotify Smart Matcher & YouTube'
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setSearchSource(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                searchSource === tab.id
                  ? 'bg-white text-black'
                  : 'bg-[#1D1D24] hover:bg-[#282832] text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {!isSearching && searchResults.length > 0 && <SearchRecommendations results={searchResults} />}
      {isSearching ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3 text-zinc-400">
          <Loader2 className="w-7 h-7 text-[var(--aura-accent)] animate-spin" />
          <span className="text-xs">
            {tx(
              language,
              'Đang tìm kiếm & đối khớp luồng âm thanh chất lượng cao nhất...',
              'Searching & matching highest-fidelity audio streams...'
            )}
          </span>
        </div>
      ) : searchResults.length === 0 ? (
        <div className="py-20 text-center text-sm text-zinc-400">
          {tx(
            language,
            'Nhập tên bài hát, ca sĩ hoặc dán link Spotify / YouTube / TikTok ở thanh tìm kiếm phía trên.',
            'Search any song, artist, or paste a Spotify / YouTube / TikTok URL above.'
          )}
        </div>
      ) : (
        <div className="mt-3 space-y-1">
          {searchResults.map((track, idx) => (
            <div
              key={`${track.id}-${idx}`}
              onMouseEnter={() => {
                if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
                hoverTimerRef.current = setTimeout(() => prefetchTrackStreams([track]), 180);
              }}
              onMouseLeave={() => {
                if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
              }}
              className="group px-3 py-2.5 rounded-xl hover:bg-white/[0.06] flex items-center gap-3 transition relative min-w-0"
            >
              <button
                onClick={() => playTrack(track, searchResults.slice(idx + 1), null)}
                className="relative w-11 h-11 aspect-square rounded-lg overflow-hidden bg-[#1D1D24] shrink-0"
              >
                <img
                  src={track.coverUrl}
                  alt={track.title}
                  className="w-full h-full aspect-square object-cover"
                />
                <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                  <Play className="w-4 h-4 text-white fill-white" />
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white truncate">{track.title}</div>
                <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate mt-0.5">
                  <SourceBadge source={track.source} />
                  {track.matchConfidence !== undefined && track.matchConfidence > 0 && (
                    <span className="text-[10px] text-[var(--aura-accent)] font-semibold">
                      {track.matchConfidence}% match
                    </span>
                  )}
                  <span className="truncate">
                    {track.artist} • {track.album}
                  </span>
                </div>
              </div>

              <div className="hidden sm:flex items-center gap-2">
                <span className="text-xs font-mono-dsp text-zinc-300">{track.bpm} BPM</span>
                <CamelotPill camelotKey={track.camelotKey} compact />
              </div>

              <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                <button
                  onClick={() => void toggleFavorite(track)}
                  title={tx(language, 'Thêm / Bỏ Yêu thích', 'Add / Remove Favorite')}
                  className={`p-1.5 rounded-full hover:bg-rose-500/15 transition ${
                    favoriteKeySet.has(track.id) ||
                    (track.streamId && favoriteKeySet.has(track.streamId))
                      ? 'text-rose-400'
                      : 'text-zinc-300 hover:text-rose-300'
                  }`}
                >
                  <Heart
                    className={`w-4 h-4 ${
                      favoriteKeySet.has(track.id) ||
                      (track.streamId && favoriteKeySet.has(track.streamId))
                        ? 'fill-rose-500 text-rose-500'
                        : ''
                    }`}
                  />
                </button>

                <button
                  onClick={() => enqueueTrack(track)}
                  title={tx(language, 'Thêm vào Hàng chờ', 'Add to Queue')}
                  className="hidden lg:inline-flex p-1.5 rounded-full hover:bg-white/10 text-zinc-300 hover:text-white"
                >
                  <ListPlus className="w-4 h-4" />
                </button>

                <button
                  onClick={() => onSaveTrackOffline(track)}
                  title={tx(language, 'Lưu Kho Ngoại tuyến', 'Save to Offline Vault')}
                  className="hidden xl:inline-flex p-1.5 rounded-full hover:bg-white/10 text-zinc-300 hover:text-[var(--aura-accent)]"
                >
                  <Download className="w-4 h-4" />
                </button>

                <button
                  onClick={() => downloadTrackToComputer(track)}
                  title={tx(language, 'Tải tệp nhạc (.m4a) về máy', 'Download Audio (.m4a)')}
                  className="p-1.5 rounded-full hover:bg-white/10 text-zinc-300 hover:text-emerald-300"
                >
                  <ArrowDownToLine className="w-4 h-4" />
                </button>

                <button
                  onClick={() => setSwapTargetTrack(track)}
                  title={tx(language, 'Đổi nguồn âm thanh thay thế', 'Alternate Audio Streams')}
                  className="hidden xl:inline-flex p-1.5 rounded-full hover:bg-white/10 text-zinc-300 hover:text-amber-300"
                >
                  <ArrowUpDown className="w-4 h-4" />
                </button>

                <div className="relative">
                  <button
                    onClick={() =>
                      setOpenAddMenuTrackId(openAddMenuTrackId === track.id ? null : track.id)
                    }
                    title={tx(language, 'Thêm vào Playlist', 'Add to Playlist')}
                    className="p-1.5 rounded-full hover:bg-white/10 text-zinc-300 hover:text-white"
                  >
                    <Plus className="w-4 h-4" />
                  </button>

                  {openAddMenuTrackId === track.id && (
                    <div
                      className={`absolute right-0 ${
                        idx >= Math.max(2, searchResults.length - 4)
                          ? 'bottom-full mb-1.5'
                          : 'top-8'
                      } z-40 w-52 max-h-56 overflow-y-auto bg-[#1E1E25] border border-white/15 rounded-xl shadow-2xl py-1.5`}
                    >
                      <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                        {tx(language, 'Thêm vào Bộ Mix', 'Add to Mix Playlist')}
                      </div>
                      {playlists.map((pl) => (
                        <button
                          key={pl.id}
                          onClick={() => {
                            void addTrackToPlaylist(pl.id, track);
                            setOpenAddMenuTrackId(null);
                          }}
                          className="w-full px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-white/10 truncate"
                        >
                          {pl.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <span className="text-xs font-mono-dsp text-zinc-400 w-11 text-right">
                  {formatDuration(track.duration)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
});
