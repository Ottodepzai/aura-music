import type { Playlist, Track } from '@auramix/shared';
import {
  ArrowUpDown,
  CheckCircle2,
  Import,
  Link2,
  Loader2,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { CamelotPill } from './CamelotPill';

export const SyncImportModal: React.FC<{
  resyncPlaylistId: string | null;
  onClearResyncTarget: () => void;
}> = ({ resyncPlaylistId, onClearResyncTarget }) => {
  const {
    syncModalOpen,
    setSyncModalOpen,
    playlists,
    selectPlaylist,
    setSwapTargetTrack,
    showToast,
  } = useAuraStore();

  const [urlInput, setUrlInput] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [metaTitle, setMetaTitle] = useState('');
  const [completed, setCompleted] = useState(0);
  const [total, setTotal] = useState(0);
  const [matchedFeed, setMatchedFeed] = useState<Track[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!resyncPlaylistId) return;
    const targetPl = playlists.find((p) => p.id === resyncPlaylistId);
    if (targetPl?.sourceUrl) {
      setSyncModalOpen(true);
      setUrlInput(targetPl.sourceUrl);
      void startSseSync(targetPl.sourceUrl, targetPl);
    }
  }, [resyncPlaylistId]);

  const closeModal = () => {
    setSyncModalOpen(false);
    onClearResyncTarget();
    setErrorMsg(null);
  };

  const startSseSync = async (rawUrl: string, existingPlaylist?: Playlist) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;

    setIsSyncing(true);
    setErrorMsg(null);
    setMatchedFeed([]);
    setCompleted(0);
    setTotal(0);
    setMetaTitle(existingPlaylist ? `Re-Syncing ${existingPlaylist.name}...` : 'Connecting to upstream playlist...');

    const existingIds = existingPlaylist
      ? existingPlaylist.tracks.map((t) => t.id).join(',')
      : '';

    const sseUrl = `/api/sync/stream?url=${encodeURIComponent(trimmed)}&existingIds=${encodeURIComponent(existingIds)}`;
    const es = new EventSource(sseUrl);

    es.addEventListener('meta', (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as {
        title: string;
        total: number;
      };
      setMetaTitle(data.title);
      setTotal(data.total);
    });

    es.addEventListener('progress', (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as {
        completed: number;
        total: number;
        skipped: boolean;
        track?: Track;
      };
      setCompleted(data.completed);
      setTotal(data.total);
      if (data.track) {
        setMatchedFeed((prev) => [data.track!, ...prev].slice(0, 30));
      }
    });

    es.addEventListener('done', (ev) => {
      es.close();
      setIsSyncing(false);
      const data = JSON.parse((ev as MessageEvent).data) as {
        title: string;
        subtitle: string;
        coverUrl: string;
        platform: 'spotify' | 'ytm' | 'youtube' | 'tiktok';
        addedCount: number;
        skippedCount: number;
        tracks: Track[];
      };

      if (existingPlaylist) {
        const updated: Playlist = {
          ...existingPlaylist,
          lastSyncedAt: new Date().toISOString(),
          tracks: [...existingPlaylist.tracks, ...data.tracks],
        };
        useAuraStore.setState((s) => ({
          playlists: s.playlists.map((p) => (p.id === updated.id ? updated : p)),
        }));
        void fetch('/api/playlists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updated),
        });
        showToast(
          `Re-Sync complete: +${data.addedCount} new tracks (${data.skippedCount} unchanged)`
        );
        onClearResyncTarget();
      } else {
        const created: Playlist = {
          id: `pl-sync-${Date.now().toString(36)}`,
          name: data.title,
          description: `${data.subtitle} • Synced via AuraMix Smart Matcher`,
          coverUrl: data.coverUrl,
          mixMode: true,
          sourceType:
            data.platform === 'spotify'
              ? 'spotify'
              : data.platform === 'tiktok'
                ? 'tiktok'
                : 'ytm',
          sourceUrl: trimmed,
          lastSyncedAt: new Date().toISOString(),
          tracks: data.tracks,
          transitions: {},
        };
        useAuraStore.setState((s) => ({
          playlists: [created, ...s.playlists],
        }));
        void fetch('/api/playlists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(created),
        });
        selectPlaylist(created.id);
        showToast(`Imported "${created.name}" (${created.tracks.length} matched tracks)`);
      }
    });

    es.addEventListener('error', (ev) => {
      es.close();
      setIsSyncing(false);
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { message?: string };
        setErrorMsg(data.message || 'Failed to sync playlist URL');
      } catch {
        setErrorMsg('Could not sync URL. Make sure it is a public Spotify or YouTube Music URL.');
      }
    });
  };

  useEffect(() => {
    if (!syncModalOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [syncModalOpen]);

  if (!syncModalOpen) return null;

  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={closeModal}
    >
      <div
        className="w-full max-w-xl bg-[#181818] border border-white/12 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[84vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1DB954]/20 flex items-center justify-center">
              <Import className="w-5 h-5 text-[#1DB954]" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Spotify, YouTube Music &amp; TikTok Live Sync
              </h2>
              <p className="text-xs text-zinc-400">
                Smart Track Matcher &amp; TikTok Audio Extractor with live SSE progress
              </p>
            </div>
          </div>
          <button
            onClick={closeModal}
            className="p-1.5 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void startSseSync(urlInput);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Link2 className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Paste Spotify, YouTube Music, or TikTok URL..."
                className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#242424] border border-white/10 text-xs text-white placeholder-zinc-400 outline-none focus:border-[#1DB954]"
              />
            </div>
            <button
              type="submit"
              disabled={isSyncing || !urlInput.trim()}
              className="px-4 h-10 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] disabled:opacity-45 text-black font-bold text-xs inline-flex items-center gap-1.5 transition"
            >
              {isSyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>{isSyncing ? 'Matching...' : 'Sync Now'}</span>
            </button>
          </form>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {(isSyncing || total > 0) && (
            <div className="p-3.5 rounded-xl bg-[#212121] border border-white/8 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white truncate">{metaTitle}</span>
                <span className="font-mono text-[#1DB954]">
                  {completed} / {total || '?'} ({pct}%)
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  style={{ width: `${pct}%` }}
                  className="h-full bg-[#1DB954] transition-all duration-200"
                />
              </div>
            </div>
          )}

          {matchedFeed.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                Matched Audio Streams (Click Swap to override any match)
              </div>
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {matchedFeed.map((t) => (
                  <div
                    key={t.id}
                    className="p-2 rounded-lg bg-[#222222] flex items-center gap-2.5 text-xs"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#1DB954] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-white truncate">{t.title}</div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        {t.artist} •{' '}
                        <span className="text-[#1DB954]">
                          {t.matchConfidence ?? 95}% confidence
                        </span>
                      </div>
                    </div>
                    <CamelotPill camelotKey={t.camelotKey} compact />
                    <button
                      onClick={() => setSwapTargetTrack(t)}
                      className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[11px] text-amber-300 inline-flex items-center gap-1"
                    >
                      <ArrowUpDown className="w-3 h-3" /> Swap
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
