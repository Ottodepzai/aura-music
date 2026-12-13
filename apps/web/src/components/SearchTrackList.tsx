import type { Track } from '@auramix/shared';
import { ArrowDownToLine, ArrowUpDown, Download, Ellipsis, FastForward, FolderPlus, Heart, ListPlus, Play } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { prefetchTrackStreams } from '../utils/prefetch';
import { CamelotPill, formatDuration, SourceBadge } from './CamelotPill';

interface TrackMenu {
  track: Track;
  trigger: HTMLButtonElement;
  x: number;
  y: number;
}

export function SearchTrackList({ tracks, limit, onSaveTrackOffline, renderTrackDetail }: {
  tracks: Track[];
  limit?: number;
  onSaveTrackOffline: (track: Track) => void;
  renderTrackDetail?: (track: Track) => ReactNode;
}) {
  const language = useAuraStore((s) => s.language);
  const favoriteKeys = useAuraStore((s) => s.favoriteKeySet);
  const [menu, setMenu] = useState<TrackMenu | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const menuId = useId();
  const t = (vi: string, en: string) => tx(language, vi, en);

  useEffect(() => () => clearTimeout(prefetchTimer.current), []);

  useLayoutEffect(() => {
    const panel = menuRef.current;
    if (!menu || !panel) return;
    const gutter = 8;
    panel.style.left = `${Math.max(gutter, Math.min(menu.x, window.innerWidth - panel.offsetWidth - gutter))}px`;
    panel.style.top = `${Math.max(gutter, Math.min(menu.y, window.innerHeight - panel.offsetHeight - gutter))}px`;
    panel.querySelector('button')?.focus({ preventScroll: true });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    function dismissOutside(event: Event) {
      if (event.target instanceof Node && (menuRef.current?.contains(event.target) || menu?.trigger.contains(event.target))) return;
      setMenu(null);
    }
    const dismiss = () => setMenu(null);
    document.addEventListener('pointerdown', dismissOutside);
    window.addEventListener('scroll', dismissOutside, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      window.removeEventListener('scroll', dismissOutside, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [menu]);

  function closeMenu() {
    setMenu(null);
    menu?.trigger.focus({ preventScroll: true });
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      event.stopPropagation();
      closeMenu();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    const active = items.indexOf(document.activeElement as HTMLButtonElement);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : (active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[index]?.focus();
  }

  function renderMenu({ track }: TrackMenu) {
    const favorite = favoriteKeys.has(track.id) || favoriteKeys.has(track.streamId);
    const actions = [
      { icon: FastForward, label: t('Phát tiếp theo', 'Play next'), run: () => useAuraStore.getState().playTrackNext(track) },
      { icon: ListPlus, label: t('Thêm vào cuối hàng chờ', 'Add to queue'), run: () => useAuraStore.getState().enqueueTrack(track) },
      { icon: Heart, label: favorite ? t('Bỏ yêu thích', 'Remove from favorites') : t('Thêm vào yêu thích', 'Add to favorites'),
        run: () => void useAuraStore.getState().toggleFavorite(track) },
      { icon: FolderPlus, label: t('Lưu vào playlist', 'Save to playlist'), run: () => useAuraStore.getState().setSavePlaylistTrack(track) },
      { icon: Download, label: t('Lưu kho ngoại tuyến', 'Save to offline vault'), run: () => onSaveTrackOffline(track) },
      { icon: ArrowDownToLine, label: t('Tải tệp nhạc về máy', 'Download audio'), run: () => void useAuraStore.getState().downloadTrackToComputer(track) },
      { icon: ArrowUpDown, label: t('Đổi nguồn âm thanh', 'Change audio source'), run: () => useAuraStore.getState().setSwapTargetTrack(track) },
    ];
    return createPortal(
      <div ref={menuRef} role="menu" id={menuId} aria-label={track.title} onKeyDown={onMenuKey}
        className="fixed z-[90] max-h-[calc(100dvh-1rem)] w-60 max-w-[calc(100vw-1rem)] overflow-auto rounded-xl border border-white/15 bg-[#202027] p-1 text-zinc-200 shadow-2xl">
        <div className="space-y-1 border-b border-white/10 px-2.5 py-2">
          <p className="truncate text-xs font-semibold text-white" title={track.title}>{track.title}</p>
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            {track.bpm} BPM <CamelotPill camelotKey={track.camelotKey} compact />
          </div>
        </div>
        {actions.map(({ icon: Icon, label, run }) => (
          <button key={label} role="menuitem" tabIndex={-1} type="button" onClick={() => { closeMenu(); run(); }}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs outline-none hover:bg-white/10 focus:bg-white/10">
            <Icon size={15} aria-hidden />{label}
          </button>
        ))}
      </div>, document.body
    );
  }

  return (
    <>
      <ul className="space-y-0.5">
        {(limit !== undefined ? tracks.slice(0, limit) : tracks).map((track, index) => (
          <li key={`${track.id}-${index}`}
            onMouseEnter={() => {
              clearTimeout(prefetchTimer.current);
              prefetchTimer.current = setTimeout(() => prefetchTrackStreams([track]), 180);
            }}
            onMouseLeave={() => clearTimeout(prefetchTimer.current)}
            onContextMenu={(event) => {
              const trigger = event.currentTarget.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
              if (!trigger) return;
              event.preventDefault();
              clearTimeout(prefetchTimer.current);
              const rect = trigger.getBoundingClientRect();
              setMenu({ track, trigger, x: event.clientX || rect.left, y: event.clientY || rect.bottom });
            }}
            className="group flex min-w-0 items-center gap-2 rounded-xl py-0.5 pr-2 hover:bg-white/6 focus-within:bg-white/6">
            <button type="button" onClick={() => useAuraStore.getState().playTrack(track, tracks.slice(index + 1), null)}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-1.5 text-left focus-visible:outline focus-visible:outline-teal-200">
              <span className="relative size-10 shrink-0 overflow-hidden rounded-lg bg-[#1D1D24] sm:size-11">
                <img src={track.coverUrl} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                <span className="absolute inset-0 grid place-items-center bg-black/55 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  <Play size={15} fill="currentColor" className="text-white" aria-hidden />
                </span>
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-white">{track.title}</span>
                <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-zinc-400">
                  <SourceBadge source={track.source} />
                  {track.matchConfidence !== undefined && track.matchConfidence > 0 && (
                    <span className="hidden shrink-0 text-[10px] font-semibold text-[var(--aura-accent)] sm:inline">{track.matchConfidence}% match</span>
                  )}
                  <span className="truncate">{track.artist} · {track.album}</span>
                </span>
                {renderTrackDetail?.(track)}
              </span>
            </button>
            <span className="shrink-0 font-mono-dsp text-xs text-zinc-400">{formatDuration(track.duration)}</span>
            <button type="button" aria-label={t(`Tùy chọn cho ${track.title}`, `Options for ${track.title}`)}
              aria-haspopup="menu" aria-controls={menu?.track === track ? menuId : undefined}
              aria-expanded={menu?.track === track} className="grid size-9 shrink-0 place-items-center rounded-lg text-zinc-300 hover:bg-white/10 focus-visible:outline focus-visible:outline-teal-200"
              onClick={(event) => {
                const trigger = event.currentTarget;
                const rect = trigger.getBoundingClientRect();
                setMenu((current) => current?.trigger === trigger ? null : { track, trigger, x: rect.right - 240, y: rect.bottom + 4 });
              }}>
              <Ellipsis size={18} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {menu && renderMenu(menu)}
    </>
  );
}
