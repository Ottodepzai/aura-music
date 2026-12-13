import { normalizeMusicText, type HotMusicTrack, type MusicReleasePeriod, type MusicReleaseRegion, type MusicReleases, type Track } from '@auramix/shared';
import { Disc3, ExternalLink, Flame, Play, Radio, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { buildKnownTrackMap, findHistoryTrack } from '../utils/historyTracks';
import { tx } from '../utils/i18n';
import { musicAgeLabel } from '../utils/musicDates';
import { fetchRelatedTracks, hasYouTubeStream, youtubeWideCover } from '../utils/relatedTracks';
import { HomeCollectionCard } from './HomeCollectionCard';
import { HorizontalShelf } from './HorizontalShelf';

const radioColors = ['#93ded3', '#d9b4f2', '#f6c676', '#fac097', '#a8caf8', '#dda8c5'];
const radioTrackKey = (title: string) => normalizeMusicText(title)
  .replace(/\b(?:official music video|official audio|official mv|official video|official visualizer)\b/g, '').trim();
const radioArtist = (artist: string) => artist.replace(/\s+and \d+ more$/i, '').split(/\s+and\s+/i)
  .map((name) => name.replace(/\s+official$/i, '').trim()).join(' & ');

export function HomeMediaShelves() {
  const language = useAuraStore((s) => s.language);
  const playlists = useAuraStore((s) => s.playlists);
  const history = useAuraStore((s) => s.recentHistory);
  const fetchHistory = useAuraStore((s) => s.fetchRecentHistory);
  const [feed, setFeed] = useState<MusicReleases | null>(null);
  const [region, setRegion] = useState<MusicReleaseRegion>('vn');
  const [period, setPeriod] = useState<MusicReleasePeriod>('week');
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [radioLoading, setRadioLoading] = useState<string | null>(null);
  const radioRequest = useRef<AbortController | null>(null);
  const refreshFeed = useRef<(() => void) | null>(null);
  const t = (vi: string, en: string) => tx(language, vi, en);
  const releases = feed?.region === region && feed.period === period ? feed : null;
  const chartSource = region === 'vn' ? 'https://charts.youtube.com/charts/TopSongs/vn/weekly' : 'https://charts.youtube.com/charts/TopSongs/global/weekly';
  const viewFormat = new Intl.NumberFormat(language);

  function popularityBadge(track: HotMusicTrack): string {
    const popularity = track.popularity;
    if (popularity.kind === 'chart') return `#${popularity.rank} · ${popularity.frequency === 'daily'
      ? t('BXH ngày', 'Daily chart') : t('BXH tuần', 'Weekly chart')}`;
    return `${viewFormat.format(popularity.views)} ${t('lượt xem', 'views')}`;
  }

  useEffect(() => {
    void fetchHistory();
    return () => radioRequest.current?.abort();
  }, [fetchHistory]);

  useEffect(() => {
    const request = new AbortController();
    let inFlight = false;
    async function load(refresh = false) {
      if (request.signal.aborted || inFlight) return;
      inFlight = true;
      setRefreshing(true);
      try {
        const params = new URLSearchParams({ region, period, refresh: refresh ? '1' : '0' });
        const response = await fetch(`/api/trending/releases?${params}`, {
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]),
        });
        if (!response.ok) throw new Error('Could not load hot music');
        const data = await response.json() as MusicReleases;
        if (!request.signal.aborted) {
          setFeed(data);
          setFailed(false);
        }
      } catch {
        if (!request.signal.aborted) setFailed(true);
      } finally {
        inFlight = false;
        if (!request.signal.aborted) setRefreshing(false);
      }
    }
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    refreshFeed.current = () => void load(true);
    void load();
    const timer = setInterval(refreshIfVisible, 5 * 60_000);
    document.addEventListener('visibilitychange', refreshIfVisible);
    window.addEventListener('online', refreshIfVisible);
    return () => {
      request.abort();
      refreshFeed.current = null;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      window.removeEventListener('online', refreshIfVisible);
    };
  }, [region, period]);

  const favorites = useAuraStore((s) => s.favorites);
  const knownTracks = useMemo(() => buildKnownTrackMap(playlists, favorites), [playlists, favorites]);
  const recent = useMemo(() => history.filter((entry, index) =>
    history.findIndex((other) => other.trackId === entry.trackId) === index).slice(0, 16), [history]);
  const played = useMemo(() => ({
    titles: new Set(history.map((entry) => radioTrackKey(entry.title))),
    ids: new Set(history.map((entry) => findHistoryTrack(entry, knownTracks)?.streamId || entry.trackId)),
  }), [history, knownTracks]);
  const radioSeeds = useMemo(() => {
    const byArtist = new Map<string, HotMusicTrack>();
    for (const track of releases?.stations ?? []) {
      if (!hasYouTubeStream(track) || played.ids.has(track.streamId) || played.titles.has(radioTrackKey(track.title))) continue;
      const name = normalizeMusicText(radioArtist(track.artist));
      if (!name || name === 'unknown artist' || byArtist.has(name)) continue;
      byArtist.set(name, track);
      if (byArtist.size === 10) break;
    }
    return [...byArtist.values()];
  }, [played, releases]);

  async function playStation(seed: Track) {
    radioRequest.current?.abort();
    const request = new AbortController();
    radioRequest.current = request;
    setRadioLoading(seed.id);
    try {
      const tracks = await fetchRelatedTracks(seed, AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]), [...played.ids]);
      if (request.signal.aborted) return;
      const distinct = tracks.filter((track) => !played.ids.has(track.streamId) && !played.titles.has(radioTrackKey(track.title)));
      if (!distinct[0]) throw new Error('No new radio tracks');
      useAuraStore.getState().playTrack(distinct[0], distinct.slice(1), null);
    } catch {
      if (!request.signal.aborted) useAuraStore.getState().showToast(t('Chưa tải được radio. Vui lòng thử lại.', 'Could not load the radio. Try again.'));
    } finally {
      if (radioRequest.current === request) {
        radioRequest.current = null;
        if (!request.signal.aborted) setRadioLoading(null);
      }
    }
  }

  return (
    <>
      <section className="mt-7 border-t border-white/10 pt-5" aria-labelledby="home-hot-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="home-hot-heading" className="flex items-center gap-2 font-display text-xl font-bold text-white sm:text-2xl">
            <Flame size={21} className="text-orange-300" aria-hidden />{t('Nhạc đang hot', 'Hot music')}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label={t('Khu vực', 'Region')} className="flex gap-1 rounded-full bg-white/6 p-1">
              {([['vn', 'Việt Nam', 'Vietnam'], ['global', 'Thế giới', 'Global']] as const).map(([value, vi, en]) => (
                <button key={value} type="button" aria-pressed={region === value} onClick={() => { setFailed(false); setRegion(value); }}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${region === value ? 'bg-white text-black' : 'text-zinc-300 hover:bg-white/10'}`}>
                  {t(vi, en)}
                </button>
              ))}
            </div>
            <div role="group" aria-label={t('Thời gian đăng', 'Upload window')} className="flex gap-1 rounded-full bg-white/6 p-1">
              {([['week', '7 ngày', '7 days'], ['month', '30 ngày', '30 days']] as const).map(([value, vi, en]) => (
                <button key={value} type="button" aria-pressed={period === value} onClick={() => { setFailed(false); setPeriod(value); }}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${period === value ? 'bg-white text-black' : 'text-zinc-300 hover:bg-white/10'}`}>
                  {t(vi, en)}
                </button>
              ))}
            </div>
            <button type="button" title={t('Làm mới', 'Refresh')} aria-label={t('Làm mới danh sách nhạc hot', 'Refresh hot music')}
              disabled={refreshing} onClick={() => refreshFeed.current?.()}
              className="grid size-8 place-items-center rounded-full bg-white/6 text-zinc-300 hover:bg-white/14 disabled:opacity-50">
              <RefreshCw size={14} className={refreshing ? 'motion-safe:animate-spin' : ''} aria-hidden />
            </button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
          <a href={chartSource} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-300 hover:text-white">
            YouTube Charts <ExternalLink size={11} aria-hidden />
          </a>
          <span>{t('Top 25 hoặc có lượt xem cao so với thời gian đăng', 'Top 25 or high views for the time since upload')}</span>
          {releases && (
            <time dateTime={new Date(releases.checkedAt).toISOString()}>
              {t('Đã kiểm tra lúc', 'Checked at')} {new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(releases.checkedAt)}
            </time>
          )}
        </div>
        {!releases && !failed && <p role="status" className="mt-3 text-sm text-zinc-400">{t('Đang kiểm tra nhạc hot…', 'Checking hot music…')}</p>}
        {failed && <p role="status" className="mt-3 text-sm text-zinc-400">{t('Chưa làm mới được dữ liệu. Bấm Làm mới để thử lại.', 'Could not refresh. Select Refresh to try again.')}</p>}
        {releases && (!releases.videos.length || !releases.songs.length) && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-zinc-400">
            <span>{releases.videos.length ? t('Chưa đủ bài hát đạt mức phổ biến này.', 'No qualifying songs yet.')
              : releases.songs.length ? t('Chưa có MV đạt mức phổ biến này.', 'No qualifying music videos yet.')
                : t('Chưa có bài hoặc MV đủ hot trong khoảng đã chọn.', 'No qualifying songs or music videos in this window.')}</span>
            {period === 'week' && <button type="button" onClick={() => { setFailed(false); setPeriod('month'); }}
              className="rounded-full bg-white/8 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-white/14">{t('Xem 30 ngày', 'See 30 days')}</button>}
          </div>
        )}
      </section>
      {releases && releases.songs.length > 0 && (
        <HorizontalShelf key={region + period + 'songs'} expandable title={t('Bài hát hot mới ra', 'Hot new songs')} language={language} className="mt-5" testId="home-new-music">
          <ul className="home-card-rail">
            {releases.songs.map((track, index) => (
              <HomeCollectionCard key={track.streamId} title={track.title} signal={popularityBadge(track)} subtitle={`${track.artist} · ${musicAgeLabel(track.publishedAt, language)}`}
                cover={track.coverUrl} language={language} onPlay={() => useAuraStore.getState().playTrack(track, releases.songs.slice(index + 1), null)} />
            ))}
          </ul>
        </HorizontalShelf>
      )}
      {releases && releases.videos.length > 0 && (
        <HorizontalShelf key={region + period + 'videos'} expandable title={t('MV hot mới ra', 'Hot new music videos')} language={language} className="mt-7" testId="home-music-videos">
          <ul className="home-card-rail home-card-rail-wide">
            {releases.videos.map((track, index) => (
              <HomeCollectionCard key={track.streamId} title={track.title} signal={popularityBadge(track)} subtitle={`${track.artist} · ${musicAgeLabel(track.publishedAt, language)}`} cover={youtubeWideCover(track)} language={language} wide
                href={`https://www.youtube.com/watch?v=${track.streamId}`}
                onPlay={() => useAuraStore.getState().playTrack(track, releases.videos.slice(index + 1), null)} />
            ))}
          </ul>
        </HorizontalShelf>
      )}
      {recent.length > 0 && (
        <HorizontalShelf expandable title={t('Nghe gần đây', 'Recently played')} language={language} className="mt-7" testId="home-recents">
          <ul className="home-card-rail home-card-rail-wide">
            {recent.map((entry) => (
              <li key={entry.trackId} className="w-[min(68vw,16rem)] shrink-0 group-data-[expanded=true]/shelf:w-auto">
                <button type="button" className="group flex w-full min-w-0 items-center gap-2.5 rounded-lg bg-white/5 p-2 text-left hover:bg-white/10"
                  onClick={() => {
                  const state = useAuraStore.getState();
                  const track = findHistoryTrack(entry, knownTracks);
                  if (track) state.playTrack(track, [], null);
                  else void state.performSearch(`${entry.title} ${entry.artist}`.trim());
                }}>
                  <span className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-md bg-[#26262b] text-zinc-300">
                    {entry.coverUrl ? <img src={entry.coverUrl} alt="" className="size-full object-cover" loading="lazy" /> : <Disc3 size={18} aria-hidden />}
                    <Play size={15} className="absolute text-white opacity-0 drop-shadow-md group-hover:opacity-100" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold text-white">{entry.title}</span>
                    <span className="mt-0.5 block truncate text-[11px] text-zinc-400">{entry.artist} · {musicAgeLabel(entry.playedAt, language)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </HorizontalShelf>
      )}
      {radioSeeds.length > 0 && (
        <HorizontalShelf key={region + period + 'radio'} expandable title={t('Radio từ bảng xếp hạng', 'Chart radio')} language={language} className="mt-7" testId="home-radio-stations"
          actions={<button type="button" onClick={() => useAuraStore.getState().openRadio()}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/10"><Radio size={14} aria-hidden />{t('Tạo Radio', 'Build a radio')}</button>}>
          <ul className="home-card-rail">
            {radioSeeds.map((track, index) => {
              const artist = radioArtist(track.artist);
              const busy = radioLoading === track.id;
              return (
                <li key={track.id} className="w-[8.3rem] shrink-0 p-1.5 sm:w-[10.25rem] group-data-[expanded=true]/shelf:w-auto">
                  <button type="button" disabled={busy} onClick={() => void playStation(track)}
                    className="group block w-full rounded-lg text-left focus-visible:outline focus-visible:outline-teal-200">
                    <span style={{ backgroundColor: radioColors[index % radioColors.length] }}
                      className="relative grid aspect-square place-items-center overflow-hidden rounded-lg text-[#1a1a20]">
                      <Radio size={17} className="absolute right-2 top-2" aria-hidden />
                      <span className="absolute left-2 top-2 text-[10px] font-bold">{popularityBadge(track)}</span>
                      <img src={track.coverUrl} alt="" loading="lazy" className="aspect-square w-[54%] rounded-full border-2 border-white/70 object-cover motion-safe:transition-transform motion-safe:group-hover:scale-105" />
                      <span className="absolute bottom-2 left-2 right-2 truncate text-xs font-extrabold sm:text-sm">{artist} Radio</span>
                    </span>
                    <span className="mt-2 block truncate text-xs text-zinc-300">{busy ? t('Đang tạo radio…', 'Building radio…') : track.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </HorizontalShelf>
      )}
    </>
  );
}
