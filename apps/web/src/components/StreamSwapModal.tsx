import type { Track } from '@auramix/shared';
import { ArrowUpDown, Check, Loader2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { formatDuration, SourceBadge } from './CamelotPill';

export const StreamSwapModal: React.FC = () => {
  const { swapTargetTrack, setSwapTargetTrack, swapTrackStream } = useAuraStore();
  const [candidates, setCandidates] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!swapTargetTrack) return;
    let cancelled = false;
    setLoading(true);
    void fetch(
      `/api/sync/alternatives?title=${encodeURIComponent(swapTargetTrack.title)}&artist=${encodeURIComponent(swapTargetTrack.artist)}&duration=${swapTargetTrack.duration}`
    )
      .then((r) => r.json() as Promise<{ tracks?: Track[] }>)
      .then((data) => {
        if (!cancelled) {
          setCandidates(data.tracks ?? []);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSwapTargetTrack(null);
    };
    window.addEventListener('keydown', onEsc);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onEsc);
    };
  }, [swapTargetTrack?.id, setSwapTargetTrack]);

  if (!swapTargetTrack) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => setSwapTargetTrack(null)}
    >
      <div
        className="w-full max-w-lg bg-[#181818] border border-white/12 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowUpDown className="w-4 h-4 text-amber-400" />
            <span className="font-bold text-sm text-white">
              Swap Audio Stream • {swapTargetTrack.title}
            </span>
          </div>
          <button
            onClick={() => setSwapTargetTrack(null)}
            className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 max-h-96 overflow-y-auto space-y-2">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-zinc-400">
              <Loader2 className="w-6 h-6 text-[#1DB954] animate-spin" />
              <span className="text-xs">Scoring candidate streams on YouTube Music & YouTube...</span>
            </div>
          ) : candidates.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-400">
              No alternate streams found.
            </div>
          ) : (
            candidates.map((cand) => {
              const isCurrent = cand.streamId === swapTargetTrack.streamId;
              return (
                <div
                  key={cand.streamId}
                  className="p-2.5 rounded-xl bg-[#222222] border border-white/8 flex items-center gap-3"
                >
                  <img
                    src={cand.coverUrl}
                    alt={cand.title}
                    className="w-10 h-10 rounded object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate">{cand.title}</div>
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 mt-0.5">
                      <SourceBadge source={cand.source} />
                      <span>{cand.artist}</span>
                      <span>•</span>
                      <span>{formatDuration(cand.duration)}</span>
                      {cand.matchConfidence !== undefined && (
                        <span className="text-[#1DB954] font-semibold">
                          • {cand.matchConfidence}%
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => void swapTrackStream(swapTargetTrack.id, cand)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1 transition ${
                      isCurrent
                        ? 'bg-[#1DB954]/20 text-[#1DB954] border border-[#1DB954]/40'
                        : 'bg-[#1DB954] hover:bg-[#1ed760] text-black'
                    }`}
                  >
                    {isCurrent ? (
                      <>
                        <Check className="w-3.5 h-3.5" /> Active
                      </>
                    ) : (
                      'Use Stream'
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
