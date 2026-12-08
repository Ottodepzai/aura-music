import type { Track } from '@auramix/shared';
import {
  Database,
  FileDown,
  HardDrive,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  clearEntireOfflineVault,
  listOfflineVaultSummary,
  removeTrackFromOfflineVault,
} from '../storage/offlineVault';
import { useAuraStore } from '../store/useAuraStore';
import { CamelotPill } from './CamelotPill';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const OfflineVaultModal: React.FC<{
  onVaultChanged: () => Promise<void>;
}> = ({ onVaultChanged }) => {
  const { vaultModalOpen, setVaultModalOpen, playTrack, showToast } = useAuraStore();

  const [records, setRecords] = useState<
    Array<{ id: string; track: Track; byteSize: number; savedAt: string; storedInOpfs: boolean }>
  >([]);
  const [usageBytes, setUsageBytes] = useState(0);
  const [quotaBytes, setQuotaBytes] = useState(1);

  const reload = async () => {
    const summary = await listOfflineVaultSummary();
    setRecords(summary.trackRecords);
    setUsageBytes(summary.quotaUsageBytes);
    setQuotaBytes(Math.max(1, summary.quotaTotalBytes));
  };

  useEffect(() => {
    if (!vaultModalOpen) return;
    void reload();
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVaultModalOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [vaultModalOpen, setVaultModalOpen]);

  if (!vaultModalOpen) return null;

  const pct = Math.min(100, (usageBytes / quotaBytes) * 100);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => setVaultModalOpen(false)}
    >
      <div
        className="w-full max-w-2xl bg-[#181818] border border-white/12 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1DB954]/20 flex items-center justify-center">
              <HardDrive className="w-5 h-5 text-[#1DB954]" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">True Offline Vault (OPFS + IndexedDB)</h2>
              <p className="text-xs text-zinc-400">
                Zero-network playback of audio, album covers, synced lyrics & DJ waveforms
              </p>
            </div>
          </div>
          <button
            onClick={() => setVaultModalOpen(false)}
            className="p-1.5 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quota Bar */}
        <div className="px-5 py-3.5 bg-[#202020] border-b border-white/8">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-zinc-300 font-medium inline-flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-[#1DB954]" />
              Browser Vault Storage Used: <strong className="text-white">{formatBytes(usageBytes)}</strong>
            </span>
            <span className="text-zinc-400 font-mono">
              Quota: {formatBytes(quotaBytes)}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              style={{ width: `${Math.max(1.5, pct)}%` }}
              className="h-full bg-gradient-to-r from-[#1DB954] to-emerald-400 rounded-full"
            />
          </div>
        </div>

        {/* Cached Track List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {records.length === 0 ? (
            <div className="py-12 text-center text-sm text-zinc-400">
              No tracks saved in Offline Vault yet. Click the download icon on any track or "Download All" on any playlist!
            </div>
          ) : (
            records.map((rec) => (
              <div
                key={rec.id}
                className="p-2.5 rounded-xl bg-[#222222] border border-white/6 flex items-center gap-3"
              >
                <img
                  src={rec.track.coverUrl}
                  alt={rec.track.title}
                  className="w-11 h-11 rounded object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-white truncate">{rec.track.title}</div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {rec.track.artist} • {formatBytes(rec.byteSize)} •{' '}
                    <span className="text-[#1DB954] font-semibold">
                      {rec.storedInOpfs ? 'OPFS Native' : 'IndexedDB'}
                    </span>
                  </div>
                </div>

                <CamelotPill camelotKey={rec.track.camelotKey} compact />

                <button
                  onClick={() => {
                    playTrack(rec.track);
                    setVaultModalOpen(false);
                  }}
                  title="Play Offline Copy"
                  className="p-2 rounded-full bg-[#1DB954] text-black hover:scale-105 transition"
                >
                  <Play className="w-3.5 h-3.5 fill-black" />
                </button>

                <a
                  href={`/api/download/${encodeURIComponent(rec.track.streamId)}?title=${encodeURIComponent(rec.track.title)}&artist=${encodeURIComponent(rec.track.artist)}`}
                  title="Export Audio File"
                  className="p-2 rounded-full bg-white/8 hover:bg-white/15 text-zinc-200"
                >
                  <FileDown className="w-3.5 h-3.5" />
                </a>

                <button
                  onClick={async () => {
                    await removeTrackFromOfflineVault(rec.id);
                    await onVaultChanged();
                    await reload();
                    showToast(`Removed "${rec.track.title}" from Offline Vault`);
                  }}
                  title="Delete from Offline Vault"
                  className="p-2 rounded-full bg-white/8 hover:bg-rose-500/20 text-zinc-300 hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/10 flex items-center justify-between bg-[#141414]">
          <span className="text-xs text-zinc-400">{records.length} offline tracks ready</span>
          {records.length > 0 && (
            <button
              onClick={async () => {
                await clearEntireOfflineVault();
                await onVaultChanged();
                await reload();
                showToast('Cleared Offline Vault');
              }}
              className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold transition"
            >
              Clear Entire Vault
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
