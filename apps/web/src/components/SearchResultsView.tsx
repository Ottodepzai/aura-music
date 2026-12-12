import {
  DJ_SET_ARCS,
  MOOD_CHIPS,
  getHarmonicCompatibility,
  type ClickMixStyle,
  type DjSetArcId,
  type MoodChip,
  type Playlist,
  type Track,
} from '@auramix/shared';
import {
  AudioWaveform,
  Disc3,
  ExternalLink,
  Flame,
  Import,
  Loader2,
  Maximize2,
  Play,
  Quote,
  RefreshCw,
  Search,
  Save,
  Volume2,
  Wand2,
  Zap,
} from 'lucide-react';
import React, { useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore } from '../store/useAuraStore';
import { MOOD_CHIP_LABELS, tx, type AppLanguage } from '../utils/i18n';
import { prefetchTrackStreams } from '../utils/prefetch';
import { useMoodMix } from '../utils/useMoodMix';
import { SourceBadge } from './CamelotPill';
import { SearchRecommendations } from './SearchRecommendations';
import { HomeTrending } from './HomeTrending';
import { HorizontalShelf } from './HorizontalShelf';
import { SearchTrackList } from './SearchTrackList';
import { HomeCollectionCard } from './HomeCollectionCard';
import { HomeMediaShelves } from './HomeMediaShelves';
import { LyricsSearchPanel } from './LyricsSearchPanel';
import { TitleSearchForm } from './TitleSearchForm';

function getTimeGreeting(lang: AppLanguage): string {
  const h = new Date().getHours();
  if (h < 5) return tx(lang, 'Đêm khuya vẫn đang lên nhạc chứ?', 'Still up, late-night mixer?');
  if (h < 12) return tx(lang, 'Chào buổi sáng', 'Good morning');
  if (h < 18) return tx(lang, 'Buổi chiều thư giãn', 'Afternoon session');
  if (h < 22) return tx(lang, 'Phòng thu buổi tối', 'Evening studio session');
  return tx(lang, 'Cảm hứng đêm muộn', 'Late night vibe');
}

export const SearchResultsView: React.FC<{
  mode: 'search' | 'lyrics-search' | 'home';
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
    submittedSearchQuery,
    searchSource,
    setSearchSource,
    searchResults,
    searchTikTokResults,
    isSearching,
    playTrack,
    craftPlaylistMixSet,
    showToast,
    setSyncModalOpen,
    setLyricsOpen,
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
      submittedSearchQuery: s.submittedSearchQuery,
      searchSource: s.searchSource,
      setSearchSource: s.setSearchSource,
      searchResults: s.searchResults,
      searchTikTokResults: s.searchTikTokResults,
      isSearching: s.isSearching,
      playTrack: s.playTrack,
      craftPlaylistMixSet: s.craftPlaylistMixSet,
      showToast: s.showToast,
      setSyncModalOpen: s.setSyncModalOpen,
      setLyricsOpen: s.setLyricsOpen,
      language: s.language,
    }))
  );

  const [selectedMood, setSelectedMood] = useState<MoodChip | null>(null);
  const [radioSeed, setRadioSeed] = useState(0);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const libraryTracks = useMemo(() => allLibraryTracks.map((item) => item.track), [allLibraryTracks]);
  const mood = useMoodMix(mode === 'home' ? selectedMood : null, libraryTracks, radioSeed, language);
  const radioMixTracks = useMemo(() => {
    if (mood.mix) return mood.mix.tracks.map((track) => ({ track, playlistId: null }));
    const pool = allLibraryTracks;
    if (pool.length <= 16 && radioSeed === 0) return pool.slice(0, 16);

    const rotated = [...pool];
    if (radioSeed > 0 && rotated.length > 1) {
      const step = (radioSeed * 7) % rotated.length;
      const head = rotated.splice(0, step);
      rotated.push(...head);
    }
    return rotated.slice(0, 16);
  }, [allLibraryTracks, mood.mix, radioSeed]);

  if (mode === 'home') {
    const greeting = getTimeGreeting(language);
    const primaryPl =
      playlists.find((p) => p.id === activePlaylistId) ??
      playlists.find((p) => p.sourceType !== 'starter' && p.tracks.length > 0) ??
      playlists[0];
    const quickPlaylists = [...playlists].sort((a, b) =>
      Number(a.sourceType === 'starter') - Number(b.sourceType === 'starter')).slice(0, 8);

    return (
      <main
        data-testid="home-noir-dashboard"
        className="auramix-home w-full min-w-0 h-full border border-white/[0.06] rounded-xl overflow-y-auto overflow-x-hidden px-3.5 sm:px-6 pt-4 sm:pt-5 pb-44 md:pb-32"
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

        {quickPlaylists.length > 0 && (
          <nav aria-label={tx(language, 'Mở nhanh playlist', 'Quick access playlists')} data-testid="home-quick-playlists"
            className="home-quick-grid mt-4 gap-1.5 sm:gap-2">
            {quickPlaylists.map((playlist) => (
              <button type="button" key={playlist.id} onClick={() => selectPlaylist(playlist.id)}
                className="flex min-w-0 items-center gap-2.5 overflow-hidden rounded-lg bg-white/9 pr-2 text-left transition-colors hover:bg-white/16 focus-visible:outline focus-visible:outline-teal-200">
                <span className="grid size-10 shrink-0 place-items-center bg-black/25 text-zinc-400 sm:size-12">
                  {playlist.coverUrl
                    ? <img src={playlist.coverUrl} alt="" className="size-full object-cover" decoding="async" />
                    : <Disc3 size={19} aria-hidden />}
                </span>
                <span className="line-clamp-2 text-xs leading-tight font-semibold text-white sm:text-[13px]" title={playlist.name}>{playlist.name}</span>
              </button>
            ))}
          </nav>
        )}

        {/* 10 Mood Filter Chips (Image 2 signature bar) */}
        <div role="group" aria-label={tx(language, 'Tâm trạng', 'Moods')} className="mt-4 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {MOOD_CHIPS.map((chip) => {
            const active = selectedMood === chip;
            const label = MOOD_CHIP_LABELS[chip]?.[language] ?? chip;
            return (
              <button
                key={chip}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setRadioSeed(0);
                  setSelectedMood((prev) => prev === chip ? null : chip);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                  active
                    ? 'bg-white text-black shadow-sm'
                    : 'bg-white/10 hover:bg-white/18 text-zinc-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <HorizontalShelf title={selectedMood ? `${mood.label}${mood.mix?.style ? ` · ${mood.mix.style}` : ''}`
          : tx(language, 'Bản phối dành cho bạn', 'Song mixes')} language={language}
          className="mt-5" testId="home-song-mixes" actions={
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Quick Live On-Click DJ Mix Flavor Bar */}
              {!selectedMood && <div className="hidden md:inline-flex items-center gap-1 p-1 rounded-xl bg-[#18181F] border border-white/[0.07]">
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
              </div>}

              {mood.mix && mood.mix.tracks.length >= 2 && (
                <button type="button" onClick={() => void mood.saveMix()} disabled={mood.loading || mood.saving || mood.saved}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold text-zinc-100 hover:bg-white/15 disabled:opacity-55">
                  <Save size={14} aria-hidden />
                  {mood.saved ? tx(language, 'Đã lưu', 'Saved') : tx(language, 'Lưu playlist', 'Save playlist')}
                </button>
              )}

              <button
                type="button"
                onClick={() => setRadioSeed((s) => s + 1)}
                title={tx(language, 'Đổi bản phối', 'Change mix')}
                disabled={radioMixTracks.length <= 1 || mood.loading}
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
                      first.playlistId,
                      selectedMood ? { instantCut: !mood.mix?.harmonic } : undefined
                    );
                  }
                }}
                disabled={radioMixTracks.length === 0}
                className="px-3 py-1.5 rounded-full hover:bg-white/[0.07] text-xs font-semibold text-zinc-300 hover:text-white transition disabled:opacity-50"
              >
                {tx(language, 'Phát tất cả', 'Play all')}
              </button>
            </div>
          }>
          {selectedMood && (
            <p role="status" className="mb-2 px-2 text-xs text-zinc-400">
              {mood.loading ? tx(language, 'Đang tìm bài đúng tâm trạng…', 'Finding tracks for this mood…')
                : radioMixTracks.length === 0 ? tx(language, 'Chưa tìm được bài phù hợp với tâm trạng này.', 'No suitable tracks for this mood yet.')
                : mood.mix?.harmonic ? tx(language, 'Các bài liền nhau hợp BPM và tông đã phân tích.', 'Adjacent tracks are matched by analyzed tempo and key.')
                : tx(language, 'Chọn theo phong cách và đặc điểm nghe của chủ đề.', 'Selected for the mood and a consistent musical style.')}
            </p>
          )}
          <div className="grid grid-flow-col grid-rows-3 auto-cols-[min(76vw,17rem)] gap-x-2 gap-y-1 sm:grid-rows-4 sm:auto-cols-[clamp(13rem,24vw,18rem)]">
            {radioMixTracks.map((item, idx) => {
              const { track, playlistId } = item;
              const isCurrent = currentTrackId === track.id;
              const isMixingIn = isTransitioning && incomingTrackId === track.id;
              const harmWithCurrent =
                isPlaying && currentTrack && !isCurrent && clickMixStyle !== 'off' && (!selectedMood || (currentTrack.analyzed && track.analyzed))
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
                    playTrack(track, rest, playlistId, selectedMood ? { instantCut: !mood.mix?.harmonic } : undefined);
                  }}
                  className={`group p-2 rounded-xl flex items-center gap-3 text-left transition min-w-0 border ${
                    isMixingIn
                      ? 'bg-sky-500/12 border-sky-400/45 shadow-md'
                      : isCurrent
                        ? 'bg-[#23232B] border-white/10'
                        : 'border-transparent hover:bg-[#1B1B22] hover:border-white/[0.06]'
                  }`}
                >
                  <div className="relative w-10 h-10 aspect-square rounded-lg overflow-hidden bg-zinc-900 shrink-0 border border-white/10">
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
        </HorizontalShelf>

        <HomeTrending />
        <HomeMediaShelves />

        {playlists.length > 0 && (
          <HorizontalShelf expandable className="mt-7" language={language} title={tx(language, "Playlist của bạn", "Your playlists")} testId="home-your-playlists">
            <ul className="home-card-rail">
              {playlists.map((playlist) => (
                <HomeCollectionCard key={playlist.id} title={playlist.name} cover={playlist.coverUrl} language={language}
                  subtitle={playlist.tracks.length + " " + tx(language, "bài hát", "tracks")}
                  onOpen={() => selectPlaylist(playlist.id)}
                  onPlay={playlist.tracks[0] ? () => playTrack(playlist.tracks[0]!, playlist.tracks.slice(1), playlist.id) : undefined} />
              ))}
            </ul>
          </HorizontalShelf>
        )}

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
    { id: 'tiktok', label: 'TikTok' },
    { id: 'spotify', label: 'Spotify Smart-Match' },
    { id: 'youtube', label: 'YouTube Audio' },
  ];
  const tiktokSearchUrl = `https://www.tiktok.com/search?q=${encodeURIComponent(submittedSearchQuery)}`;
  const showTikTok = Boolean(submittedSearchQuery) && (searchSource === 'all' || searchSource === 'tiktok');

  return (
    <main className="w-full min-w-0 h-full bg-[#0E0E12]/94 rounded-2xl overflow-y-auto overflow-x-hidden p-4 sm:p-6 pb-44 md:pb-32 border border-white/[0.06]">
      <h1 className="text-xl font-bold text-white sm:text-2xl">{tx(language, 'Tìm kiếm bài hát', 'Find music')}</h1>
      <div role="group" aria-label={tx(language, 'Cách tìm bài hát', 'Search mode')} className="mt-3 flex w-fit max-w-full flex-wrap gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
        {([
          ['search', Search, tx(language, 'Theo tên bài', 'By title')],
          ['lyrics-search', Quote, tx(language, 'Theo lời bài hát', 'By lyrics')],
        ] as const).map(([view, Icon, label]) => (
          <button key={view} type="button" aria-pressed={mode === view}
            onClick={() => useAuraStore.getState().openSearch(view)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-teal-200 ${
              mode === view ? 'bg-white text-black' : 'text-zinc-300 hover:bg-white/10 hover:text-white'
            }`}>
            <Icon size={14} aria-hidden />{label}
          </button>
        ))}
      </div>
      <LyricsSearchPanel active={mode === 'lyrics-search'} onSaveTrackOffline={onSaveTrackOffline} />
      {mode === 'search' && (
        <section className="mt-4" aria-label={tx(language, 'Tìm theo tên bài hát', 'Search by title')}>
          <div className="space-y-3 border-b border-white/8 pb-4">
            <TitleSearchForm variant="page" />
            <div role="group" aria-label={tx(language, 'Nguồn tìm kiếm', 'Search sources')} className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={searchSource === tab.id}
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

          {showTikTok && (
            <section aria-labelledby="search-tiktok-heading" className="mt-4 rounded-xl border border-white/8 bg-white/[0.025] px-2.5 py-2.5 sm:px-3">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1">
                <div>
                  <h2 id="search-tiktok-heading" className="text-sm font-bold text-white">{tx(language, 'Gợi ý nhạc TikTok', 'TikTok music picks')}</h2>
                  <p className="text-xs text-zinc-400">{tx(language, 'Kết quả phát từ YouTube', 'Results play from YouTube')}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {searchSource === 'all' && searchTikTokResults && searchTikTokResults.length > 0 && (
                    <button type="button" onClick={() => setSearchSource('tiktok')}
                      className="rounded-lg px-2 py-1.5 text-xs font-semibold text-teal-200 hover:bg-white/10">
                      {tx(language, 'Xem tất cả gợi ý', 'See all picks')}
                    </button>
                  )}
                  <a href={tiktokSearchUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/10">
                    {tx(language, 'Tìm trên TikTok', 'Search on TikTok')}<ExternalLink size={12} aria-hidden />
                  </a>
                </div>
              </div>
              {searchSource === 'all' && (
                <div className="mt-2">
                  {searchTikTokResults === null ? (
                    <p role="status" className="px-1 py-1 text-xs text-zinc-400">{tx(language, 'Đang tải gợi ý…', 'Loading picks…')}</p>
                  ) : searchTikTokResults.length > 0 ? (
                    <SearchTrackList key={submittedSearchQuery} tracks={searchTikTokResults} limit={3} onSaveTrackOffline={onSaveTrackOffline} />
                  ) : <p className="px-1 py-1 text-xs text-zinc-400">{tx(language, 'Chưa tìm được gợi ý phù hợp.', 'No matching picks yet.')}</p>}
                </div>
              )}
            </section>
          )}
          {isSearching ? (
            <div role="status" className="flex flex-col items-center justify-center gap-3 py-20 text-zinc-400">
              <Loader2 className="size-7 text-[var(--aura-accent)] motion-safe:animate-spin" aria-hidden />
              <span className="text-xs">{tx(language, 'Đang tìm bài hát…', 'Searching for tracks…')}</span>
            </div>
          ) : searchResults.length === 0 ? (
            <div className="py-20 text-center text-sm text-zinc-400">
              {submittedSearchQuery
                ? tx(language, 'Chưa tìm được bài hát phù hợp. Thử từ khóa khác hoặc đổi nguồn tìm kiếm.', 'No matching tracks. Try a different query or search source.')
                : tx(language, 'Nhập tên bài hát, ca sĩ hoặc dán link Spotify, YouTube hay TikTok.', 'Search for a song or artist, or paste a Spotify, YouTube, or TikTok link.')}
            </div>
          ) : (
            <div className="mt-4">
              <h2 className="mb-2 break-words px-1.5 text-sm font-bold text-white">
                {submittedSearchQuery
                  ? tx(language, `Kết quả theo tên cho “${submittedSearchQuery}”`, `Title results for “${submittedSearchQuery}”`)
                  : tx(language, 'Kết quả bài hát', 'Track results')}
              </h2>
              <SearchTrackList key={submittedSearchQuery + searchSource} tracks={searchResults} onSaveTrackOffline={onSaveTrackOffline} />
              {searchSource !== 'tiktok' && <SearchRecommendations results={searchResults} />}
            </div>
          )}
        </section>
      )}
    </main>
  );
});
