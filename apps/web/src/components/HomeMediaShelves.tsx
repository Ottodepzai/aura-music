import { normalizeMusicText, type MusicReleases, type Track } from '@auramix/shared';
import { Disc3, Loader2, Play, Radio } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { findHistoryTrack } from '../utils/historyTracks';
import { tx } from '../utils/i18n';
import { musicAgeLabel } from '../utils/musicDates';
import { fetchRelatedTracks, hasYouTubeStream, youtubeWideCover } from '../utils/relatedTracks';
import { HomeCollectionCard } from './HomeCollectionCard';
import { HorizontalShelf } from './HorizontalShelf';

const radioColors = ['#93ded3', '#d9b4f2', '#f6c676', '#fac097', '#a8caf8', '#dda8c5'];
const radioTrackKey = (title: string) => normalizeMusicText(title)
  .replace(/\b(?:official music video|official audio|official mv|official video|official visualizer)\b/g, '').trim();

export function HomeMediaShelves() {
  const language = useAuraStore((s) => s.language);
  const playlists = useAuraStore((s) => s.playlists);
  const history = useAuraStore((s) => s.recentHistory);
  const fetchHistory = useAuraStore((s) => s.fetchRecentHistory);
  const [releases, setReleases] = useState<MusicReleases | null>(null);
  const [videoAttempt, setVideoAttempt] = useState(0);
  const [radioLoading, setRadioLoading] = useState<string | null>(null);
  const radioRequest = useRef<AbortController | null>(null);
  const t = (vi: string, en: string) => tx(language, vi, en);

  useEffect(() => {
    void fetchHistory();
    return () => radioRequest.current?.abort();
  }, [fetchHistory]);

  useEffect(() => {
    const request = new AbortController();
    void fetch('/api/trending/releases', {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(14_000)]),
    }).then(async (response) => {
      if (!response.ok) throw new Error('Could not load music videos');
      const feed = await response.json() as MusicReleases;
      if (!request.signal.aborted) setReleases(feed);
    }).catch(() => { if (!request.signal.aborted) setReleases({ videos: [], songs: [] }); });
    return () => request.abort();
  }, [videoAttempt]);

  const knownTracks = useMemo(() => new Map(playlists.flatMap((playlist) =>
    playlist.tracks.map((track) => [track.id, track] as const))), [playlists]);
  const recent = useMemo(() => history.filter((entry, index) =>
    history.findIndex((other) => other.trackId === entry.trackId) === index).slice(0, 16), [history]);
  const played = useMemo(() => ({
    titles: new Set(history.map((entry) => radioTrackKey(entry.title))),
    ids: new Set(history.map((entry) => findHistoryTrack(entry, knownTracks)?.streamId || entry.trackId)),
  }), [history, knownTracks]);
  const radioSeeds = useMemo(() => {
    const byArtist = new Map<string, Track>();
    for (const track of releases?.songs ?? []) {
      if (!hasYouTubeStream(track) || played.ids.has(track.streamId) || played.titles.has(radioTrackKey(track.title))) continue;
      const name = normalizeMusicText(track.artist.replace(/\s+and \d+ more$/i, ''));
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
      {releases && releases.songs.length > 0 && (
        <HorizontalShelf expandable title={t('Nhạc mới tuần này', 'New music this week')} language={language} className="mt-7" testId="home-new-music">
          <ul className="home-card-rail">
            {releases.songs.map((track, index) => (
              <HomeCollectionCard key={track.streamId} title={track.title} subtitle={`${track.artist} · ${musicAgeLabel(track.publishedAt, language)}`}
                cover={track.coverUrl} language={language} onPlay={() => useAuraStore.getState().playTrack(track, releases.songs.slice(index + 1), null)} />
            ))}
          </ul>
        </HorizontalShelf>
      )}
      {releases && releases.videos.length > 0 ? (
        <HorizontalShelf expandable title={t('MV mới trong tuần', 'New music videos this week')} language={language} className="mt-7" testId="home-music-videos">
          <ul className="home-card-rail home-card-rail-wide">
            {releases.videos.map((track, index) => (
              <HomeCollectionCard key={track.streamId} title={track.title} subtitle={`${track.artist} · ${musicAgeLabel(track.publishedAt, language)}`} cover={youtubeWideCover(track)} language={language} wide
                href={`https://www.youtube.com/watch?v=${track.streamId}`}
                onPlay={() => useAuraStore.getState().playTrack(track, releases.videos.slice(index + 1), null)} />
            ))}
          </ul>
        </HorizontalShelf>
      ) : (
        <section className="mt-7" aria-labelledby="home-video-title">
          <h2 id="home-video-title" className="font-display text-lg font-bold sm:text-xl">{t('MV mới trong tuần', 'New music videos this week')}</h2>
          {releases === null
            ? <p role="status" className="mt-2 flex items-center gap-2 text-xs text-zinc-400"><Loader2 size={14} className="motion-safe:animate-spin" />{t('Đang tải MV…', 'Loading videos…')}</p>
            : <button type="button" className="mt-2 rounded-lg bg-white/8 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-white/12"
                onClick={() => { setReleases(null); setVideoAttempt((attempt) => attempt + 1); }}>{t('Tải lại MV', 'Reload videos')}</button>}
        </section>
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
        <HorizontalShelf expandable title={t('Radio gợi ý', 'Recommended radio')} language={language} className="mt-7" testId="home-radio-stations"
          actions={<button type="button" onClick={() => useAuraStore.getState().openRadio()}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/10"><Radio size={14} aria-hidden />{t('Tạo Radio', 'Build a radio')}</button>}>
          <ul className="home-card-rail">
            {radioSeeds.map((track, index) => {
              const artist = track.artist.replace(/\s+and \d+ more$/i, '');
              const busy = radioLoading === track.id;
              return (
                <li key={track.id} className="w-[8.3rem] shrink-0 p-1.5 sm:w-[10.25rem] group-data-[expanded=true]/shelf:w-auto">
                  <button type="button" disabled={busy} onClick={() => void playStation(track)}
                    className="group block w-full rounded-lg text-left focus-visible:outline focus-visible:outline-teal-200">
                    <span style={{ backgroundColor: radioColors[index % radioColors.length] }}
                      className="relative grid aspect-square place-items-center overflow-hidden rounded-lg text-[#1a1a20]">
                      <Radio size={17} className="absolute right-2 top-2" aria-hidden />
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
