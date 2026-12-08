import type { Track } from '@auramix/shared';
import { History, ListMusic, Play, Radio, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { CamelotPill, formatDuration } from './CamelotPill';

export const QueueDrawer: React.FC = () => {
  const {
    currentTrack,
    queue,
    playTrack,
    removeQueueIndex,
    closeRightPanel,
    vibeRadioEnabled,
    setVibeRadioEnabled,
    topUpAutoRadioIfNeeded,
    recentHistory,
    fetchRecentHistory,
    clearRecentHistory,
  } = useAuraStore();

  const [tab, setTab] = useState<'queue' | 'history'>('queue');

  useEffect(() => {
    if (tab === 'history') {
      void fetchRecentHistory();
    }
  }, [tab, fetchRecentHistory]);

  return (
    <aside className="h-full aura-glass rounded-2xl flex flex-col overflow-hidden select-none">
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#16161C] border border-white/[0.07]">
          <button
            type="button"
            onClick={() => setTab('queue')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              tab === 'queue' ? 'bg-white text-black shadow' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>Up Next ({queue.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              tab === 'history' ? 'bg-white text-black shadow' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>History</span>
          </button>
        </div>

        <button
          onClick={closeRightPanel}
          className="p-1.5 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Endless Vibe Auto-Radio Toggle */}
      <div className="px-4 py-3 bg-[#131318] border-b border-white/[0.06] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
            <span>Endless Auto-Radio</span>
          </div>
          <div className="text-[10.5px] text-zinc-400 truncate">
            Tự động nối nhạc hợp BPM &amp; Camelot khi hết hàng chờ
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {vibeRadioEnabled && queue.length <= 1 && currentTrack && (
            <button
              type="button"
              onClick={() => void topUpAutoRadioIfNeeded()}
              title="Nạp thêm bài Auto-Radio ngay"
              className="p-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[var(--aura-accent)] transition"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setVibeRadioEnabled(!vibeRadioEnabled)}
            className={`w-10 h-5.5 rounded-full transition relative ${
              vibeRadioEnabled ? 'bg-white' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`absolute left-0.5 top-0.5 w-4.5 h-4.5 rounded-full transition-transform ${
                vibeRadioEnabled ? 'translate-x-[18px] bg-black' : 'translate-x-0 bg-white'
              }`}
            />
          </button>
        </div>
      </div>

      {tab === 'queue' ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {currentTrack && (
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-400 px-1 mb-1.5">
                Now Playing
              </div>
              <div className="p-2.5 rounded-xl bg-[#1A1A22] border border-white/12 flex items-center gap-3">
                <img
                  src={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  className="w-11 h-11 rounded-lg object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[var(--aura-accent)] truncate">
                    {currentTrack.title}
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">{currentTrack.artist}</div>
                </div>
                <CamelotPill camelotKey={currentTrack.camelotKey} compact />
              </div>
            </div>
          )}

          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-400 px-1 mb-1.5 flex items-center justify-between">
              <span>Next in Mix ({queue.length})</span>
              {vibeRadioEnabled && (
                <span className="inline-flex items-center gap-1 text-[10px] text-[var(--aura-accent)]">
                  <Sparkles className="w-2.5 h-2.5" /> Auto-Radio Active
                </span>
              )}
            </div>
            {queue.length === 0 ? (
              <div className="text-xs text-zinc-500 px-2 py-8 text-center space-y-2">
                <p>Hàng chờ đang trống.</p>
                {currentTrack && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!vibeRadioEnabled) setVibeRadioEnabled(true);
                      void topUpAutoRadioIfNeeded();
                    }}
                    className="px-3 py-1.5 rounded-full bg-white text-black font-bold text-[11px]"
                  >
                    + Gợi ý nhạc Auto-Radio ngay
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                {queue.map((track, idx) => (
                  <div
                    key={`${track.id}-${idx}`}
                    className="group p-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 transition"
                  >
                    <button
                      onClick={() => playTrack(track, queue.slice(idx + 1))}
                      className="relative w-9 h-9 rounded-lg overflow-hidden bg-[#24242C] shrink-0"
                    >
                      <img
                        src={track.coverUrl}
                        alt={track.title}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center">
                        <Play className="w-3.5 h-3.5 text-white fill-white" />
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-white truncate">{track.title}</div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        {track.artist} • {Math.round(track.bpm || 120)} BPM
                      </div>
                    </div>
                    <CamelotPill camelotKey={track.camelotKey} compact />
                    <span className="text-[11px] font-mono-dsp text-zinc-500">
                      {formatDuration(track.duration)}
                    </span>
                    <button
                      onClick={() => removeQueueIndex(idx)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-zinc-400 hover:text-rose-400"
                      title="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-400">
              Recently Played ({recentHistory.length})
            </span>
            {recentHistory.length > 0 && (
              <button
                type="button"
                onClick={() => void clearRecentHistory()}
                className="text-[11px] text-zinc-400 hover:text-rose-400 transition"
              >
                Xóa lịch sử
              </button>
            )}
          </div>

          {recentHistory.length === 0 ? (
            <div className="text-xs text-zinc-500 py-10 text-center">
              Chưa có lịch sử phát gần đây.
            </div>
          ) : (
            <div className="space-y-1">
              {recentHistory.map((item, idx) => {
                const streamId = item.trackId.replace(/^(ytm:|yt:|sp:)/, '');
                const reconstructed: Track = {
                  id: item.trackId,
                  streamId,
                  source: item.trackId.startsWith('demo:') ? 'demo' : 'ytm',
                  title: item.title,
                  artist: item.artist,
                  album: item.album,
                  duration: Math.max(120, Math.round(item.secondsPlayed || 210)),
                  coverUrl: item.coverUrl,
                  bpm: item.bpm || 120,
                  camelotKey: item.camelotKey || '8A',
                  addedAt: item.playedAt,
                };
                return (
                  <div
                    key={`${item.id ?? idx}-${item.playedAt}`}
                    onClick={() => playTrack(reconstructed)}
                    className="group p-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 cursor-pointer transition"
                  >
                    <div className="relative w-9 h-9 rounded-lg overflow-hidden bg-[#24242C] shrink-0">
                      <img
                        src={item.coverUrl}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center">
                        <Play className="w-3.5 h-3.5 text-white fill-white" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-white truncate">{item.title}</div>
                      <div className="text-[10.5px] text-zinc-400 truncate">{item.artist}</div>
                    </div>
                    <CamelotPill camelotKey={item.camelotKey} compact />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
