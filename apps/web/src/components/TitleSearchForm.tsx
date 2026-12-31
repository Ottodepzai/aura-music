import { History, Link2, Play, Search, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import {
  addRecentSearch,
  clearRecentSearches,
  getRecentSearches,
  removeRecentSearch,
} from '../utils/recentSearches';
import { useTrackSuggestions } from '../utils/useTrackSuggestions';

export function TitleSearchForm({ variant }: { variant: 'top' | 'page' }) {
  const listId = useId();
  const { searchQuery, setSearchQuery, performSearch, setCommandPaletteOpen, language } = useAuraStore(useShallow((s) => ({
    searchQuery: s.searchQuery,
    setSearchQuery: s.setSearchQuery,
    performSearch: s.performSearch,
    setCommandPaletteOpen: s.setCommandPaletteOpen,
    language: s.language,
  })));
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);
  const [recent, setRecent] = useState<string[]>(() => getRecentSearches());
  const searchSource = useAuraStore((s) => s.searchSource);
  const suggested = useTrackSuggestions(suggestionsOpen ? searchQuery : '', searchSource);
  const showSuggestions = suggestionsOpen && (suggested.pending || suggested.tracks.length > 0);
  const showRecent = suggestionsOpen && !showSuggestions && searchQuery.trim().length === 0 && recent.length > 0;
  function playSuggestion(index: number) {
    const track = suggested.tracks[index];
    if (!track) return;
    setSuggestionsOpen(false);
    setSuggestionIndex(-1);
    useAuraStore.getState().playTrack(track, undefined, null);
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (showSuggestions && suggestionIndex >= 0 && suggested.tracks[suggestionIndex]) {
      playSuggestion(suggestionIndex);
      return;
    }
    setSuggestionsOpen(false);
    if (searchQuery.trim()) {
      void performSearch(searchQuery);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={variant === 'top'
        ? 'group relative min-w-0 max-w-md flex-1 sm:min-w-[200px] md:min-w-[240px]'
        : 'group relative w-full max-w-2xl'}
    >
      <Search className="w-3.5 h-3.5 text-zinc-400 group-focus-within:text-white absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none transition" />
      <input
        id={variant === 'top' ? 'auramix-global-search' : 'auramix-title-search'}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-label={variant === 'top' ? tx(language, 'Tìm bài hát', 'Search tracks') : tx(language, 'Tên bài hát hoặc ca sĩ', 'Track title or artist')}
        aria-expanded={showSuggestions || showRecent}
        aria-controls={showSuggestions || showRecent ? listId : undefined}
        aria-activedescendant={showSuggestions && suggested.tracks[suggestionIndex] ? `${listId}-${suggestionIndex}` : undefined}
        value={searchQuery}
        onFocus={() => { setSuggestionsOpen(true); setRecent(getRecentSearches()); }}
        onBlur={() => { setSuggestionsOpen(false); setSuggestionIndex(-1); }}
        onChange={(e) => { setSearchQuery(e.target.value); setSuggestionIndex(-1); setSuggestionsOpen(true); }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape' && showSuggestions) {
            e.stopPropagation();
            setSuggestionsOpen(false);
            setSuggestionIndex(-1);
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            setSuggestionsOpen(true);
            if (!suggested.tracks.length) return;
            e.preventDefault();
            const count = suggested.tracks.length;
            setSuggestionIndex((index) => index < 0 ? (e.key === 'ArrowDown' ? 0 : count - 1)
              : (index + (e.key === 'ArrowDown' ? 1 : -1) + count) % count);
          }
        }}
        placeholder={tx(
          language,
          'Nhập tên bài hát, ca sĩ hoặc dán link…',
          'Enter a track title, artist, or music link…'
        )}
        className={`w-full border border-white/10 bg-[#17171C] pl-8.5 text-white placeholder-zinc-500 outline-none transition focus:border-teal-200/55 focus:bg-[#222229] ${
          variant === 'top' ? 'h-8 rounded-full pr-3 text-xs lg:pr-16' : 'h-11 rounded-xl pr-20 text-sm'
        }`}
      />
      {variant === 'top' ? (
        <div className="hidden lg:flex absolute right-1.5 top-1/2 -translate-y-1/2 items-center gap-1">
          {/^https?:\/\/|^spotify:/i.test(searchQuery) && (
            <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold px-1.5 py-0.5 rounded-full bg-white/10 text-[var(--aura-accent)]">
              <Link2 className="w-2.5 h-2.5" /> URL
            </span>
          )}
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            title={tx(language, 'Bảng lệnh nhanh (Ctrl+K)', 'Open Command Palette (Ctrl+K)')}
            className="px-1.5 py-0.5 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/10 text-[9.5px] font-mono-dsp text-zinc-400 transition"
          >
            Ctrl+K
          </button>
        </div>
      ) : (
        <button type="submit" className="absolute right-1.5 top-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-black hover:bg-zinc-200">
          {tx(language, 'Tìm', 'Search')}
        </button>
      )}
      {showRecent && (
        <div className="absolute inset-x-0 top-full z-[80] mt-2 overflow-hidden rounded-2xl border border-white/12 bg-[#17171e] p-1.5 shadow-2xl">
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[11px] font-semibold text-zinc-400">
              {tx(language, 'Tìm kiếm gần đây', 'Recent searches')}
            </span>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setRecent(clearRecentSearches())}
              className="text-[10.5px] text-zinc-500 hover:text-rose-400 transition"
            >
              {tx(language, 'Xóa hết', 'Clear all')}
            </button>
          </div>
          <div id={listId} role="listbox" aria-label={tx(language, 'Tìm kiếm gần đây', 'Recent searches')} className="max-h-64 overflow-y-auto">
            {recent.map((q) => (
              <div
                key={q}
                role="option"
                aria-selected={false}
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setRecent(addRecentSearch(q));
                  setSuggestionsOpen(false);
                  void performSearch(q);
                }}
                className="group flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-white/10"
              >
                <History size={13} className="shrink-0 text-zinc-500" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-white">{q}</span>
                <button
                  type="button"
                  aria-label={tx(language, `Xóa "${q}" khỏi tìm kiếm gần đây`, `Remove "${q}" from recent searches`)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRecent(removeRecentSearch(q));
                  }}
                  className="p-1 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-white/10 opacity-0 group-hover:opacity-100 transition"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {showSuggestions && (
        <div className="absolute inset-x-0 top-full z-[80] mt-2 overflow-hidden rounded-2xl border border-white/12 bg-[#17171e] p-1.5 shadow-2xl">
          <div className="px-2 py-1 text-[11px] font-semibold text-zinc-400" role="status">
            {suggested.pending ? tx(language, 'Đang tìm gợi ý…', 'Finding suggestions…') : tx(language, 'Bài hát gợi ý', 'Suggested tracks')}
          </div>
          <div id={listId} role="listbox" aria-label={tx(language, 'Bài hát gợi ý', 'Suggested tracks')}>
            {suggested.tracks.map((track, index) => (
              <div id={`${listId}-${index}`} role="option" aria-selected={index === suggestionIndex}
                key={track.streamId} onMouseDown={(e) => e.preventDefault()} onClick={() => playSuggestion(index)}
                className={`flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-white/10 ${index === suggestionIndex ? 'bg-white/10' : ''}`}>
                <img src={track.coverUrl} alt="" className="size-8 shrink-0 rounded-md object-cover" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-white">{track.title}</span>
                  <span className="block truncate text-[11px] text-zinc-400">{track.artist}</span>
                </span>
                <Play size={13} className="shrink-0 text-zinc-300" aria-hidden />
              </div>
            ))}
          </div>
        </div>
      )}
    </form>
  );
}
