import { normalizeMusicText, smartDjSortTracks, type Track } from '@auramix/shared';
import {
  Database,
  FastForward,
  FileDown,
  HardDrive,
  Play,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  clearEntireOfflineVault,
  listOfflineVaultSummary,
  removeTrackFromOfflineVault,
} from '../storage/offlineVault';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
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
  const { vaultModalOpen, setVaultModalOpen, playTrack, playTrackNext, showToast, language } =
    useAuraStore();

  const [records, setRecords] = useState<
    Array<{ id: string; track: Track; byteSize: number; savedAt: string; storedInOpfs: boolean }>
  >([]);
  const [usageBytes, setUsageBytes] = useState(0);
  const [quotaBytes, setQuotaBytes] = useState(1);
  const [filterQuery, setFilterQuery] = useState('');

  const reload = async () => {
    const summary = await listOfflineVaultSummary();
    setRecords(summary.trackRecords);
    setUsageBytes(summary.quotaUsageBytes);
    setQuotaBytes(Math.max(1, summary.quotaTotalBytes));
  };

  useEffect(() => {
    if (!vaultModalOpen) return;
    setFilterQuery('');
    void reload();
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setVaultModalOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [vaultModalOpen, setVaultModalOpen]);

  const filteredRecords = useMemo(() => {
    const q = normalizeMusicText(filterQuery);
    if (!q) return records;
    return records.filter((rec) => {
      const hay = normalizeMusicText(
        `${rec.track.title} ${rec.track.artist} ${rec.track.album} ${rec.track.camelotKey}`
      );
      return hay.includes(q);
    });
  }, [records, filterQuery]);

  if (!vaultModalOpen) return null;

  const pct = Math.min(100, (usageBytes / quotaBytes) * 100);
  const allVaultTracks = records.map((r) => r.track);

  const handlePlayAllOffline = (harmonicSort: boolean) => {
    if (allVaultTracks.length === 0) return;
    const ordered = harmonicSort ? smartDjSortTracks(allVaultTracks) : allVaultTracks;
    playTrack(ordered[0]!, ordered.slice(1), null);
    setVaultModalOpen(false);
    showToast(
      harmonicSort
        ? tx(
            language,
            `🎧 Đang phát trộn hòa âm DJ ${ordered.length} bài từ Kho Ngoại tuyến!`,
            `🎧 Playing ${ordered.length} Offline Vault tracks in Harmonic DJ order!`
          )
        : tx(
            language,
            `▶ Đang phát nối tiếp ${ordered.length} bài từ Kho Ngoại tuyến!`,
            `▶ Playing all ${ordered.length} Offline Vault tracks!`
          )
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => setVaultModalOpen(false)}
    >
      <div
        className="w-full max-w-2xl bg-[#18181C] border border-white/12 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[84vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1DB954]/20 flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5 text-[#1DB954]" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {tx(language, 'Kho Nhạc Ngoại Tuyến (OPFS + IndexedDB)', 'True Offline Vault (OPFS + IndexedDB)')}
              </h2>
              <p className="text-xs text-zinc-400">
                {tx(
                  language,
                  'Nghe nhạc, ảnh bìa, lời đồng bộ & sóng âm DJ không cần kết nối mạng',
                  'Zero-network playback of audio, album covers, synced lyrics & DJ waveforms'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {allVaultTracks.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => handlePlayAllOffline(false)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#1DB954] hover:brightness-110 text-black text-xs font-extrabold transition"
                >
                  <Play className="w-3.5 h-3.5 fill-black" />
                  <span>{tx(language, 'Phát tất cả', 'Play All')}</span>
                </button>
                {allVaultTracks.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => handlePlayAllOffline(true)}
                    title={tx(
                      language,
                      'Tự sắp xếp theo khóa Camelot & BPM rồi phát liền mạch không cần mạng',
                      'Sort harmonically by Camelot & BPM for seamless offline DJ mixing'
                    )}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/12 text-white text-xs font-semibold transition"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
                    <span>{tx(language, 'Phối Hòa âm', 'Harmonic Mix')}</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => setVaultModalOpen(false)}
              className="p-1.5 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Quota Bar + Filter */}
        <div className="px-5 py-3.5 bg-[#202026] border-b border-white/8 space-y-2.5">
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-zinc-300 font-medium inline-flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-[#1DB954]" />
                {tx(language, 'Dung lượng đã lưu:', 'Vault Storage Used:')}{' '}
                <strong className="text-white">{formatBytes(usageBytes)}</strong>
              </span>
              <span className="text-zinc-400 font-mono">
                {tx(language, 'Giới hạn', 'Quota')}: {formatBytes(quotaBytes)}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                style={{ width: `${Math.max(1.5, pct)}%` }}
                className="h-full bg-gradient-to-r from-[#1DB954] to-emerald-400 rounded-full"
              />
            </div>
          </div>

          {records.length > 2 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder={tx(
                  language,
                  'Tìm nhanh bài trong Kho Ngoại tuyến…',
                  'Filter saved offline tracks…'
                )}
                className="w-full h-8 pl-8.5 pr-3 rounded-xl bg-black/30 border border-white/10 text-xs text-white placeholder-zinc-500 outline-none focus:border-[#1DB954]"
              />
            </div>
          )}
        </div>

        {/* Cached Track List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {records.length === 0 ? (
            <div className="py-12 text-center text-sm text-zinc-400">
              {tx(
                language,
                'Chưa có bài hát nào trong Kho Ngoại tuyến. Hãy bấm biểu tượng tải ngoại tuyến trên bài hát hoặc "Lưu Ngoại tuyến" trong playlist!',
                'No tracks saved in Offline Vault yet. Click the offline icon on any track or "Vault All" on any playlist!'
              )}
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-400">
              {tx(language, 'Không có bài ngoại tuyến nào khớp từ khóa.', 'No offline tracks match your filter.')}
            </div>
          ) : (
            filteredRecords.map((rec, idx) => (
              <div
                key={rec.id}
                className="p-2.5 rounded-xl bg-[#222228] border border-white/6 flex items-center gap-2.5"
              >
                <img
                  src={rec.track.coverUrl}
                  alt={rec.track.title}
                  className="w-11 h-11 rounded-lg object-cover shrink-0"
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
                  type="button"
                  onClick={() => {
                    const sourceList = filteredRecords.map((r) => r.track);
                    const rest = [...sourceList.slice(idx + 1), ...sourceList.slice(0, idx)];
                    playTrack(rec.track, rest, null);
                    setVaultModalOpen(false);
                  }}
                  title={tx(language, 'Phát nối tiếp từ Kho Ngoại tuyến', 'Play Offline Copy')}
                  className="p-2 rounded-full bg-[#1DB954] text-black hover:scale-105 transition shrink-0"
                >
                  <Play className="w-3.5 h-3.5 fill-black" />
                </button>

                <button
                  type="button"
                  onClick={() => playTrackNext(rec.track)}
                  title={tx(language, 'Phát tiếp theo', 'Play Next')}
                  className="p-2 rounded-full bg-white/8 hover:bg-white/15 text-zinc-200 shrink-0"
                >
                  <FastForward className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => useAuraStore.getState().downloadTrackToComputer(rec.track)}
                  title={tx(language, 'Tải tệp nhạc (.m4a) ra thư mục Downloads', 'Save .m4a file to Downloads')}
                  className="p-2 rounded-full bg-white/8 hover:bg-white/15 text-zinc-200 shrink-0"
                >
                  <FileDown className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    await removeTrackFromOfflineVault(rec.id);
                    await onVaultChanged();
                    await reload();
                    showToast(
                      tx(
                        language,
                        `Đã xóa "${rec.track.title}" khỏi Kho Ngoại tuyến`,
                        `Removed "${rec.track.title}" from Offline Vault`
                      )
                    );
                  }}
                  title={tx(language, 'Xóa khỏi Kho Ngoại tuyến', 'Delete from Offline Vault')}
                  className="p-2 rounded-full bg-white/8 hover:bg-rose-500/20 text-zinc-300 hover:text-rose-400 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-white/10 flex items-center justify-between bg-[#141418]">
          <span className="text-xs text-zinc-400">
            {tx(
              language,
              `${records.length} bài hát sẵn sàng nghe ngoại tuyến`,
              `${records.length} offline tracks ready`
            )}
          </span>
          {records.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                await clearEntireOfflineVault();
                await onVaultChanged();
                await reload();
                showToast(
                  tx(language, 'Đã dọn sạch Kho Ngoại tuyến', 'Cleared Offline Vault')
                );
              }}
              className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-semibold transition"
            >
              {tx(language, 'Xóa toàn bộ Kho', 'Clear Entire Vault')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
