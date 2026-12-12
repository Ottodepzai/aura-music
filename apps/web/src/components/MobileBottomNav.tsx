import { Disc3, Heart, Home, Library, Search } from 'lucide-react';
import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';

export const MobileBottomNav: React.FC = () => {
  const {
    centerView,
    rightPanel,
    mobileLibraryOpen,
    language,
    favoritesCount,
    navigateHome,
    openFavoritesView,
    setMobileLibraryOpen,
    setRightPanel,
    playlists,
    activePlaylistId,
    selectPlaylist,
  } = useAuraStore(
    useShallow((s) => ({
      centerView: s.centerView,
      rightPanel: s.rightPanel,
      mobileLibraryOpen: s.mobileLibraryOpen,
      language: s.language,
      favoritesCount: s.favorites.length,
      navigateHome: s.navigateHome,
      openFavoritesView: s.openFavoritesView,
      setMobileLibraryOpen: s.setMobileLibraryOpen,
      setRightPanel: s.setRightPanel,
      playlists: s.playlists,
      activePlaylistId: s.activePlaylistId,
      selectPlaylist: s.selectPlaylist,
    }))
  );

  const closeOverlays = () => {
    if (mobileLibraryOpen) setMobileLibraryOpen(false);
    if (rightPanel !== 'none') setRightPanel('none');
  };

  const isHome = centerView === 'home' && !mobileLibraryOpen && rightPanel === 'none';
  const isMix = centerView === 'playlist' && !mobileLibraryOpen && rightPanel === 'none';
  const isSearch = (centerView === 'search' || centerView === 'lyrics-search') && !mobileLibraryOpen && rightPanel === 'none';
  const isFav = centerView === 'favorites' && !mobileLibraryOpen && rightPanel === 'none';

  return (
    <nav
      data-testid="mobile-bottom-nav"
      aria-label={tx(language, 'Điều hướng di động', 'Mobile navigation')}
      className="md:hidden fixed inset-x-0 bottom-0 z-30 aura-glass-strong border-t border-white/12 px-1.5 pt-1"
      style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}
    >
      <div className="grid grid-cols-5 gap-1">
        <button
          type="button"
          onClick={() => {
            closeOverlays();
            navigateHome();
          }}
          className={`flex flex-col items-center justify-center py-1.5 rounded-xl transition cursor-pointer ${
            isHome ? 'text-[var(--aura-accent)] bg-white/8' : 'text-zinc-400 active:bg-white/5'
          }`}
        >
          <Home className="w-4.5 h-4.5" />
          <span className="text-[10px] font-bold mt-0.5 truncate max-w-full px-1">
            {tx(language, 'Trang chủ', 'Home')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            closeOverlays();
            const targetId = activePlaylistId ?? playlists[0]?.id;
            if (targetId) selectPlaylist(targetId);
            else useAuraStore.setState({ centerView: 'playlist' });
          }}
          className={`flex flex-col items-center justify-center py-1.5 rounded-xl transition cursor-pointer ${
            isMix ? 'text-[var(--aura-accent)] bg-white/8' : 'text-zinc-400 active:bg-white/5'
          }`}
        >
          <Disc3 className="w-4.5 h-4.5" />
          <span className="text-[10px] font-bold mt-0.5 truncate max-w-full px-1">
            {tx(language, 'Phối Mix', 'DJ Mix')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            closeOverlays();
            useAuraStore.getState().openSearch();
            setTimeout(() => {
              document.getElementById('auramix-title-search')?.focus();
            }, 60);
          }}
          className={`flex flex-col items-center justify-center py-1.5 rounded-xl transition cursor-pointer ${
            isSearch ? 'text-[var(--aura-accent)] bg-white/8' : 'text-zinc-400 active:bg-white/5'
          }`}
        >
          <Search className="w-4.5 h-4.5" />
          <span className="text-[10px] font-bold mt-0.5 truncate max-w-full px-1">
            {tx(language, 'Tìm kiếm', 'Search')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            closeOverlays();
            openFavoritesView();
          }}
          className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl transition cursor-pointer ${
            isFav ? 'text-rose-400 bg-rose-500/12' : 'text-zinc-400 active:bg-white/5'
          }`}
        >
          <div className="relative">
            <Heart className={`w-4.5 h-4.5 ${isFav ? 'fill-rose-400' : ''}`} />
            {favoritesCount > 0 && (
              <span className="absolute -top-1.5 -right-3 px-1 rounded-full bg-rose-500/90 text-white text-[9px] font-extrabold leading-tight">
                {favoritesCount > 99 ? '99+' : favoritesCount}
              </span>
            )}
          </div>
          <span className="text-[10px] font-bold mt-0.5 truncate max-w-full px-1">
            {tx(language, 'Yêu thích', 'Favorites')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (rightPanel !== 'none') setRightPanel('none');
            setMobileLibraryOpen(!mobileLibraryOpen);
          }}
          className={`flex flex-col items-center justify-center py-1.5 rounded-xl transition cursor-pointer ${
            mobileLibraryOpen
              ? 'text-[var(--aura-accent)] bg-white/10'
              : 'text-zinc-400 active:bg-white/5'
          }`}
        >
          <Library className="w-4.5 h-4.5" />
          <span className="text-[10px] font-bold mt-0.5 truncate max-w-full px-1">
            {tx(language, 'Thư viện', 'Library')}
          </span>
        </button>
      </div>
    </nav>
  );
};
