import type { Track } from '@auramix/shared';
import { ArrowUpDown, Check, Loader2, Pause, Play, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { formatDuration, SourceBadge } from './CamelotPill';

export const StreamSwapModal: React.FC = () => {
  const { swapTargetTrack, setSwapTargetTrack, swapTrackStream, language } = useAuraStore();
  const [candidates, setCandidates] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [previewStreamId, setPreviewStreamId] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const stopPreview = () => {
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.src = '';
      previewAudioRef.current = null;
    }
    setPreviewStreamId(null);
  };

  useEffect(() => {
    stopPreview();
    if (!swapTargetTrack) {
      setCandidates([]);
      return;
    }
    let cancelled = false;
    setCandidates([]);
    setLoading(true);
    void fetch(
      `/api/sync/alternatives?title=${encodeURIComponent(swapTargetTrack.title)}&artist=${encodeURIComponent(swapTargetTrack.artist)}&duration=${swapTargetTrack.duration}`
    )
      .then((r) => (r.ok ? (r.json() as Promise<{ tracks?: Track[] }>) : { tracks: [] }))
      .then((data) => {
        if (!cancelled) {
          setCandidates(data.tracks ?? []);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCandidates([]);
          setLoading(false);
        }
      });
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSwapTargetTrack(null);
    };
    window.addEventListener('keydown', onEsc);
    return () => {
      cancelled = true;
      stopPreview();
      window.removeEventListener('keydown', onEsc);
    };
  }, [swapTargetTrack?.id, setSwapTargetTrack]);

  if (!swapTargetTrack) return null;

  const togglePreview = (cand: Track) => {
    if (previewStreamId === cand.streamId) {
      stopPreview();
      return;
    }
    stopPreview();
    const audio = new Audio(`/api/stream/${encodeURIComponent(cand.streamId)}`);
    audio.volume = 0.8;
    previewAudioRef.current = audio;
    setPreviewStreamId(cand.streamId);
    audio.onended = () => setPreviewStreamId(null);
    audio.onerror = () => setPreviewStreamId(null);
    void audio.play().catch(() => setPreviewStreamId(null));
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        stopPreview();
        setSwapTargetTrack(null);
      }}
    >
      <div
        className="w-full max-w-lg bg-[#18181C] border border-white/12 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowUpDown className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="font-bold text-sm text-white truncate">
              {tx(language, 'Đổi nguồn âm thanh', 'Swap Audio Stream')} • {swapTargetTrack.title}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              stopPreview();
              setSwapTargetTrack(null);
            }}
            className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 max-h-96 overflow-y-auto space-y-2">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-zinc-400">
              <Loader2 className="w-6 h-6 text-[#1DB954] animate-spin" />
              <span className="text-xs">
                {tx(
                  language,
                  'Đang dò và chấm điểm các bản thu thay thế trên YouTube Music & YouTube…',
                  'Scoring candidate streams on YouTube Music & YouTube…'
                )}
              </span>
            </div>
          ) : candidates.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-400">
              {tx(
                language,
                'Không tìm thấy nguồn âm thanh thay thế phù hợp.',
                'No alternate streams found.'
              )}
            </div>
          ) : (
            candidates.map((cand) => {
              const isCurrent = cand.streamId === swapTargetTrack.streamId;
              const isPreviewing = previewStreamId === cand.streamId;
              return (
                <div
                  key={cand.streamId}
                  className="p-2.5 rounded-xl bg-[#222228] border border-white/8 flex items-center gap-2.5"
                >
                  <img
                    src={cand.coverUrl}
                    alt={cand.title}
                    className="w-10 h-10 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white truncate">{cand.title}</div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400 mt-0.5">
                      <SourceBadge source={cand.source} />
                      <span className="truncate max-w-36">{cand.artist}</span>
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
                    type="button"
                    onClick={() => togglePreview(cand)}
                    title={tx(language, 'Nghe thử nguồn này', 'Preview stream')}
                    className={`p-2 rounded-full border transition shrink-0 ${
                      isPreviewing
                        ? 'bg-amber-400 text-black border-amber-300'
                        : 'bg-white/[0.07] hover:bg-white/[0.14] border-white/10 text-zinc-200'
                    }`}
                  >
                    {isPreviewing ? (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      stopPreview();
                      void swapTrackStream(swapTargetTrack.id, cand);
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1 transition shrink-0 ${
                      isCurrent
                        ? 'bg-[#1DB954]/20 text-[#1DB954] border border-[#1DB954]/40'
                        : 'bg-[#1DB954] hover:bg-[#1ed760] text-black'
                    }`}
                  >
                    {isCurrent ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>{tx(language, 'Đang dùng', 'Active')}</span>
                      </>
                    ) : (
                      <span>{tx(language, 'Chọn nguồn', 'Use Stream')}</span>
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
