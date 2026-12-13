import { craftSignatureMixSet, normalizeMusicText, type Track } from '@auramix/shared';
import {
  ArrowDownToLine,
  Download,
  FastForward,
  Heart,
  ListPlus,
  Play,
  Search,
  Sparkles,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore } from '../store/useAuraStore';
import { SaveTrackButton } from './SaveTrackToPlaylist';
import { tx } from '../utils/i18n';
import { prefetchTrackStreams } from '../utils/prefetch';
import { CamelotPill, formatDuration, SourceBadge } from './CamelotPill';

export const FavoritesView: React.FC<{
  onSaveTrackOffline: (track: Track) => void;
}> = React.memo(({ onSaveTrackOffline }) => {
  const {
    favorites,
    currentTrackId,
    isPlaying,
    playTrack,
    playTrackNext,
    enqueueTrack,
    toggleFavorite,
    downloadTrackToComputer,
    fetchPlaylists,
    selectPlaylist,
    showToast,
    language,
  } = useAuraStore(
    useShallow((s) => ({
      favorites: s.favorites,
      currentTrackId: s.currentTrack?.id ?? null,
      isPlaying: s.isPlaying,
      playTrack: s.playTrack,
      playTrackNext: s.playTrackNext,
      enqueueTrack: s.enqueueTrack,
      toggleFavorite: s.toggleFavorite,
      downloadTrackToComputer: s.downloadTrackToComputer,
      fetchPlaylists: s.fetchPlaylists,
      selectPlaylist: s.selectPlaylist,
      showToast: s.showToast,
      language: s.language,
    }))
  );

  const [filterQuery, setFilterQuery] = useState('');
  const [creatingMix, setCreatingMix] = useState(false);

  const filtered = useMemo(() => {
    const raw = filterQuery.trim();
    if (!raw) return favorites;
    const qLower = raw.toLowerCase();
    const qFolded = normalizeMusicText(raw);
    return favorites.filter((t) => {
      const hay = `${t.title} ${t.artist} ${t.album} ${t.camelotKey} ${Math.round(t.bpm || 0)}`;
      if (hay.toLowerCase().includes(qLower)) return true;
      return Boolean(qFolded && normalizeMusicText(hay).includes(qFolded));
    });
  }, [favorites, filterQuery]);

  const totalSec = useMemo(
    () => favorites.reduce((acc, t) => acc + (t.duration || 0), 0),
    [favorites]
  );

  const handlePlayAllFavorites = () => {
    if (filtered.length === 0) return;
    prefetchTrackStreams(filtered.slice(0, 3));
    playTrack(filtered[0]!, filtered.slice(1), null);
  };

  const handleCraftDjSetFromFavorites = async () => {
    if (favorites.length === 0 || creatingMix) return;
    setCreatingMix(true);
    try {
      const plId = `pl-fav-mix-${Date.now().toString(36)}`;
      const crafted = craftSignatureMixSet(plId, favorites, 'harmonic_silk_flow');
      const newPl = {
        id: plId,
        name: 'Favorite Harmonic Mix Set',
        description: `Crafted DJ Mix from ${favorites.length} liked songs • Camelot & BPM matched`,
        coverUrl: favorites[0]?.coverUrl || '/api/cover/artwork?title=Favorites&artist=AuraMix',
        mixMode: true,
        sourceType: 'user' as const,
        tracks: crafted.tracks,
        transitions: crafted.transitions,
      };
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newPl),
      });
      await fetchPlaylists();
      selectPlaylist(plId);
      showToast(
        tx(
          language,
          `Đã tạo DJ Mix Set từ ${favorites.length} bài Yêu thích!`,
          `Crafted DJ Mix Set from ${favorites.length} Favorite songs!`
        )
      );
    } catch {
      showToast(
        tx(language, 'Không thể tạo Mix Set lúc này', 'Could not create Mix Set right now')
      );
    } finally {
      setCreatingMix(false);
    }
  };

  return (
    <main className="h-full w-full bg-[#0E0E12]/94 border border-white/[0.06] rounded-2xl overflow-y-auto px-4 sm:px-6 pt-4 sm:pt-5 pb-44 md:pb-32 select-none">
      {/* Crimson-Obsidian Hero Banner */}
      <div className="relative rounded-2xl p-5 sm:p-6 border border-rose-500/20 overflow-hidden bg-gradient-to-br from-rose-950/55 via-[#15131B] to-[#0D0D12]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br from-rose-500 to-pink-700 shadow-xl flex items-center justify-center shrink-0 border border-white/20">
              <Heart className="w-8 h-8 sm:w-9 sm:h-9 text-white fill-white" />
            </div>
            <div className="min-w-0">
              <div className="text-[10.5px] font-mono-dsp uppercase tracking-widest text-rose-300/90">
                {tx(language, 'Bộ sưu tập • Tự đồng bộ SQLite', 'Collection • Auto-Synced SQLite')}
              </div>
              <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white tracking-tight truncate">
                {tx(language, 'Bài hát Yêu thích', 'Favorite Songs')}
              </h1>
              <p className="text-xs text-zinc-300/90 mt-1">
                {tx(
                  language,
                  `${favorites.length} bài hát • ${Math.max(1, Math.round(totalSec / 60))} phút • Hỗ trợ On-Click Live DJ Mix`,
                  `${favorites.length} songs • ${Math.max(1, Math.round(totalSec / 60))} min • On-Click Live DJ Mix Ready`
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={handlePlayAllFavorites}
              data-testid="favorites-play-all-btn"
              className="px-4 py-2.5 rounded-full bg-white text-black hover:bg-zinc-100 disabled:opacity-40 font-bold text-xs inline-flex items-center gap-2 shadow-lg transition"
            >
              <Play className="w-3.5 h-3.5 fill-black" />
              <span>{tx(language, 'Phát & Mix tất cả', 'Play & Mix All')}</span>
            </button>

            {favorites.length >= 2 && (
              <button
                type="button"
                disabled={creatingMix}
                onClick={() => void handleCraftDjSetFromFavorites()}
                className="px-3.5 py-2.5 rounded-full bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-100 font-semibold text-xs inline-flex items-center gap-1.5 transition"
              >
                <Wand2 className="w-3.5 h-3.5 text-rose-300" />
                <span>{tx(language, 'Đóng thành DJ Mix Set', 'Craft DJ Mix Set')}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      {favorites.length > 0 && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder={tx(
                language,
                'Lọc nhanh (tên, ca sĩ, tông 8A — gõ không dấu được)…',
                'Filter Favorites (title, artist, Camelot key)…'
              )}
              className="w-full h-8 pl-8.5 pr-7 rounded-xl bg-[#17171D] border border-white/[0.07] focus:border-white/20 text-xs text-white placeholder-zinc-500 outline-none"
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                aria-label={tx(language, 'Xóa bộ lọc', 'Clear filter')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-zinc-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span className="hidden sm:inline text-[11px] font-mono-dsp text-zinc-500">
            {filterQuery.trim()
              ? `${filtered.length} / ${favorites.length}`
              : (
                <>
                  {tx(language, 'Phím tắt: Ấn ', 'Shortcut: Press ')}
                  <strong className="text-zinc-300">L</strong>
                  {tx(language, ' để thả tim bài đang phát', ' to like the playing track')}
                </>
              )}
          </span>
        </div>
      )}

      {/* Track List */}
      {favorites.length === 0 ? (
        <div className="py-20 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/25 mx-auto flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-rose-400" />
          </div>
          <div className="text-sm font-bold text-white">
            {tx(language, 'Chưa có bài hát Yêu thích nào', 'No Favorite Songs Yet')}
          </div>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            {tx(
              language,
              'Ấn biểu tượng trái tim ♥ trên thanh phát nhạc, trong danh sách bài hát hoặc bấm phím L khi đang nghe để lưu bài hát bạn thích.',
              'Tap the heart ♥ icon on the player bar, on any track row, or press L while listening to save songs you love.'
            )}
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center space-y-2 text-xs text-zinc-400">
          <p>{tx(language, `Không có bài Yêu thích nào khớp với “${filterQuery.trim()}”.`, `No favorite songs matching “${filterQuery.trim()}”.`)}</p>
          <button
            type="button"
            onClick={() => setFilterQuery('')}
            className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-white font-semibold"
          >
            {tx(language, 'Xóa bộ lọc', 'Clear filter')}
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-1">
          {filtered.map((track, idx) => {
            const active = currentTrackId === track.id;
            return (
              <div
                key={track.id}
                className={`group px-3 py-2.5 rounded-xl flex items-center gap-3 transition min-w-0 ${
                  active ? 'bg-white/[0.09] border border-white/12' : 'hover:bg-white/[0.05]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => playTrack(track, filtered.slice(idx + 1), null)}
                  className="relative w-11 h-11 rounded-lg overflow-hidden bg-zinc-900 shrink-0 border border-white/10"
                >
                  <img
                    src={track.coverUrl}
                    alt={track.title}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                    {active && isPlaying ? (
                      <Volume2 className="w-4 h-4 text-[var(--aura-accent)]" />
                    ) : (
                      <Play className="w-4 h-4 text-white fill-white" />
                    )}
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <div
                    className={`text-sm font-semibold truncate ${
                      active ? 'text-[var(--aura-accent)]' : 'text-white'
                    }`}
                  >
                    {track.title}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate mt-0.5">
                    <SourceBadge source={track.source} />
                    <span className="truncate">
                      {track.artist} • {track.album}
                    </span>
                  </div>
                </div>

                <div className="hidden sm:flex items-center gap-2">
                  <span className="text-xs font-mono-dsp text-zinc-400">
                    {Math.round(track.bpm || 120)} BPM
                  </span>
                  <CamelotPill camelotKey={track.camelotKey} compact />
                </div>

                <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void toggleFavorite(track)}
                    title={tx(language, 'Bỏ khỏi Yêu thích', 'Remove from Favorites')}
                    className="p-1.5 rounded-full hover:bg-rose-500/20 text-rose-400 transition"
                  >
                    <Heart className="w-4 h-4 fill-rose-500 text-rose-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => playTrackNext(track)}
                    title={tx(language, 'Phát tiếp theo', 'Play Next')}
                    className="hidden sm:inline-flex p-1.5 rounded-full hover:bg-white/10 text-zinc-300 hover:text-white transition"
                  >
                    <FastForward className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => enqueueTrack(track)}
                    title={tx(language, 'Thêm vào cuối hàng chờ', 'Add to Queue')}
                    className="hidden sm:inline-flex p-1.5 rounded-full hover:bg-white/10 text-zinc-300 hover:text-white transition"
                  >
                    <ListPlus className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSaveTrackOffline(track)}
                    title={tx(language, 'Lưu Kho Ngoại tuyến', 'Save to Offline Vault')}
                    className="hidden md:inline-flex p-1.5 rounded-full hover:bg-white/10 text-zinc-300 hover:text-sky-300 transition"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTrackToComputer(track)}
                    title={tx(language, 'Tải tệp âm thanh (.m4a)', 'Download Audio (.m4a)')}
                    className="p-1.5 rounded-full hover:bg-white/10 text-zinc-300 hover:text-emerald-300 transition"
                  >
                    <ArrowDownToLine className="w-4 h-4" />
                  </button>
                  <SaveTrackButton track={track} />
                  <span className="text-xs font-mono-dsp text-zinc-400 w-9 sm:w-11 text-right">
                    {formatDuration(track.duration)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
});
