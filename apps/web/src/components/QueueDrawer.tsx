import type { Track } from '@auramix/shared';
import {
  ChevronDown,
  FastForward,
  FolderPlus,
  History,
  ListMusic,
  Play,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { buildKnownTrackMap, findHistoryTrack } from '../utils/historyTracks';
import { tx } from '../utils/i18n';
import { CamelotPill, formatDuration } from './CamelotPill';
import { SaveTrackButton } from './SaveTrackToPlaylist';

export const QueueDrawer: React.FC = () => {
  const {
    playlists,
    favorites,
    currentTrack,
    queue,
    playTrack,
    playTrackNext,
    moveQueueTrack,
    clearQueue,
    sortQueueHarmonically,
    saveQueueAsPlaylist,
    removeQueueIndex,
    closeRightPanel,
    vibeRadioEnabled,
    setVibeRadioEnabled,
    topUpAutoRadioIfNeeded,
    recentHistory,
    fetchRecentHistory,
    clearRecentHistory,
    createReplayMix,
    selectPlaylist,
    language,
  } = useAuraStore();

  const [tab, setTab] = useState<'queue' | 'history'>('queue');
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [creatingReplay, setCreatingReplay] = useState(false);
  const [queueFilter, setQueueFilter] = useState('');

  const queueQuery = queueFilter.trim().toLowerCase();
  const filteredQueue = useMemo(() => {
    const indexed = queue.map((track, idx) => ({ track, idx }));
    if (!queueQuery) return indexed;
    return indexed.filter(({ track }) =>
      `${track.title} ${track.artist} ${track.album} ${track.camelotKey}`.toLowerCase().includes(queueQuery)
    );
  }, [queue, queueQuery]);

  const handleCreateReplayMix = async () => {
    if (creatingReplay) return;
    setCreatingReplay(true);
    try {
      const pl = await createReplayMix();
      if (pl?.tracks[0]) {
        selectPlaylist(pl.id);
        playTrack(pl.tracks[0], pl.tracks.slice(1), pl.id);
      }
    } finally {
      setCreatingReplay(false);
    }
  };

  const knownTracks = useMemo(
    () => buildKnownTrackMap(playlists, favorites, [currentTrack, ...queue]),
    [playlists, favorites, currentTrack, queue]
  );

  useEffect(() => {
    if (tab === 'history') {
      void fetchRecentHistory();
    }
  }, [tab, fetchRecentHistory]);

  const handleSaveAsPlaylist = async () => {
    if (savingPlaylist) return;
    setSavingPlaylist(true);
    try {
      await saveQueueAsPlaylist();
    } finally {
      setSavingPlaylist(false);
    }
  };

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
            <span>
              {tx(language, 'Tiếp theo', 'Up Next')} ({queue.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              tab === 'history' ? 'bg-white text-black shadow' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>{tx(language, 'Lịch sử', 'History')}</span>
          </button>
        </div>

        <button
          onClick={closeRightPanel}
          aria-label={tx(language, 'Đóng hàng chờ', 'Close queue')}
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
            <span>{tx(language, 'Auto-Radio Vô Tận', 'Endless Auto-Radio')}</span>
          </div>
          <div className="text-[10.5px] text-zinc-400 truncate">
            {tx(
              language,
              'Tự động nối nhạc hợp BPM & Camelot khi hết hàng chờ',
              'Auto-queues BPM & Camelot-matched tracks when queue runs low'
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {vibeRadioEnabled && queue.length <= 1 && currentTrack && (
            <button
              type="button"
              onClick={() => void topUpAutoRadioIfNeeded()}
              title={tx(language, 'Nạp thêm bài Auto-Radio ngay', 'Top up Auto-Radio now')}
              className="p-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-[var(--aura-accent)] transition"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setVibeRadioEnabled(!vibeRadioEnabled)}
            aria-pressed={vibeRadioEnabled}
            aria-label={tx(language, 'Bật/tắt Auto-Radio vô tận', 'Toggle Endless Auto-Radio')}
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
        <div className="flex-1 overflow-y-auto p-3 pb-28 space-y-4">
          {currentTrack && (
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-400 px-1 mb-1.5">
                {tx(language, 'Đang phát', 'Now Playing')}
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
                  <div className="text-[11px] text-zinc-400 truncate">
                    {currentTrack.artist} • {Math.round(currentTrack.bpm || 120)} BPM
                  </div>
                </div>
                <CamelotPill camelotKey={currentTrack.camelotKey} compact />
              </div>
            </div>
          )}

          <div>
            <div className="px-1 mb-2 space-y-2">
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-400 flex items-center justify-between gap-2">
                <span>
                  {tx(language, 'Sắp tới trong bản Mix', 'Next in Mix')} ({queue.length})
                </span>
                {vibeRadioEnabled && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-[var(--aura-accent)]">
                    <Sparkles className="w-2.5 h-2.5" /> {tx(language, 'Đang bật Radio', 'Auto-Radio Active')}
                  </span>
                )}
              </div>

              {(queue.length > 0 || currentTrack) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {queue.length >= 2 && (
                    <button
                      type="button"
                      data-testid="queue-harmonic-sort-btn"
                      onClick={sortQueueHarmonically}
                      title={tx(
                        language,
                        'Sắp xếp các bài sắp phát theo BPM & vòng tròn Camelot nối tiếp bài đang phát',
                        'Sort upcoming queue by BPM & Camelot anchored to the playing track'
                      )}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 text-[11px] font-semibold text-white inline-flex items-center gap-1 transition"
                    >
                      <Wand2 className="w-3 h-3 text-[var(--aura-accent)]" />
                      <span>{tx(language, 'Xếp hài hòa', 'Harmonic Sort')}</span>
                    </button>
                  )}
                  {(queue.length > 0 || currentTrack) && (
                    <button
                      type="button"
                      data-testid="queue-save-playlist-btn"
                      disabled={savingPlaylist}
                      onClick={() => void handleSaveAsPlaylist()}
                      title={tx(
                        language,
                        'Lưu bài đang phát và toàn bộ hàng chờ thành một Playlist Mix mới',
                        'Save playing track and queue as a new Mix Playlist'
                      )}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/10 text-[11px] font-semibold text-zinc-200 hover:text-white inline-flex items-center gap-1 transition disabled:opacity-50"
                    >
                      <FolderPlus className="w-3 h-3 text-teal-300" />
                      <span>{tx(language, 'Lưu Playlist', 'Save Playlist')}</span>
                    </button>
                  )}
                  {queue.length > 0 && (
                    <button
                      type="button"
                      data-testid="queue-clear-btn"
                      onClick={clearQueue}
                      title={tx(language, 'Xóa toàn bộ bài trong hàng chờ', 'Clear all queued tracks')}
                      className="ml-auto px-2 py-1 rounded-lg hover:bg-rose-500/15 text-[11px] font-medium text-zinc-400 hover:text-rose-300 inline-flex items-center gap-1 transition"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{tx(language, 'Xóa hết', 'Clear')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {queue.length > 1 && (
              <div className="relative mb-2 px-1">
                <Search className="w-3 h-3 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="queue-filter-input"
                  value={queueFilter}
                  onChange={(e) => setQueueFilter(e.target.value)}
                  placeholder={tx(language, 'Tìm bài trong hàng chờ…', 'Filter queue…')}
                  className="w-full h-7 pl-7 pr-7 rounded-lg bg-white/[0.04] focus:bg-[#17171E] border border-white/[0.08] focus:border-[var(--aura-accent)]/50 text-[11px] text-white placeholder-zinc-500 outline-none transition"
                />
                {queueQuery && (
                  <button
                    type="button"
                    onClick={() => setQueueFilter('')}
                    aria-label={tx(language, 'Xóa bộ lọc hàng chờ', 'Clear queue filter')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-0.5 text-zinc-400 hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {queue.length === 0 ? (
              <div className="text-xs text-zinc-500 px-2 py-8 text-center space-y-2">
                <p>{tx(language, 'Hàng chờ đang trống.', 'Your queue is currently empty.')}</p>
                {currentTrack && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!vibeRadioEnabled) setVibeRadioEnabled(true);
                      void topUpAutoRadioIfNeeded();
                    }}
                    className="px-3 py-1.5 rounded-full bg-white text-black font-bold text-[11px]"
                  >
                    {tx(language, '+ Gợi ý nhạc Auto-Radio ngay', '+ Start Auto-Radio Recommendations')}
                  </button>
                )}
              </div>
            ) : filteredQueue.length === 0 ? (
              <div className="text-xs text-zinc-500 px-2 py-8 text-center">
                {tx(
                  language,
                  `Không có bài nào trong hàng chờ khớp “${queueFilter.trim()}”.`,
                  `No queued tracks match “${queueFilter.trim()}”.`
                )}
              </div>
            ) : (
              <div className="space-y-1">
                {filteredQueue.map(({ track, idx }) => (
                  <div
                    key={`${track.id}-${idx}`}
                    className="group p-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-2 transition"
                  >
                    <button
                      type="button"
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
                    <span className="text-[11px] font-mono-dsp text-zinc-500 hidden sm:inline">
                      {formatDuration(track.duration)}
                    </span>
                    <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex items-center gap-0.5 shrink-0 transition">
                      {queue.length > 1 && (
                        <div className="flex flex-col">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveQueueTrack(idx, idx - 1)}
                            title={tx(language, 'Đưa lên trên', 'Move up')}
                            aria-label={tx(language, `Đưa ${track.title} lên trên`, `Move ${track.title} up`)}
                            className="p-0.5 text-zinc-400 hover:text-white disabled:opacity-20"
                          >
                            <ChevronDown className="w-3 h-3 rotate-180" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === queue.length - 1}
                            onClick={() => moveQueueTrack(idx, idx + 1)}
                            title={tx(language, 'Đưa xuống dưới', 'Move down')}
                            aria-label={tx(language, `Đưa ${track.title} xuống dưới`, `Move ${track.title} down`)}
                            className="p-0.5 text-zinc-400 hover:text-white disabled:opacity-20"
                          >
                            <ChevronDown className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      <SaveTrackButton track={track} />
                      <button
                        type="button"
                        onClick={() => removeQueueIndex(idx)}
                        className="p-1 text-zinc-400 hover:text-rose-400"
                        title={tx(language, 'Xóa khỏi hàng chờ', 'Remove from queue')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 pb-28 space-y-2">
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-400">
              {tx(language, 'Đã phát gần đây', 'Recently Played')} ({recentHistory.length})
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={creatingReplay}
                onClick={() => void handleCreateReplayMix()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--aura-accent)]/15 hover:bg-[var(--aura-accent)]/25 text-[11px] font-bold text-[var(--aura-accent)] disabled:opacity-50 transition"
                title={tx(
                  language,
                  'Tạo playlist Replay Mix từ lịch sử nghe 30 ngày qua',
                  'Create a Replay Mix playlist from your last 30 days of listening'
                )}
              >
                {creatingReplay ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                <span>{tx(language, 'Replay Mix', 'Replay Mix')}</span>
              </button>
              {recentHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearRecentHistory()}
                  className="text-[11px] text-zinc-400 hover:text-rose-400 transition"
                >
                  {tx(language, 'Xóa lịch sử', 'Clear history')}
                </button>
              )}
            </div>
          </div>

          {recentHistory.length === 0 ? (
            <div className="text-xs text-zinc-500 py-10 text-center">
              {tx(language, 'Chưa có lịch sử phát gần đây.', 'No recent listening history yet.')}
            </div>
          ) : (
            <div className="space-y-1">
              {recentHistory.map((item, idx) => {
                const resolved: Track | undefined = findHistoryTrack(item, knownTracks);
                if (!resolved) return null;
                return (
                  <div
                    key={`${item.id ?? idx}-${item.playedAt}`}
                    onClick={() => playTrack(resolved)}
                    className="group p-2 rounded-xl hover:bg-white/[0.06] flex items-center gap-2.5 cursor-pointer transition"
                  >
                    <div className="relative w-9 h-9 rounded-lg overflow-hidden bg-[#24242C] shrink-0">
                      <img
                        src={resolved.coverUrl || item.coverUrl}
                        alt={resolved.title}
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex items-center justify-center">
                        <Play className="w-3.5 h-3.5 text-white fill-white" />
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-white truncate">{resolved.title}</div>
                      <div className="text-[10.5px] text-zinc-400 truncate">{resolved.artist}</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        playTrackNext(resolved);
                      }}
                      title={tx(language, 'Phát tiếp theo', 'Play next')}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition"
                    >
                      <FastForward className="w-3.5 h-3.5" />
                    </button>
                    <CamelotPill camelotKey={resolved.camelotKey} compact />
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
