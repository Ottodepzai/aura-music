import type { Track, TrendingFeedResponse } from '@auramix/shared';
import { Loader2, Radio } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { findHistoryTrack } from '../utils/historyTracks';
import { tx } from '../utils/i18n';
import { fetchRelatedTracks, hasYouTubeStream, youtubeWideCover } from '../utils/relatedTracks';
import { HomeCollectionCard } from './HomeCollectionCard';
import { HorizontalShelf } from './HorizontalShelf';

export function HomeMediaShelves() {
  const language = useAuraStore((s) => s.language);
  const playlists = useAuraStore((s) => s.playlists);
  const history = useAuraStore((s) => s.recentHistory);
  const fetchHistory = useAuraStore((s) => s.fetchRecentHistory);
  const [videos, setVideos] = useState<Track[] | null>(null);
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
    void fetch('/api/trending?category=youtube', {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(14_000)]),
    }).then(async (response) => {
      if (!response.ok) throw new Error('Could not load music videos');
      const feed = await response.json() as TrendingFeedResponse;
      if (!request.signal.aborted) setVideos(feed.tracks.filter(hasYouTubeStream));
    }).catch(() => { if (!request.signal.aborted) setVideos([]); });
    return () => request.abort();
  }, [videoAttempt]);

  const knownTracks = useMemo(() => new Map(playlists.flatMap((playlist) =>
    playlist.tracks.map((track) => [track.id, track] as const))), [playlists]);
  const recent = useMemo(() => history.filter((entry, index) =>
    history.findIndex((other) => other.trackId === entry.trackId) === index).slice(0, 16), [history]);
  const radioSeeds = useMemo(() => {
    const replayable = recent.map((entry) => findHistoryTrack(entry, knownTracks)).filter((track): track is Track => Boolean(track));
    const byArtist = new Map<string, Track>();
    for (const track of [...replayable, ...knownTracks.values(), ...(videos ?? [])]) {
      if (!hasYouTubeStream(track)) continue;
      const name = track.artist.toLowerCase().trim();
      if (!name || name === 'unknown artist' || byArtist.has(name)) continue;
      byArtist.set(name, track);
      if (byArtist.size === 10) break;
    }
    return [...byArtist.values()];
  }, [recent, knownTracks, videos]);

  async function playStation(seed: Track) {
    radioRequest.current?.abort();
    const request = new AbortController();
    radioRequest.current = request;
    setRadioLoading(seed.id);
    try {
      const tracks = await fetchRelatedTracks(seed, AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]));
      if (!request.signal.aborted) useAuraStore.getState().playTrack(seed, tracks, null);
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
      {videos?.length ? (
        <HorizontalShelf expandable title={t('Video âm nhạc', 'Music videos')} language={language} className="mt-7" testId="home-music-videos">
          <ul className="home-card-rail home-card-rail-wide">
            {videos.map((track, index) => (
              <HomeCollectionCard key={track.streamId} title={track.title} subtitle={track.artist} cover={youtubeWideCover(track)} language={language} wide
                href={`https://www.youtube.com/watch?v=${track.streamId}`}
                onPlay={() => useAuraStore.getState().playTrack(track, videos.slice(index + 1), null)} />
            ))}
          </ul>
        </HorizontalShelf>
      ) : (
        <section className="mt-7" aria-labelledby="home-video-title">
          <h2 id="home-video-title" className="font-display text-lg font-bold sm:text-xl">{t('Video âm nhạc', 'Music videos')}</h2>
          {videos === null
            ? <p role="status" className="mt-2 flex items-center gap-2 text-xs text-zinc-400"><Loader2 size={14} className="motion-safe:animate-spin" />{t('Đang tải MV…', 'Loading videos…')}</p>
            : <button type="button" className="mt-2 rounded-lg bg-white/8 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-white/12"
                onClick={() => { setVideos(null); setVideoAttempt((attempt) => attempt + 1); }}>{t('Tải lại MV', 'Reload videos')}</button>}
        </section>
      )}
      {recent.length > 0 && (
        <HorizontalShelf expandable title={t('Nghe gần đây', 'Recently played')} language={language} className="mt-7" testId="home-recents">
          <ul className="home-card-rail">
            {recent.map((entry) => (
              <HomeCollectionCard key={entry.trackId} title={entry.title} subtitle={entry.artist} cover={entry.coverUrl} language={language}
                onOpen={() => {
                  const state = useAuraStore.getState();
                  const track = findHistoryTrack(entry, knownTracks);
                  if (track) state.playTrack(track, [], null);
                  else void state.performSearch(`${entry.title} ${entry.artist}`.trim());
                }} />
            ))}
          </ul>
        </HorizontalShelf>
      )}
      {radioSeeds.length > 0 && (
        <HorizontalShelf expandable title={t('Radio gợi ý', 'Recommended radio')} language={language} className="mt-7" testId="home-radio-stations"
          actions={<button type="button" onClick={() => useAuraStore.getState().openRadio()}
            className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/10"><Radio size={14} aria-hidden />{t('Tạo Radio', 'Build a radio')}</button>}>
          <ul className="home-card-rail">
            {radioSeeds.map((track) => (
              <HomeCollectionCard key={track.id} title={`${track.artist} Radio`} cover={track.coverUrl} language={language}
                subtitle={radioLoading === track.id ? t('Đang tạo radio…', 'Building radio…') : track.title}
                busy={radioLoading === track.id} onPlay={() => void playStation(track)} />
            ))}
          </ul>
        </HorizontalShelf>
      )}
    </>
  );
}
