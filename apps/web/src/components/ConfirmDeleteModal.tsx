import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, HardDrive, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';

export const ConfirmDeleteModal: React.FC = () => {
  const {
    deleteTargetPlaylist,
    setDeleteTargetPlaylist,
    confirmDeletePlaylist,
    playlists,
    offlineTrackIds,
    reduceMotion,
  } = useAuraStore();

  const [purgeOffline, setPurgeOffline] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPurgeOffline(false);
    setBusy(false);
  }, [deleteTargetPlaylist?.id]);

  useEffect(() => {
    if (!deleteTargetPlaylist) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        setDeleteTargetPlaylist(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteTargetPlaylist, busy, setDeleteTargetPlaylist]);

  const uniqueOfflineCount = useMemo(() => {
    if (!deleteTargetPlaylist) return 0;
    const usedElsewhere = new Set<string>();
    for (const pl of playlists) {
      if (pl.id === deleteTargetPlaylist.id) continue;
      for (const t of pl.tracks) usedElsewhere.add(t.id);
    }
    return deleteTargetPlaylist.tracks.filter(
      (t) => !usedElsewhere.has(t.id) && offlineTrackIds.has(t.id)
    ).length;
  }, [deleteTargetPlaylist, playlists, offlineTrackIds]);

  const handleConfirm = async () => {
    if (!deleteTargetPlaylist || busy) return;
    setBusy(true);
    try {
      await confirmDeletePlaylist(deleteTargetPlaylist.id, purgeOffline);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {deleteTargetPlaylist && (
        <motion.div
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={() => !busy && setDeleteTargetPlaylist(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 select-none"
        >
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md aura-glass-strong rounded-2xl p-5 text-white relative overflow-hidden"
          >
            {/* Specular Rose/Accent Top Hairline */}
            <div
              className="absolute inset-x-0 top-0 h-px"
              style={{
                background:
                  'linear-gradient(90deg, transparent, rgba(244,63,94,0.75), var(--aura-accent), transparent)',
              }}
            />

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-400/35 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-rose-400" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display font-bold text-base text-white">Delete Playlist?</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Removes playlist, track links & saved DJ transitions
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteTargetPlaylist(null)}
                className="p-1.5 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Target Playlist Preview Card */}
            <div className="mt-4 p-3 rounded-xl bg-white/[0.04] border border-white/10 flex items-center gap-3">
              {deleteTargetPlaylist.coverUrl ? (
                <img
                  src={deleteTargetPlaylist.coverUrl}
                  alt={deleteTargetPlaylist.name}
                  className="w-12 h-12 rounded-lg object-cover bg-zinc-900 shrink-0 border border-white/10"
                />
              ) : (
                <div className="w-12 h-12 rounded-lg bg-zinc-900 shrink-0 border border-white/10" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-white truncate">
                  {deleteTargetPlaylist.name}
                </div>
                <div className="text-xs font-mono-dsp text-zinc-400 mt-0.5">
                  {deleteTargetPlaylist.tracks.length} track
                  {deleteTargetPlaylist.tracks.length === 1 ? '' : 's'} •{' '}
                  {Object.keys(deleteTargetPlaylist.transitions ?? {}).length} custom mix bridge
                  {Object.keys(deleteTargetPlaylist.transitions ?? {}).length === 1 ? '' : 's'}
                </div>
              </div>
            </div>

            {/* Optional Offline Vault Purge Checkbox */}
            <label className="mt-3.5 p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 flex items-start gap-2.5 cursor-pointer transition">
              <input
                type="checkbox"
                checked={purgeOffline}
                onChange={(e) => setPurgeOffline(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-rose-500 cursor-pointer shrink-0"
              />
              <div className="min-w-0 text-xs">
                <div className="font-semibold text-zinc-200 flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-[var(--aura-accent)] shrink-0" />
                  <span>Also purge cached offline audio for tracks unique to this playlist</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  {uniqueOfflineCount > 0
                    ? `${uniqueOfflineCount} offline Vault file${uniqueOfflineCount > 1 ? 's' : ''} unique to this playlist will be freed from OPFS / IndexedDB.`
                    : 'Tracks shared with other playlists in Your Library are always kept safe.'}
                </p>
              </div>
            </label>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteTargetPlaylist(null)}
                className="h-9 px-4 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-zinc-200 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirm()}
                data-testid="confirm-delete-playlist-btn"
                className="h-9 px-4 rounded-full bg-gradient-to-r from-rose-500 to-red-600 hover:brightness-110 text-xs font-bold text-white shadow-lg shadow-rose-600/30 inline-flex items-center gap-1.5 transition disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{busy ? 'Deleting...' : 'Delete Playlist'}</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
