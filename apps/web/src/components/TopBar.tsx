import type { AuraThemePreset, ClickMixStyle } from '@auramix/shared';
import {
  AudioLines,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Disc3,
  Flame,
  Headphones,
  Link2,
  Maximize2,
  Music2,
  Palette,
  Play,
  Radio,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Zap,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { AURA_THEME_PRESETS, normalizeAuraThemePreset } from '../utils/themeEngine';
import { useTrackSuggestions } from '../utils/useTrackSuggestions';
import { AccountButton } from './AccountButton';

export const TopBar: React.FC = React.memo(() => {
  const {
    navIndex,
    navHistoryLen,
    searchQuery,
    setSearchQuery,
    performSearch,
    navigateBack,
    navigateForward,
    navigateHome,
    setCommandPaletteOpen,
    setTimersPopoverOpen,
    timersPopoverOpen,
    setWrappedModalOpen,
    setLyricsOpen,
    isPlaying,
    isTransitioning,
    sleepTimerEndsAt,
    sleepEndOfTrack,
    focusTimerEndsAt,
    focusModeLabel,
    jamConnected,
    jamRoom,
    setRightPanel,
    themePreset,
    setThemePreset,
    reduceMotion,
    setReduceMotion,
    clickMixStyle,
    setClickMixStyle,
    clickMixHotDrop,
    setClickMixHotDrop,
    spatial8D,
    updateDsp,
    setDspPopoverOpen,
    discordConnected,
    setSettingsModalOpen,
    setTiktokModalOpen,
    setMobileConnectOpen,
    language,
    setLanguage,
    updatePhase,
    availableVersion,
  } = useAuraStore(
    useShallow((s) => ({
      navIndex: s.navIndex,
      navHistoryLen: s.navHistory.length,
      searchQuery: s.searchQuery,
      setSearchQuery: s.setSearchQuery,
      performSearch: s.performSearch,
      navigateBack: s.navigateBack,
      navigateForward: s.navigateForward,
      navigateHome: s.navigateHome,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      setTimersPopoverOpen: s.setTimersPopoverOpen,
      timersPopoverOpen: s.timersPopoverOpen,
      setWrappedModalOpen: s.setWrappedModalOpen,
      setLyricsOpen: s.setLyricsOpen,
      isPlaying: s.isPlaying,
      isTransitioning: s.isTransitioning,
      sleepTimerEndsAt: s.sleepTimerEndsAt,
      sleepEndOfTrack: s.sleepEndOfTrack,
      focusTimerEndsAt: s.focusTimerEndsAt,
      focusModeLabel: s.focusModeLabel,
      jamConnected: s.jamConnected,
      jamRoom: s.jamRoom,
      setRightPanel: s.setRightPanel,
      themePreset: s.themePreset,
      setThemePreset: s.setThemePreset,
      reduceMotion: s.reduceMotion,
      setReduceMotion: s.setReduceMotion,
      clickMixStyle: s.clickMixStyle,
      setClickMixStyle: s.setClickMixStyle,
      clickMixHotDrop: s.clickMixHotDrop,
      setClickMixHotDrop: s.setClickMixHotDrop,
      spatial8D: s.dsp.spatial8D,
      updateDsp: s.updateDsp,
      setDspPopoverOpen: s.setDspPopoverOpen,
      discordConnected: Boolean(s.discordStatus?.connected),
      setSettingsModalOpen: s.setSettingsModalOpen,
      setTiktokModalOpen: s.setTiktokModalOpen,
      setMobileConnectOpen: s.setMobileConnectOpen,
      language: s.language,
      setLanguage: s.setLanguage,
      updatePhase: s.updateStatus?.phase ?? 'idle',
      availableVersion: s.updateStatus?.availableVersion ?? null,
    }))
  );

  const [clockDate, setClockDate] = useState(() => new Date());
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [clickMixMenuOpen, setClickMixMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const clickMixMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const intervalMs = sleepTimerEndsAt || focusTimerEndsAt ? 1000 : 15000;
    const id = setInterval(() => setClockDate(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [sleepTimerEndsAt, focusTimerEndsAt]);

  useEffect(() => {
    if (!themeMenuOpen && !clickMixMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
      if (clickMixMenuRef.current && !clickMixMenuRef.current.contains(e.target as Node)) {
        setClickMixMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [themeMenuOpen, clickMixMenuOpen]);

  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [suggestionIndex, setSuggestionIndex] = useState(-1);
  const searchSource = useAuraStore((s) => s.searchSource);
  const suggested = useTrackSuggestions(suggestionsOpen ? searchQuery : '', searchSource);
  const showSuggestions = suggestionsOpen && (suggested.pending || suggested.tracks.length > 0);
  function playSuggestion(index: number) {
    const track = suggested.tracks[index];
    if (!track) return;
    setSuggestionsOpen(false);
    setSuggestionIndex(-1);
    useAuraStore.getState().playTrack(track, undefined, null);
  }

  const handleSubmit = (e: React.FormEvent) => {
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

  const formatCountdown = (targetMs: number) => {
    const diff = Math.max(0, Math.floor((targetMs - clockDate.getTime()) / 1000));
    const m = Math.floor(diff / 60);
    const s = diff % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const clockLabel = `${clockDate.getHours().toString().padStart(2, '0')}:${clockDate
    .getMinutes()
    .toString()
    .padStart(2, '0')}`;

  const presetList = Object.values(AURA_THEME_PRESETS);
  const normalizedTheme = normalizeAuraThemePreset(themePreset);
  const currentPresetMeta = AURA_THEME_PRESETS[normalizedTheme];

  return (
    <header className="w-full max-w-full h-11 px-3 bg-[#0E0E12]/92 border border-white/[0.06] rounded-2xl flex items-center justify-between gap-2.5 select-none shrink-0 z-30 relative">
      {/* Left: Studio Noir Brand + Back/Forward */}
      <div className="flex items-center gap-2 shrink-0 min-w-0">
        <button
          type="button"
          onClick={navigateHome}
          className="flex items-center gap-2 pr-1 group"
          title="AuraMix Studio Noir"
        >
          <span className="w-6 h-6 rounded-full bg-[#1C1C22] border border-white/12 flex items-center justify-center shadow">
            <Disc3
              className={`w-3.5 h-3.5 text-[var(--aura-accent)] ${
                isPlaying && !reduceMotion ? 'animate-spin' : ''
              }`}
              style={{ animationDuration: '6s' }}
            />
          </span>
          <span className="hidden sm:inline font-display font-bold text-xs sm:text-[13px] tracking-tight text-zinc-100 group-hover:text-white transition">
            AuraMix
          </span>
        </button>

        <div className="hidden sm:flex items-center gap-1">
          <button
            onClick={navigateBack}
            disabled={navIndex <= 0}
            title={tx(language, 'Quay lại', 'Go Back')}
            className="w-7 h-7 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.06] disabled:opacity-25 flex items-center justify-center text-zinc-300 transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={navigateForward}
            disabled={navIndex >= navHistoryLen - 1}
            title={tx(language, 'Tiến tới', 'Go Forward')}
            className="w-7 h-7 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.06] disabled:opacity-25 flex items-center justify-center text-zinc-300 transition"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Center: Dynamic-Island Live Clock Pill (click opens Full-Screen Stage) + Universal Search */}
      <div className="flex items-center justify-center gap-2 flex-1 min-w-0 max-w-2xl">
        <button
          type="button"
          onClick={() => setLyricsOpen(true)}
          title={tx(language, 'Mở Sân Khấu Toàn Màn Hình', 'Open Full-Screen Immersive Stage')}
          data-testid="dynamic-island-clock-pill"
          className="hidden xl:inline-flex items-center gap-2 h-8 px-3 rounded-full bg-[#050507] hover:bg-[#15151A] border border-white/[0.09] shadow-inner transition shrink-0"
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isTransitioning
                ? 'bg-amber-400 animate-ping'
                : isPlaying
                  ? 'bg-emerald-400'
                  : 'bg-zinc-500'
            }`}
          />
          <span className="font-mono-dsp text-[11.5px] font-bold text-white tracking-wider">
            {clockLabel}
          </span>
          <AudioLines
            className={`w-3.5 h-3.5 ${
              isPlaying ? 'text-[var(--aura-accent)]' : 'text-zinc-500'
            }`}
          />
        </button>

        <form
          onSubmit={handleSubmit}
          className="relative flex-1 min-w-0 sm:min-w-[200px] md:min-w-[240px] max-w-md group"
        >
          <Search className="w-3.5 h-3.5 text-zinc-400 group-focus-within:text-white absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none transition" />
          <input
            id="auramix-global-search"
            type="text"
            role="combobox"
            autoComplete="off"
            aria-label={tx(language, 'Tìm bài hát', 'Search tracks')}
            aria-expanded={showSuggestions}
            aria-controls={showSuggestions ? 'search-track-suggestions' : undefined}
            aria-activedescendant={showSuggestions && suggested.tracks[suggestionIndex] ? `track-suggestion-${suggestionIndex}` : undefined}
            value={searchQuery}
            onFocus={() => setSuggestionsOpen(true)}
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
              'Tìm bài hát, TikTok hoặc dán link Spotify / YouTube...',
              'Search songs, TikTok, or paste Spotify / YouTube URL...'
            )}
            className="w-full h-8 pl-8.5 pr-3 lg:pr-16 rounded-full bg-[#17171C] hover:bg-[#1E1E24] focus:bg-[#222229] text-xs text-white placeholder-zinc-500 border border-white/[0.06] focus:border-white/20 outline-none transition"
          />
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
          {showSuggestions && (
            <div className="absolute inset-x-0 top-full z-[80] mt-2 overflow-hidden rounded-2xl border border-white/12 bg-[#17171e] p-1.5 shadow-2xl">
              <div className="px-2 py-1 text-[11px] font-semibold text-zinc-400" role="status">
                {suggested.pending ? tx(language, 'Đang tìm gợi ý…', 'Finding suggestions…') : tx(language, 'Bài hát gợi ý', 'Suggested tracks')}
              </div>
              <div id="search-track-suggestions" role="listbox" aria-label={tx(language, 'Bài hát gợi ý', 'Suggested tracks')}>
                {suggested.tracks.map((track, index) => (
                  <div id={`track-suggestion-${index}`} role="option" aria-selected={index === suggestionIndex}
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
      </div>

      {/* Right: Compact Studio Pills (never squeezes Center Search Bar at 1280px/1440px!) */}
      <div className="flex items-center gap-1 justify-end shrink-0 min-w-0">
        {jamConnected && jamRoom && (
          <button
            onClick={() => setRightPanel('jam')}
            title={`Jam Room • ${jamRoom.peers.length}`}
            className="hidden md:inline-flex items-center gap-1 h-7 px-2 rounded-full bg-white/[0.07] border border-white/12 text-[var(--aura-accent)] text-[11px] font-semibold transition"
          >
            <Radio className="w-3 h-3 animate-pulse" />
            <span>{jamRoom.peers.length}</span>
          </button>
        )}

        {/* 1-Click Bilingual Switcher (Tiếng Việt / English) */}
        <button
          type="button"
          data-testid="topbar-lang-toggle-btn"
          onClick={() => setLanguage(language === 'vi' ? 'en' : 'vi')}
          title={tx(
            language,
            'Đổi ngôn ngữ sang Tiếng Anh (English)',
            'Switch language to Tiếng Việt (Vietnamese)'
          )}
          className="inline-flex items-center justify-center h-7 px-2 rounded-full bg-[#17171C] hover:bg-[#23232A] border border-white/[0.1] text-[10.5px] font-extrabold tracking-wide text-[var(--aura-accent)] transition cursor-pointer"
        >
          <span>{language === 'vi' ? 'VI' : 'EN'}</span>
        </button>

        {/* iOS & Android Mobile QR Connect Trigger */}
        <button
          type="button"
          data-testid="topbar-mobile-connect-btn"
          onClick={() => setMobileConnectOpen(true)}
          title={tx(
            language,
            'Kết nối & cài đặt trên điện thoại iOS / Android (Quét mã QR Wi-Fi)',
            'Connect & install on iOS / Android phone (Wi-Fi QR Code)'
          )}
          className="hidden sm:inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#17171C] hover:bg-[#23232A] border border-white/[0.08] text-emerald-300 transition cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5" />
        </button>

        {/* 1-Click TikTok Music & Downloader Trigger */}
        <button
          type="button"
          data-testid="topbar-tiktok-btn"
          onClick={() => setTiktokModalOpen(true)}
          title={tx(
            language,
            'Nghe & Tải Nhạc / Video TikTok (TikTok Studio)',
            'Stream & Download TikTok Audio / HD Video (TikTok Studio)'
          )}
          className="hidden sm:inline-flex items-center gap-1 h-7 px-2 rounded-full bg-gradient-to-r from-cyan-500/15 via-[#17171C] to-pink-500/15 hover:from-cyan-500/25 hover:to-pink-500/25 border border-pink-400/30 text-[11px] font-bold text-white transition"
        >
          <Music2 className="w-3 h-3 text-pink-300" />
          <span className="hidden 2xl:inline">TikTok</span>
        </button>

        {/* 1-Click 8D Spatial Audio Toggle + Playback FX & Discord RPC Studio Trigger */}
        <button
          type="button"
          data-testid="topbar-8d-toggle-btn"
          onClick={() => updateDsp({ spatial8D: !spatial8D })}
          title={tx(
            language,
            'Bật/Tắt Âm thanh vòm xoay 8D (Chuột phải để chỉnh tốc độ & chiều xoay)',
            'Toggle 8D Rotating Spatial Audio (Right-click for speed & direction)'
          )}
          onContextMenu={(e) => {
            e.preventDefault();
            setDspPopoverOpen(true);
          }}
          className={`inline-flex items-center gap-1 h-7 px-2 rounded-full border text-[11px] font-bold transition ${
            spatial8D
              ? 'bg-white text-black border-white shadow'
              : 'bg-[#17171C] hover:bg-[#23232A] border-white/[0.08] text-zinc-300'
          }`}
        >
          <Headphones className="w-3 h-3" />
          <span>8D</span>
        </button>

        <button
          type="button"
          data-testid="topbar-fx-discord-btn"
          onClick={() => setDspPopoverOpen(true)}
          title={tx(
            language,
            'Mở Equalizer, 8D Audio, Reverb, Delay & Discord Rich Presence',
            'Open Equalizer, 8D Audio, Reverb, Delay & Discord Rich Presence'
          )}
          className="hidden sm:inline-flex items-center gap-1.5 h-7 px-2 rounded-full bg-[#17171C] hover:bg-[#23232A] border border-white/[0.08] text-[11px] font-semibold text-zinc-200 transition"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              discordConnected ? 'bg-emerald-400' : 'bg-indigo-400'
            }`}
          />
          <span>FX</span>
        </button>

        {/* Live On-Click DJ Mix Mode Selector */}
        <div ref={clickMixMenuRef} className="relative hidden md:block">
          <button
            type="button"
            onClick={() => setClickMixMenuOpen((v) => !v)}
            title={tx(
              language,
              'Chế độ Mix DJ tức thì khi bấm chọn bài nhạc',
              'Configure Instant On-Click Live DJ Mix when selecting any song'
            )}
            data-testid="click-mix-menu-btn"
            className={`inline-flex items-center gap-1 h-7 px-2 rounded-full border text-[11px] font-semibold transition ${
              clickMixStyle !== 'off'
                ? 'bg-[#1D1C18] hover:bg-[#282620] border-[var(--aura-accent)]/40 text-white'
                : 'bg-[#17171C] hover:bg-[#23232A] border-white/[0.08] text-zinc-400'
            }`}
          >
            <Zap
              className={`w-3 h-3 ${
                clickMixStyle !== 'off' ? 'text-[var(--aura-accent)] fill-current' : 'text-zinc-500'
              }`}
            />
            <span className="hidden 2xl:inline">
              Mix:{' '}
              {clickMixStyle === 'auto'
                ? tx(language, 'Tự động', 'Auto')
                : clickMixStyle === 'silk'
                  ? 'Silk'
                  : clickMixStyle === 'club'
                    ? 'Club'
                    : clickMixStyle === 'dub'
                      ? 'Dub'
                      : clickMixStyle === 'vinyl'
                        ? 'Vinyl'
                        : tx(language, 'Tắt', 'Off')}
            </span>
            {clickMixHotDrop && clickMixStyle !== 'off' && (
              <Flame className="w-3 h-3 text-amber-400 shrink-0" />
            )}
          </button>

          {clickMixMenuOpen && (
            <div className="absolute right-0 top-9 w-80 aura-glass-strong rounded-2xl p-2.5 z-50 space-y-1">
              <div className="px-2 py-1 flex items-center justify-between">
                <span className="text-[10px] font-mono-dsp uppercase tracking-wider text-zinc-400">
                  {tx(language, 'Phối DJ Tức Thì Khi Chọn Bài', 'On-Click Live DJ Mix')}
                </span>
                <Zap className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
              </div>

              {(
                [
                  {
                    id: 'auto',
                    name: tx(language, 'Smart Alchemy (Tự động)', 'Smart Alchemy (Auto)'),
                    desc: tx(
                      language,
                      'Tự chọn kiểu mix chuẩn khóa nhạc & BPM (2.8–4.0s)',
                      'Auto-picks harmonic key & BPM transition recipe (2.8–4.0s)'
                    ),
                  },
                  {
                    id: 'silk',
                    name: 'Silk Quick-Blend (2.6s)',
                    desc: tx(
                      language,
                      'Hòa âm lụa siêu nhanh, mượt không trễ nhịp',
                      'Ultra-smooth equal-power silk blend with zero lag'
                    ),
                  },
                  {
                    id: 'club',
                    name: 'Club Bass Swap (4.2s)',
                    desc: tx(
                      language,
                      'Đảo dải trầm <=110Hz chuyên nghiệp như bàn DJ',
                      'Clean <=110Hz sub-bass DJ swap between decks'
                    ),
                  },
                  {
                    id: 'dub',
                    name: 'Echo Dub Throw (3.2s)',
                    desc: tx(
                      language,
                      'Vang vọng stereo ping-pong bài cũ sang bài mới',
                      'Stereo ping-pong dub echo tail into incoming track'
                    ),
                  },
                  {
                    id: 'vinyl',
                    name: 'Vinyl Brake Drop (2.1s)',
                    desc: tx(
                      language,
                      'Hãm đĩa than bài đang nghe rồi thả thẳng bài mới',
                      'Turntable brake spin-down into crisp incoming drop'
                    ),
                  },
                  {
                    id: 'off',
                    name: tx(language, 'Chuyển Tức Thì (Tắt Mix Khi Ấn)', 'Instant Cut (Disable Click-Mix)'),
                    desc: tx(
                      language,
                      'Chuyển bài tức thì truyền thống (không trộn 2 bài)',
                      'Classic immediate track switch without crossfading'
                    ),
                  },
                ] as Array<{ id: ClickMixStyle; name: string; desc: string }>
              ).map((item) => {
                const active = clickMixStyle === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`click-mix-option-${item.id}`}
                    onClick={() => {
                      setClickMixStyle(item.id);
                      setClickMixMenuOpen(false);
                    }}
                    className={`w-full p-2 rounded-xl flex items-center justify-between gap-2 text-left border transition ${
                      active
                        ? 'bg-white/[0.1] border-white/20 text-white'
                        : 'border-transparent hover:bg-white/[0.05] text-zinc-300'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{item.name}</div>
                      <div className="text-[10px] text-zinc-400 truncate">{item.desc}</div>
                    </div>
                    {active && <Check className="w-3.5 h-3.5 text-[var(--aura-accent)] shrink-0" />}
                  </button>
                );
              })}

              <div className="pt-1.5 mt-1 border-t border-white/10">
                <label className="px-2 py-1.5 rounded-lg hover:bg-white/[0.05] flex items-center justify-between gap-2 cursor-pointer text-xs text-zinc-200">
                  <span className="inline-flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {tx(
                        language,
                        'Hot Drop (+18% vào thẳng cao trào)',
                        'Hot Drop (+18% straight into chorus/drop)'
                      )}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={clickMixHotDrop}
                    onChange={(e) => setClickMixHotDrop(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-[var(--aura-accent)] cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setLyricsOpen(true)}
          title={tx(
            language,
            'Mở Sân Khấu Đĩa Than & Lời Nhạc Toàn Màn Hình',
            'Launch Full-Screen Cover-Flow & Dual-Avatar Vinyl Stage'
          )}
          data-testid="open-fullscreen-stage-btn"
          className="hidden sm:inline-flex items-center justify-center gap-1.5 h-7 w-7 2xl:w-auto 2xl:px-2.5 rounded-full bg-[#1C1C22] hover:bg-[#272730] border border-white/[0.1] text-[11px] font-semibold text-white transition"
        >
          <Maximize2 className="w-3 h-3 text-[var(--aura-accent)]" />
          <span className="hidden 2xl:inline">{tx(language, 'Sân khấu', 'Full Stage')}</span>
        </button>

        {/* Studio Noir Theme Presets */}
        <div ref={themeMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setThemeMenuOpen((v) => !v)}
            title={`${tx(language, 'Giao diện', 'Theme')}: ${currentPresetMeta.name}`}
            data-testid="theme-switcher-btn"
            className="inline-flex items-center justify-center gap-1.5 h-7 w-7 2xl:w-auto 2xl:px-2.5 rounded-full bg-[#17171C] hover:bg-[#23232A] border border-white/[0.08] text-[11px] font-medium text-zinc-200 transition"
          >
            <span
              className="w-3 h-3 rounded-full border border-white/30 shrink-0"
              style={{ background: currentPresetMeta.swatch }}
            />
            <span className="hidden 2xl:inline font-semibold">{currentPresetMeta.name}</span>
          </button>

          {themeMenuOpen && (
            <div className="absolute right-0 top-9 w-72 aura-glass-strong rounded-2xl p-2.5 z-50 space-y-1">
              <div className="px-2 py-1 flex items-center justify-between">
                <span className="text-[10px] font-mono-dsp uppercase tracking-wider text-zinc-400">
                  {tx(language, 'Chủ Đề Studio Noir', 'Studio Noir Themes')}
                </span>
                <Sparkles className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
              </div>

              {presetList.map((p) => {
                const active = normalizedTheme === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`theme-preset-${p.id}`}
                    onClick={() => {
                      setThemePreset(p.id as AuraThemePreset);
                      setThemeMenuOpen(false);
                    }}
                    className={`w-full p-2 rounded-xl flex items-center gap-2.5 text-left border transition ${
                      active
                        ? 'bg-white/[0.09] border-white/20 text-white'
                        : 'border-transparent hover:bg-white/[0.05] text-zinc-300'
                    }`}
                  >
                    <span
                      className="w-6 h-6 rounded-lg border border-white/25 shrink-0 shadow"
                      style={{ background: p.swatch }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white truncate">{p.name}</div>
                      <div className="text-[10px] text-zinc-400 truncate">{p.tagline}</div>
                    </div>
                    {active && <Check className="w-3.5 h-3.5 text-[var(--aura-accent)] shrink-0" />}
                  </button>
                );
              })}

              <div className="pt-1.5 mt-1 border-t border-white/10">
                <label className="px-2 py-1.5 rounded-lg hover:bg-white/[0.05] flex items-center justify-between gap-2 cursor-pointer text-xs text-zinc-300">
                  <span>{tx(language, 'Giảm chuyển động (Tiết kiệm pin)', 'Reduce Motion (Battery Saver)')}</span>
                  <input
                    type="checkbox"
                    checked={reduceMotion}
                    onChange={(e) => setReduceMotion(e.target.checked)}
                    className="w-3.5 h-3.5 rounded accent-[var(--aura-accent)] cursor-pointer"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <button
          onClick={() => setTimersPopoverOpen(!timersPopoverOpen)}
          title={tx(language, 'Hẹn giờ ngủ & Pomodoro', 'Focus & Sleep Timers')}
          className={`hidden sm:inline-flex items-center justify-center gap-1 h-7 px-2 rounded-full text-[10.5px] font-medium border transition ${
            sleepTimerEndsAt || sleepEndOfTrack || focusTimerEndsAt
              ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
              : 'w-7 px-0 bg-[#17171C] hover:bg-[#23232A] border-white/[0.08] text-zinc-300'
          }`}
        >
          <Clock className="w-3 h-3 shrink-0" />
          {focusTimerEndsAt ? (
            <span className="font-mono-dsp">{formatCountdown(focusTimerEndsAt)}</span>
          ) : sleepTimerEndsAt ? (
            <span className="font-mono-dsp">{formatCountdown(sleepTimerEndsAt)}</span>
          ) : sleepEndOfTrack ? (
            <span>1x</span>
          ) : null}
        </button>

        <button
          onClick={() => setWrappedModalOpen(true)}
          title={tx(language, 'Thống kê nghe nhạc Wrapped', 'Your Local Wrapped Stats')}
          className="hidden md:inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#17171C] hover:bg-[#23232A] border border-white/[0.08] text-zinc-200 transition"
        >
          <BarChart3 className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
        </button>

        <button
          type="button"
          data-testid="topbar-settings-update-btn"
          onClick={() => setSettingsModalOpen(true, 'updater')}
          title={tx(
            language,
            'Cài đặt, Tiện ích, Sao lưu & Tự động cập nhật',
            'Settings, Smart Plugins, Backup & Auto-Update'
          )}
          className={`inline-flex items-center gap-1.5 h-7 px-2 sm:px-2.5 rounded-full border text-[11px] font-semibold transition relative ${
            updatePhase === 'downloaded'
              ? 'bg-emerald-400 text-black border-emerald-300 shadow'
              : updatePhase === 'available' || updatePhase === 'downloading'
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-[#17171C] hover:bg-[#23232A] border-white/[0.08] text-zinc-200'
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          {updatePhase === 'downloaded' ? (
            <span className="hidden sm:inline">
              {tx(language, `Cài v${availableVersion}`, `Restart v${availableVersion}`)}
            </span>
          ) : updatePhase === 'available' || updatePhase === 'downloading' ? (
            <span className="hidden sm:inline">{tx(language, 'Cập nhật', 'Update')}</span>
          ) : null}
        </button>
        <AccountButton />
      </div>
    </header>
  );
});
