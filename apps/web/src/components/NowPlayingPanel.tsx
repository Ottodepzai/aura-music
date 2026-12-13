import type { Track } from '@auramix/shared';
import { Disc3, ExternalLink, FastForward, ListMusic, Play, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { fetchRelatedTracks, youtubeWideCover } from '../utils/relatedTracks';
import { CamelotPill, SourceBadge } from './CamelotPill';
import { SaveTrackButton } from './SaveTrackToPlaylist';

export function NowPlayingPanel() {
  const track = useAuraStore((s) => s.currentTrack);
  const next = useAuraStore((s) => s.queue[0]);
  const language = useAuraStore((s) => s.language);
  const close = useAuraStore((s) => s.closeRightPanel);
  const [related, setRelated] = useState<{ streamId: string; tracks: Track[] } | null>(null);
  const t = (vi: string, en: string) => tx(language, vi, en);

  const { streamId, title, artist, source } = track ?? {};
  useEffect(() => {
    if (!streamId || !title || source === 'local' || source === 'demo') return;
    const request = new AbortController();
    void fetchRelatedTracks({ streamId, title, artist: artist ?? '' }, AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]))
      .then((tracks) => { if (!request.signal.aborted) setRelated({ streamId, tracks }); })
      .catch(() => { if (!request.signal.aborted) setRelated({ streamId, tracks: [] }); });
    return () => request.abort();
  }, [streamId, title, artist, source]);

  const suggestions = related?.streamId === track?.streamId ? related?.tracks.slice(0, 4) : undefined;
  const sourceUrl = track?.externalUrl && /^https:\/\//i.test(track.externalUrl) ? track.externalUrl : null;

  return (
    <aside aria-label={t('Đang phát', 'Now playing')} data-testid="now-playing-panel"
      className="flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-white/8 bg-[#151517]">
      <header className="flex items-center justify-between border-b border-white/8 px-4 py-3">
        <h2 className="font-display text-sm font-bold text-white">{t('Đang phát', 'Now playing')}</h2>
        <button type="button" onClick={close} aria-label={t('Đóng bảng đang phát', 'Close now playing')}
          className="grid size-8 place-items-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"><X size={17} aria-hidden /></button>
      </header>
      {!track ? <p className="px-4 py-5 text-sm text-zinc-400">{t('Chọn một bài hát để bắt đầu.', 'Choose a track to start.')}</p> : (
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-24 pt-3 md:pb-5">
          <div>
            <div className="grid aspect-square w-full place-items-center overflow-hidden rounded-lg bg-[#242427] text-zinc-500">
              {track.coverUrl ? <img src={track.coverUrl} alt="" decoding="async" className="size-full object-cover" /> : <Disc3 size={52} aria-hidden />}
            </div>
            <div className="mt-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-words font-display text-lg leading-tight font-bold text-white">{track.title}</h3>
                <p className="mt-1 text-sm text-zinc-400">{track.artist}</p>
              </div>
              <SaveTrackButton track={track} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
              <SourceBadge source={track.source} />
              <span>{track.bpm} BPM</span>
              <CamelotPill camelotKey={track.camelotKey} compact />
              {sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer"
                className="ml-auto inline-flex items-center gap-1 rounded px-1 py-1 text-zinc-300 hover:text-white">
                {t('Mở nguồn', 'Open source')}<ExternalLink size={12} aria-hidden />
              </a>}
            </div>
          </div>
          {suggestions && suggestions.length > 0 && (
            <section aria-labelledby="now-playing-related">
              <h3 id="now-playing-related" className="mb-2 text-sm font-bold">{t('Bài hát liên quan', 'Related tracks')}</h3>
              <ul className="grid grid-cols-2 gap-2">
                {suggestions.map((item, index) => (
                  <li key={item.streamId} className="group relative min-w-0">
                    <button type="button" onClick={() => useAuraStore.getState().playTrack(item, suggestions.slice(index + 1), null)}
                      className="block w-full rounded-lg text-left focus-visible:outline focus-visible:outline-teal-200">
                      <span className="relative block aspect-video overflow-hidden rounded-lg bg-[#242427]">
                        <img src={youtubeWideCover(item)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                        <Play size={14} className="absolute bottom-1.5 right-1.5 text-white drop-shadow-lg opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
                      </span>
                      <span className="mt-1 block truncate text-xs font-semibold">{item.title}</span>
                      <span className="block truncate text-[11px] text-zinc-400">{item.artist}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => useAuraStore.getState().playTrackNext(item)}
                      title={t('Phát tiếp theo', 'Play next')}
                      aria-label={t(`Phát tiếp theo: ${item.title}`, `Play next: ${item.title}`)}
                      className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-md bg-black/75 text-zinc-200 opacity-0 transition hover:bg-black hover:text-white group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <FastForward size={12} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="rounded-lg bg-white/5 p-3" aria-labelledby="now-playing-next">
            <div className="flex items-center justify-between gap-2">
              <h3 id="now-playing-next" className="text-sm font-bold">{t('Bài tiếp theo', 'Next up')}</h3>
              <button type="button" onClick={() => useAuraStore.getState().setRightPanel('queue')}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-zinc-300 hover:bg-white/10">
                <ListMusic size={14} aria-hidden />{t('Mở hàng chờ', 'Open queue')}
              </button>
            </div>
            {next ? <div className="mt-2 flex min-w-0 items-center gap-2">
              {next.coverUrl && <img src={next.coverUrl} alt="" loading="lazy" className="size-9 shrink-0 rounded object-cover" />}
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold">{next.title}</p>
                <p className="truncate text-[11px] text-zinc-400">{next.artist}</p>
              </div>
            </div> : <p className="mt-1 text-xs text-zinc-400">{t('Hàng chờ đang trống.', 'The queue is empty.')}</p>}
          </section>
        </div>
      )}
    </aside>
  );
}
