import {
  ArrowDownCircle,
  AudioWaveform,
  Disc,
  FolderPlus,
  Heart,
  Home,
  Import,
  Library,
  Maximize2,
  Music2,
  Plus,
  Radio,
  Search,
  Settings,
  Smartphone,
  Trash2,
  TrendingUp,
  Volume2,
} from 'lucide-react';
import React, { useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore, type LibraryFilter } from '../store/useAuraStore';
import { tx } from '../utils/i18n';

export const LeftSidebar: React.FC<{
  onDropLocalFiles: (files: FileList) => void;
}> = React.memo(({ onDropLocalFiles }) => {
  const {
    playlists,
    activePlaylistId,
    activePlaylistContextId,
    centerView,
    isPlaying,
    libraryFilter,
    setLibraryFilter,
    selectPlaylist,
    navigateHome,
    createPlaylist,
    setDeleteTargetPlaylist,
    setSyncModalOpen,
    setVaultModalOpen,
    setWrappedModalOpen,
    setLyricsOpen,
    setSettingsModalOpen,
    setTiktokModalOpen,
    setMobileConnectOpen,
    setMobileLibraryOpen,
    language,
    favoritesCount,
    openFavoritesView,
    updateAvailable,
    offlinePlaylistIds,
    offlineTrackIds,
    offlineCount,
  } = useAuraStore(
    useShallow((s) => ({
      playlists: s.playlists,
      activePlaylistId: s.activePlaylistId,
      activePlaylistContextId: s.activePlaylistContextId,
      centerView: s.centerView,
      isPlaying: s.isPlaying,
      libraryFilter: s.libraryFilter,
      setLibraryFilter: s.setLibraryFilter,
      selectPlaylist: s.selectPlaylist,
      navigateHome: s.navigateHome,
      createPlaylist: s.createPlaylist,
      setDeleteTargetPlaylist: s.setDeleteTargetPlaylist,
      setSyncModalOpen: s.setSyncModalOpen,
      setVaultModalOpen: s.setVaultModalOpen,
      setWrappedModalOpen: s.setWrappedModalOpen,
      setLyricsOpen: s.setLyricsOpen,
      setSettingsModalOpen: s.setSettingsModalOpen,
      setTiktokModalOpen: s.setTiktokModalOpen,
      setMobileConnectOpen: s.setMobileConnectOpen,
      setMobileLibraryOpen: s.setMobileLibraryOpen,
      language: s.language,
      favoritesCount: s.favorites.length,
      openFavoritesView: s.openFavoritesView,
      updateAvailable:
        s.updateStatus?.phase === 'available' ||
        s.updateStatus?.phase === 'downloading' ||
        s.updateStatus?.phase === 'downloaded',
      offlinePlaylistIds: s.offlinePlaylistIds,
      offlineTrackIds: s.offlineTrackIds,
      offlineCount: s.offlineTrackIds.size,
    }))
  );

  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredPlaylists = playlists.filter((pl) => {
    if (libraryFilter === 'playlists') {
      return pl.mixMode && pl.sourceType !== 'local';
    }
    if (libraryFilter === 'downloaded') {
      return (
        offlinePlaylistIds.has(pl.id) ||
        (pl.tracks.length > 0 && pl.tracks.every((t) => offlineTrackIds.has(t.id)))
      );
    }
    if (libraryFilter === 'local') {
      return pl.sourceType === 'local' || pl.tracks.some((t) => t.source === 'local');
    }
    return true;
  });

  const filters: Array<{ key: LibraryFilter; label: string }> = [
    { key: 'all', label: tx(language, 'Tất cả', 'All') },
    { key: 'playlists', label: tx(language, 'Bộ Mix', 'Sets') },
    { key: 'downloaded', label: tx(language, 'Đã lưu', 'Offline') },
    { key: 'local', label: tx(language, 'Tệp máy', 'Local') },
  ];

  const handleOpenMixView = () => {
    const targetId = activePlaylistId ?? playlists[0]?.id;
    if (targetId) {
      selectPlaylist(targetId);
    }
    setMobileLibraryOpen(false);
  };

  const handleOpenSearchView = () => {
    useAuraStore.getState().openSearch();
  };

  return (
    <aside className="w-full min-w-0 h-full bg-[#0E0E12]/96 border border-white/[0.08] rounded-2xl flex flex-col overflow-hidden select-none">
      {/* Top Studio Noir Primary Navigation (Home / Mix / Full Stage / Search) */}
      <div className="p-2.5 space-y-1">
        <button
          type="button"
          data-testid="nav-home-btn"
          onClick={navigateHome}
          className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-[13px] font-semibold transition ${
            centerView === 'home'
              ? 'bg-[#25252C] text-white shadow-sm'
              : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
          }`}
        >
          <Home className="w-4 h-4 shrink-0" />
          <span>{tx(language, 'Trang chủ', 'Home')}</span>
        </button>

        <button
          type="button"
          data-testid="nav-mix-btn"
          onClick={handleOpenMixView}
          className={`w-full px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 text-[13px] font-semibold transition ${
            centerView === 'playlist'
              ? 'bg-[#25252C] text-white shadow-sm'
              : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
          }`}
        >
          <span className="flex items-center gap-3">
            <AudioWaveform className="w-4 h-4 shrink-0" />
            <span>{tx(language, 'Phối nhạc Mix', 'Mix')}</span>
          </span>
          <span className="text-[10px] font-mono-dsp px-1.5 py-0.5 rounded bg-white/[0.06] text-[var(--aura-accent)]">
            DJ
          </span>
        </button>

        <button
          type="button"
          data-testid="nav-search-btn"
          onClick={handleOpenSearchView}
          className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-[13px] font-semibold transition ${
            centerView === 'search' || centerView === 'lyrics-search'
              ? 'bg-[#25252C] text-white shadow-sm'
              : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
          }`}
        >
          <Search className="w-4 h-4 shrink-0" />
          <span>{tx(language, 'Tìm kiếm', 'Search')}</span>
        </button>

        <button
          type="button"
          onClick={() => useAuraStore.getState().openRadio()}
          aria-current={centerView === 'radio' ? 'page' : undefined}
          className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-[13px] font-semibold transition ${centerView === 'radio' ? 'bg-[#25252C] text-white' : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'}`}
        >
          <Radio className="w-4 h-4 shrink-0 text-teal-300" />
          <span>{tx(language, 'Tạo Radio', 'Radio Builder')}</span>
        </button>

        <button
          type="button"
          data-testid="nav-tiktok-btn"
          onClick={() => {
            setMobileLibraryOpen(false);
            setTiktokModalOpen(true);
          }}
          className="w-full px-3.5 py-2 rounded-xl flex items-center justify-between gap-3 text-[12.5px] font-semibold text-zinc-400 hover:text-white hover:bg-white/[0.04] transition"
        >
          <span className="flex items-center gap-3">
            <Music2 className="w-3.5 h-3.5 text-pink-400 shrink-0" />
            <span>TikTok Studio</span>
          </span>
          <span className="text-[9.5px] font-mono-dsp text-cyan-300">
            {tx(language, 'Nghe & Tải', 'Play & Save')}
          </span>
        </button>

        <button
          type="button"
          data-testid="nav-fullstage-btn"
          onClick={() => {
            setMobileLibraryOpen(false);
            setLyricsOpen(true);
          }}
          className="w-full px-3.5 py-2 rounded-xl flex items-center justify-between gap-3 text-[12.5px] font-semibold text-zinc-400 hover:text-white hover:bg-white/[0.04] transition"
        >
          <span className="flex items-center gap-3">
            <Maximize2 className="w-3.5 h-3.5 text-[var(--aura-accent)] shrink-0" />
            <span>{tx(language, 'Sân khấu Đĩa Than', 'Full Stage')}</span>
          </span>
          <span className="text-[9.5px] font-mono-dsp text-zinc-500">Cover-Flow</span>
        </button>
      </div>

      <div className="mx-3 border-t border-white/[0.06]" />

      {/* Library Header + Action Buttons */}
      <div className="px-3.5 pt-3 pb-2 flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 text-zinc-200 min-w-0">
          <Library className="w-4 h-4 text-zinc-300 shrink-0" />
          <span className="font-display font-bold text-[13px] tracking-tight truncate">
            {tx(language, 'Thư viện của bạn', 'Your Library')}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => {
              setMobileLibraryOpen(false);
              setSyncModalOpen(true);
            }}
            title={tx(
              language,
              'Đồng bộ Playlist từ Spotify hoặc YouTube Music',
              'Sync Spotify or YouTube Music Playlist'
            )}
            className="w-7 h-7 rounded-full bg-[#1C1C22] hover:bg-[#282830] border border-white/[0.07] flex items-center justify-center text-zinc-300 hover:text-white transition"
          >
            <Import className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            title={tx(language, 'Nhập tệp nhạc có sẵn trong máy', 'Import Local Audio Files')}
            className="w-7 h-7 rounded-full bg-[#1C1C22] hover:bg-[#282830] border border-white/[0.07] flex items-center justify-center text-zinc-300 hover:text-white transition"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => void createPlaylist()}
            title={tx(language, 'Tạo Bộ Mix Mới', 'Create New Mix Set')}
            className="w-7 h-7 rounded-full bg-[#1C1C22] hover:bg-[#282830] border border-white/[0.07] flex items-center justify-center text-zinc-300 hover:text-white transition"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                onDropLocalFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
        </div>
      </div>

      {/* Filter Pills */}
      <div className="px-2.5 pb-2 grid grid-cols-4 gap-1">
        {filters.map((f) => (
          <button
            key={f.key}
            onClick={() => setLibraryFilter(f.key)}
            className={`px-1.5 py-1 rounded-lg text-[10.5px] font-semibold truncate text-center transition ${
              libraryFilter === f.key
                ? 'bg-[#282830] text-white'
                : 'bg-[#17171C] hover:bg-[#212128] text-zinc-400'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Quick Collection Cards + User Playlists (pb-24 clears centered floating player dock) */}
      <div className="flex-1 overflow-y-auto px-2 pb-24 space-y-1">
        {/* Favorite / Liked Songs Card (Red Heart — SimpMusic & Spotify signature) */}
        <button
          type="button"
          data-testid="sidebar-favorites-btn"
          onClick={openFavoritesView}
          className={`w-full p-2 rounded-xl flex items-center gap-2.5 text-left transition ${
            centerView === 'favorites' ? 'bg-[#261D23] border border-rose-500/25' : 'hover:bg-white/[0.045]'
          }`}
        >
          <div className="w-10 h-10 rounded-xl bg-[#2B141D] border border-rose-500/30 flex items-center justify-center shrink-0">
            <Heart className="w-4.5 h-4.5 text-rose-400 fill-rose-500" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-white truncate">
              {tx(language, 'Bài hát Yêu thích', 'Favorite')}
            </div>
            <div className="text-[11px] text-zinc-500 truncate">
              {tx(
                language,
                `Đã thả tim • ${favoritesCount} bài`,
                `Liked Songs • ${favoritesCount} songs`
              )}
            </div>
          </div>
        </button>

        {/* Downloaded / Offline Vault Card */}
        <button
          type="button"
          onClick={() => {
            setMobileLibraryOpen(false);
            setVaultModalOpen(true);
          }}
          className="w-full p-2 rounded-xl hover:bg-white/[0.045] flex items-center gap-2.5 text-left transition"
        >
          <div className="w-10 h-10 rounded-xl bg-[#13293D] border border-sky-400/20 flex items-center justify-center shrink-0">
            <ArrowDownCircle className="w-4.5 h-4.5 text-sky-400" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-white truncate">
              {tx(language, 'Kho Ngoại tuyến', 'Downloaded')}
            </div>
            <div className="text-[11px] text-zinc-500 truncate">
              {tx(
                language,
                `Nghe không mạng • ${offlineCount} bài`,
                `Offline Vault • ${offlineCount} songs`
              )}
            </div>
          </div>
        </button>

        {/* Most Played / Wrapped Card */}
        <button
          type="button"
          onClick={() => {
            setMobileLibraryOpen(false);
            setWrappedModalOpen(true);
          }}
          className="w-full p-2 rounded-xl hover:bg-white/[0.045] flex items-center gap-2.5 text-left transition"
        >
          <div className="w-10 h-10 rounded-xl bg-[#1B2520] border border-emerald-400/20 flex items-center justify-center shrink-0">
            <TrendingUp className="w-4.5 h-4.5 text-emerald-300" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-white truncate">
              {tx(language, 'Nghe nhiều nhất', 'Most Played')}
            </div>
            <div className="text-[11px] text-zinc-500 truncate">
              {tx(language, 'Thống kê & top bài hát', 'Listening stats & top mixes')}
            </div>
          </div>
        </button>

        {/* iOS & Android Mobile QR Connect Card */}
        <button
          type="button"
          data-testid="sidebar-mobile-connect-btn"
          onClick={() => {
            setMobileLibraryOpen(false);
            setMobileConnectOpen(true);
          }}
          className="w-full p-2 rounded-xl hover:bg-white/[0.045] flex items-center gap-2.5 text-left transition"
        >
          <div className="w-10 h-10 rounded-xl bg-[#152426] border border-teal-400/25 flex items-center justify-center shrink-0">
            <Smartphone className="w-4.5 h-4.5 text-teal-300" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-white truncate">
              {tx(language, 'Điện thoại iOS & Android', 'iOS & Android Mobile')}
            </div>
            <div className="text-[11px] text-zinc-500 truncate">
              {tx(language, 'Quét mã QR nghe qua Wi-Fi', 'Scan Wi-Fi QR & install PWA')}
            </div>
          </div>
        </button>

        {/* Settings, Plugins & Auto-Update Card */}
        <button
          type="button"
          data-testid="sidebar-settings-update-btn"
          onClick={() => {
            setMobileLibraryOpen(false);
            setSettingsModalOpen(true, 'updater');
          }}
          className="w-full p-2 rounded-xl hover:bg-white/[0.045] flex items-center gap-2.5 text-left transition relative"
        >
          <div className="w-10 h-10 rounded-xl bg-[#1C1B26] border border-indigo-400/20 flex items-center justify-center shrink-0">
            <Settings className="w-4.5 h-4.5 text-indigo-300" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-semibold text-white truncate flex items-center gap-1.5">
              <span>{tx(language, 'Cài đặt & Cập nhật', 'Plugins & Update')}</span>
              {updateAvailable && (
                <span className="px-1.5 py-0.2 rounded-full bg-emerald-400 text-black text-[9px] font-extrabold">
                  {tx(language, 'MỚI', 'NEW')}
                </span>
              )}
            </div>
            <div className="text-[11px] text-zinc-500 truncate">
              {tx(
                language,
                'Ngôn ngữ, Tự cập nhật & Sao lưu',
                'Language, Auto-Update & Backup'
              )}
            </div>
          </div>
        </button>

        <div className="mx-2 my-1 border-t border-white/[0.05]" />

        {filteredPlaylists.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-zinc-400 space-y-2">
            <p>
              {tx(
                language,
                'Chưa có danh sách phát nào trong mục này.',
                'No playlists in this filter yet.'
              )}
            </p>
            <button
              onClick={() => void createPlaylist()}
              className="px-3 py-1.5 rounded-lg bg-[#25252C] text-[11px] font-semibold text-white"
            >
              {tx(language, '+ Tạo Bộ Mix Mới', '+ Create Mix Set')}
            </button>
          </div>
        ) : (
          filteredPlaylists.map((pl) => {
            const isSelected = centerView === 'playlist' && activePlaylistId === pl.id;
            const isPlayingContext = activePlaylistContextId === pl.id && isPlaying;
            const isOfflineSaved =
              offlinePlaylistIds.has(pl.id) ||
              (pl.tracks.length > 0 && pl.tracks.every((t) => offlineTrackIds.has(t.id)));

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
                className={`w-full p-2 rounded-xl flex items-center gap-2.5 text-left transition group cursor-pointer min-w-0 relative ${
                  isSelected ? 'bg-[#23232A]' : 'hover:bg-white/[0.045]'
                }`}
              >
                <div className="relative w-10 h-10 aspect-square rounded-xl overflow-hidden bg-zinc-950 shrink-0 border border-white/10">
                  {pl.coverUrl ? (
                    <img
                      src={pl.coverUrl}
                      alt={pl.name}
                      className="w-full h-full aspect-square object-cover block"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center">
                      <Disc className="w-4.5 h-4.5 text-zinc-500" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div
                    className={`text-[12.5px] font-semibold truncate ${
                      isPlayingContext ? 'text-[var(--aura-accent)]' : 'text-zinc-100'
                    }`}
                  >
                    {pl.name}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-zinc-500 truncate mt-0.5">
                    {isOfflineSaved && (
                      <ArrowDownCircle className="w-3 h-3 text-sky-400 shrink-0" />
                    )}
                    <span className="truncate">
                      {pl.mixMode ? 'Mix' : 'Playlist'} • {pl.tracks.length}{' '}
                      {tx(language, 'bài', 'songs')}
                    </span>
                  </div>
                </div>

                {isPlayingContext && (
                  <Volume2 className="w-3.5 h-3.5 text-[var(--aura-accent)] shrink-0 animate-pulse group-hover:hidden" />
                )}

                <button
                  type="button"
                  title={tx(language, `Xóa "${pl.name}"`, `Delete "${pl.name}"`)}
                  aria-label={`Delete playlist ${pl.name}`}
                  data-testid={`sidebar-delete-playlist-${pl.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeleteTargetPlaylist(pl);
                  }}
                  className="opacity-100 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-lg hover:bg-rose-500/20 text-zinc-400 hover:text-rose-400 transition shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
});
