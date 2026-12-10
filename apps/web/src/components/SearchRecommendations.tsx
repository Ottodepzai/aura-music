import type { Track } from '@auramix/shared';
import { ListPlus, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { SaveTrackButton } from './SaveTrackToPlaylist';

export function SearchRecommendations({ results }: { results: Track[] }) {
  const language = useAuraStore((s) => s.language);
  const [loaded, setLoaded] = useState<{ results: Track[]; tracks: Track[] } | null>(null);
  useEffect(() => {
    const seed = results.find((track) => /^[A-Za-z0-9_-]{11}$/.test(track.streamId));
    if (!seed) return;
    const controller = new AbortController();
    const query = new URLSearchParams({
      videoId: seed.streamId, title: seed.title, artist: seed.artist,
      exclude: results.map((track) => track.streamId).join(','),
    });
    void fetch(`/api/trending/radio?${query}`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() as Promise<{ tracks: Track[] }> : null)
      .then((response) => {
        if (!controller.signal.aborted && response?.tracks.length) setLoaded({ results, tracks: response.tracks.slice(0, 6) });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [results]);
  if (loaded?.results !== results) return null;
  return (
    <section className="mt-4 rounded-2xl border border-teal-200/12 bg-[#141b20] px-3 py-2.5 sm:px-4">
      <h2 className="mb-2 text-sm font-bold text-white">{tx(language, 'Bài hát liên quan', 'Related tracks')}</h2>
      <ul className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
        {loaded.tracks.map((track, index) => (
          <li className="flex min-w-0 items-center rounded-lg hover:bg-white/8" key={track.streamId}>
            <button type="button" onClick={() => useAuraStore.getState().playTrack(track, loaded.tracks.slice(index + 1), null)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1.5 text-left">
              <span className="relative shrink-0">
                <img alt="" src={track.coverUrl} className="size-8 rounded-md object-cover" />
                <Play size={11} aria-hidden className="absolute bottom-0 right-0 rounded bg-black/70 text-white" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-semibold text-white">{track.title}</span>
                <span className="block truncate text-[11px] text-zinc-400">{track.artist}</span>
              </span>
            </button>
            <button type="button" title={tx(language, 'Thêm vào hàng chờ', 'Add to queue')}
              aria-label={tx(language, `Thêm ${track.title} vào hàng chờ`, `Queue ${track.title}`)}
              onClick={() => useAuraStore.getState().enqueueTrack(track)}
              className="shrink-0 rounded-md p-2 text-zinc-400 hover:bg-white/10 hover:text-white">
              <ListPlus size={14} />
            </button>
            <SaveTrackButton track={track} />
          </li>
        ))}
      </ul>
    </section>
  );
}
