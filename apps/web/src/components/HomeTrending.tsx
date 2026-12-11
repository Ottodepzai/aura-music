import type { CommunityPlaylistSummary, Playlist, TrendingCategory, TrendingFeedResponse } from '@auramix/shared';
import { AudioLines, Disc3, ExternalLink, LoaderCircle, Play, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { HorizontalShelf } from './HorizontalShelf';
import { SaveTrackButton } from './SaveTrackToPlaylist';

export function HomeTrending() {
  const language = useAuraStore((s) => s.language);
  const currentId = useAuraStore((s) => s.currentTrack?.streamId);
  const playing = useAuraStore((s) => s.isPlaying);
  const [category, setCategory] = useState<TrendingCategory>('vn');
  const [feeds, setFeeds] = useState<Partial<Record<TrendingCategory, TrendingFeedResponse>>>({});
  const [failed, setFailed] = useState<TrendingCategory | null>(null);
  const [retry, setRetry] = useState(0);
  const [importing, setImporting] = useState<string | null>(null);
  const importLock = useRef(false);
  const t = (vi: string, en: string) => tx(language, vi, en);
  const feed = feeds[category];
  const charts: Array<[TrendingCategory, string]> = [
    ['vn', t('Việt Nam', 'Vietnam')],
    ['global', t('Thế giới', 'Global')],
    ['tiktok', 'TikTok'],
    ['youtube', 'YouTube'],
    ['remix', 'Remix & DJ'],
    ['chill', 'Lo-fi & Chill'],
  ];

  useEffect(() => {
    const request = new AbortController();
    setFailed(null);
    void fetch(`/api/trending?category=${category}`, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Trending feed unavailable');
        const data = await response.json() as TrendingFeedResponse;
        if (!request.signal.aborted) setFeeds((previous) => ({ ...previous, [category]: data }));
      })
      .catch(() => { if (!request.signal.aborted) setFailed(category); });
    return () => request.abort();
  }, [category, retry]);

  async function openCommunityPlaylist(entry: CommunityPlaylistSummary, playNow = false) {
    if (importLock.current) return;
    importLock.current = true;
    setImporting(entry.id);
    try {
      const result = await fetch('/api/trending/import-playlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlistId: entry.playlistId, title: entry.title, author: entry.author }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!result.ok) throw new Error('Playlist unavailable');
      const { playlist } = await result.json() as { playlist: Playlist };
      const state = useAuraStore.getState();
      useAuraStore.setState({
        playlists: [playlist, ...state.playlists.filter((saved) => saved.id !== playlist.id)],
      });
      if (playNow && playlist.tracks[0]) state.playTrack(playlist.tracks[0], playlist.tracks.slice(1), playlist.id);
      else state.selectPlaylist(playlist.id);
    } catch {
      useAuraStore.getState().showToast(t('Chưa tải được playlist. Vui lòng thử lại.', 'Could not load this playlist. Try again.'));
    } finally {
      importLock.current = false;
      setImporting(null);
    }
  }

  const source = feed?.source;
  const sourceLabel = source?.kind === 'chart'
    ? category === 'youtube' ? t('MV thịnh hành · YouTube Music Charts', 'Trending music videos · YouTube Music Charts')
      : t('Bảng xếp hạng tuần · YouTube Music Charts', 'Weekly chart · YouTube Music Charts')
    : category === 'tiktok' ? t('Gợi ý theo xu hướng TikTok trên YouTube', 'TikTok trend picks on YouTube')
      : t('Gợi ý từ YouTube', 'Suggestions from YouTube');

  return (
    <section data-testid="online-trending-section" className="mt-6 rounded-2xl border border-white/8 bg-[#14171a] px-3.5 py-4 sm:px-5 sm:py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="grid size-9 shrink-0 place-items-center rounded-xl bg-teal-200/10 text-teal-200"><AudioLines size={18} aria-hidden /></div>
          <h2 className="font-display text-xl leading-tight font-extrabold text-white sm:text-2xl">{t('Thịnh hành', 'Trending')}</h2>
        </div>
        {category === 'tiktok' && (
          <button type="button" onClick={() => useAuraStore.getState().setTiktokModalOpen(true)}
            className="rounded-full border border-white/12 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/10">
            {t('Dán link TikTok', 'Paste TikTok link')}
          </button>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t('Nguồn nhạc thịnh hành', 'Trending music sources')}>
        {charts.map(([id, name]) => (
          <button key={id} type="button" data-testid={`trending-tab-${id}`} aria-pressed={id === category}
            onClick={() => setCategory(id)}
            className={`rounded-full border px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${id === category
              ? 'border-teal-200/45 bg-teal-200 text-[#13231e]' : 'border-white/10 bg-white/4 text-zinc-300 hover:bg-white/10 hover:text-white'}`}>
            {name}
          </button>
        ))}
      </div>
      <div className="mt-3 min-h-5 text-xs text-zinc-400">
        {source?.kind === 'chart'
          ? <a className="inline-flex items-center gap-1 hover:text-teal-100" href={source.url} target="_blank" rel="noreferrer">
              {sourceLabel}<ExternalLink size={11} aria-hidden />
            </a>
          : feed && sourceLabel}
      </div>

      {!feed && failed !== category ? (
        <div role="status" className="flex min-h-40 items-center justify-center gap-2 text-sm text-zinc-300">
          <LoaderCircle size={16} className="motion-safe:animate-spin" /> {t('Đang tải nhạc thịnh hành…', 'Loading trending music…')}
        </div>
      ) : !feed || !feed.tracks.length ? (
        <div role="status" className="flex min-h-30 flex-wrap items-center justify-center gap-3 text-sm text-zinc-300">
          {t('Chưa tải được bài hát.', 'No tracks are available yet.')}
          <button type="button" className="inline-flex items-center gap-1.5 rounded-lg bg-white/8 px-2.5 py-1.5 hover:bg-white/13"
            onClick={() => setRetry((attempt) => attempt + 1)}><RefreshCw size={13} />{t('Thử lại', 'Retry')}</button>
        </div>
      ) : (
        <HorizontalShelf key={category} language={language} title={t('Bài hát', 'Tracks')} testId="trending-song-shelf"
          className="mt-3"
          actions={<button type="button" className="mr-0.5 rounded-full px-2.5 py-1.5 text-xs font-semibold text-teal-100 hover:bg-white/10"
            onClick={() => useAuraStore.getState().playTrack(feed.tracks[0]!, feed.tracks.slice(1), null)}>
            {t('Phát tất cả', 'Play all')}
          </button>}>
          <ol className="grid grid-flow-col auto-cols-[min(70vw,18rem)] grid-rows-2 gap-x-2 gap-y-1.5 sm:auto-cols-[clamp(15rem,27vw,20rem)] sm:grid-rows-3">
            {feed.tracks.map((track, index) => {
              const selected = currentId === track.streamId;
              return (
                <li key={track.streamId} className={`flex min-w-0 items-center rounded-xl pr-1 transition-colors ${selected ? 'bg-teal-200/10' : 'bg-white/3 hover:bg-white/7'}`}>
                  <button type="button" data-testid={`online-trending-card-${index}`}
                    className="flex min-w-0 flex-1 items-center gap-2 p-2 text-left"
                    onClick={() => useAuraStore.getState().playTrack(track, feed.tracks.slice(index + 1).concat(feed.tracks.slice(0, index)), null)}>
                    {track.chartRank !== undefined && (
                      <span className={`w-6 shrink-0 text-right text-xs font-semibold tabular-nums ${track.chartRank <= 3 ? 'text-amber-200' : 'text-zinc-400'}`}>
                        {track.chartRank}
                      </span>
                    )}
                    <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#20262b] text-zinc-400 sm:size-10">
                      {track.coverUrl ? <img src={track.coverUrl} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : <Disc3 size={18} />}
                      {selected && playing && <span className="absolute inset-0 grid place-items-center bg-black/55 text-teal-200"><AudioLines size={15} /></span>}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span title={track.title} className={`block truncate text-xs font-bold ${selected ? 'text-teal-100' : 'text-white'}`}>{track.title}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-zinc-400">
                        {track.artist === 'Unknown Artist' ? t('Chưa rõ nghệ sĩ', 'Unknown artist') : track.artist}
                      </span>
                    </span>
                  </button>
                  <SaveTrackButton track={track} />
                </li>
              );
            })}
          </ol>
        </HorizontalShelf>
      )}

      {feed && feed.communityPlaylists.length > 0 && (
        <HorizontalShelf key={`${category}-playlists`} language={language} title={t('Playlist nổi bật', 'Featured playlists')}
          className="mt-5" testId="trending-community-playlists">
          <ul className="flex gap-3">
            {feed.communityPlaylists.map((entry) => (
              <li key={entry.id} className="group relative w-32 shrink-0 rounded-xl bg-white/3 hover:bg-white/7 sm:w-36">
                <button type="button" onClick={() => void openCommunityPlaylist(entry)} disabled={importing !== null}
                  className="block w-full p-2 text-left disabled:opacity-70">
                  <div className="grid aspect-square w-full place-items-center overflow-hidden rounded-lg bg-[#232a2e] text-zinc-400">
                    {entry.coverUrls[0] ? <img src={entry.coverUrls[0]} alt="" loading="lazy" decoding="async"
                      className="size-full object-cover motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105" /> : <Disc3 size={34} />}
                  </div>
                  <span title={entry.title} className="mt-2 block truncate text-xs font-bold text-white">{entry.title}</span>
                  <span className="mt-0.5 block truncate text-[11px] text-zinc-400">{entry.statsLabel}</span>
                </button>
                <button type="button" aria-label={t(`Phát ${entry.title}`, `Play ${entry.title}`)}
                  onClick={() => void openCommunityPlaylist(entry, true)} disabled={importing !== null}
                  className="absolute right-3 top-3 grid size-7 place-items-center rounded-full bg-black/70 text-white hover:bg-teal-200 hover:text-black disabled:opacity-70">
                  {importing === entry.id ? <LoaderCircle size={13} className="motion-safe:animate-spin" /> : <Play size={12} fill="currentColor" />}
                </button>
              </li>
            ))}
          </ul>
        </HorizontalShelf>
      )}
    </section>
  );
}
