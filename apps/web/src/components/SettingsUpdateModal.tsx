import { getReleasePage, normalizeFeedTarget } from '@auramix/shared';
import type {
  AppUpdateStatus,
  LibraryBackupPayload,
  SystemStorageStatus,
} from '@auramix/shared';
import {
  Activity,
  AlertCircle,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  Keyboard,
  Loader2,
  Puzzle,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore, type SettingsModalTab } from '../store/useAuraStore';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}

const PluginToggleRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  badge?: string;
}> = ({ icon, title, description, checked, onChange, badge }) => (
  <div className="p-3.5 rounded-2xl bg-[#14141A] border border-white/[0.06] flex items-center justify-between gap-3">
    <div className="flex items-start gap-3 min-w-0">
      <div className="w-9 h-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-xs sm:text-[13px] font-bold text-white flex items-center gap-2">
          <span>{title}</span>
          {badge && (
            <span className="px-1.5 py-0.5 rounded-md bg-white/[0.07] text-[9.5px] font-mono-dsp text-[var(--aura-accent)]">
              {badge}
            </span>
          )}
        </div>
        <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">{description}</p>
      </div>
    </div>

    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${
        checked ? 'bg-white' : 'bg-zinc-700'
      }`}
    >
      <span
        className={`absolute left-0.5 top-0.5 w-5 h-5 rounded-full transition-transform ${
          checked ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white'
        }`}
      />
    </button>
  </div>
);

export const SettingsUpdateModal: React.FC = () => {
  const {
    open,
    tab,
    setOpen,
    updateStatus,
    setUpdateStatus,
    sponsorBlockEnabled,
    setSponsorBlockEnabled,
    vibeRadioEnabled,
    setVibeRadioEnabled,
    visualizerEnabled,
    setVisualizerEnabled,
    sessionResumeEnabled,
    setSessionResumeEnabled,
    loudnessNormalization,
    updateDsp,
    fetchPlaylists,
    fetchFavorites,
    showToast,
  } = useAuraStore(
    useShallow((s) => ({
      open: s.settingsModalOpen,
      tab: s.settingsModalTab,
      setOpen: s.setSettingsModalOpen,
      updateStatus: s.updateStatus,
      setUpdateStatus: s.setUpdateStatus,
      sponsorBlockEnabled: s.sponsorBlockEnabled,
      setSponsorBlockEnabled: s.setSponsorBlockEnabled,
      vibeRadioEnabled: s.vibeRadioEnabled,
      setVibeRadioEnabled: s.setVibeRadioEnabled,
      visualizerEnabled: s.visualizerEnabled,
      setVisualizerEnabled: s.setVisualizerEnabled,
      sessionResumeEnabled: s.sessionResumeEnabled,
      setSessionResumeEnabled: s.setSessionResumeEnabled,
      loudnessNormalization: s.dsp.loudnessNormalization,
      updateDsp: s.updateDsp,
      fetchPlaylists: s.fetchPlaylists,
      fetchFavorites: s.fetchFavorites,
      showToast: s.showToast,
    }))
  );

  const [storageStatus, setStorageStatus] = useState<SystemStorageStatus | null>(null);
  const [feedProviderInput, setFeedProviderInput] = useState<'github' | 'generic'>('github');
  const [feedTargetInput, setFeedTargetInput] = useState('');
  const [updatingExtractor, setUpdatingExtractor] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const refreshAllStatus = async () => {
    try {
      const [sysResp, updResp] = await Promise.all([
        fetch('/api/system/status'),
        fetch('/api/updater/status'),
      ]);
      if (sysResp.ok) {
        setStorageStatus((await sysResp.json()) as SystemStorageStatus);
      }
      if (updResp.ok) {
        const upd = (await updResp.json()) as AppUpdateStatus;
        setUpdateStatus(upd);
        if (upd.feedProvider === 'github' || upd.feedProvider === 'generic') {
          setFeedProviderInput(upd.feedProvider);
        }
        if (upd.feedProvider !== 'pwa') {
          setFeedTargetInput(upd.feedTarget);
        }
      }
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    if (!open) return;
    void refreshAllStatus();
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [open, setOpen]);

  if (!open) return null;

  const handleCheckUpdateNow = async () => {
    setCheckingUpdate(true);
    try {
      // In Web/PWA mode, also trigger ServiceWorker registration check
      if (!updateStatus?.isDesktop && 'serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const r of regs) {
          await r.update().catch(() => {});
        }
      }
      const resp = await fetch('/api/updater/check', { method: 'POST' });
      if (!resp.ok) throw new Error();
      const st = (await resp.json()) as AppUpdateStatus;
      setUpdateStatus(st);
      if (st.phase === 'available' || st.phase === 'downloading' || st.phase === 'downloaded') {
        showToast(`Đã tìm thấy bản cập nhật mới v${st.availableVersion}!`);
      } else if (st.phase === 'not-available') {
        showToast('Ứng dụng đang ở phiên bản mới nhất!');
      } else if (st.phase === 'error') {
        showToast(st.errorMessage || 'Không thể kiểm tra cập nhật.');
      }
    } catch {
      showToast('Không thể kết nối tới máy chủ cập nhật');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadUpdate = async () => {
    try {
      if (!isDesktop) {
        if (updateStatus && updateStatus.feedProvider !== 'pwa') {
          window.open(getReleasePage(updateStatus.feedProvider, updateStatus.feedTarget), '_blank', 'noopener,noreferrer');
        }
        return;
      }
      const resp = await fetch('/api/updater/download', { method: 'POST' });
      if (!resp.ok) throw new Error();
      setUpdateStatus((await resp.json()) as AppUpdateStatus);
    } catch {
      showToast('Tải bản cập nhật thất bại');
    }
  };

  const handleInstallAndRestart = async () => {
    try {
      const resp = await fetch('/api/updater/install', { method: 'POST' });
      if (!resp.ok) throw new Error();
      showToast('Đang khởi động lại AuraMix để cài bản cập nhật…');
    } catch {
      showToast('Chưa thể khởi động lại để cài bản cập nhật.');
    }
  };

  const handleSaveUpdaterConfig = async (patch: Record<string, unknown>) => {
    try {
      if (typeof patch.feedTarget === 'string' && (patch.feedProvider === 'github' || patch.feedProvider === 'generic')) {
        patch.feedTarget = normalizeFeedTarget(patch.feedProvider, patch.feedTarget);
      }
      const resp = await fetch('/api/updater/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!resp.ok) throw new Error((await resp.json()).error || 'Không thể lưu cấu hình cập nhật.');
      const status = (await resp.json()) as AppUpdateStatus;
      setUpdateStatus(status);
      if (patch.feedTarget && status.feedProvider !== 'pwa') {
        setFeedProviderInput(status.feedProvider);
        setFeedTargetInput(status.feedTarget);
      }
      showToast('Đã lưu cài đặt cập nhật.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể lưu cấu hình cập nhật.');
    }
  };

  const handleUpdateExtractor = async () => {
    setUpdatingExtractor(true);
    showToast('Đang tải bản cập nhật bộ giải mã âm thanh mới nhất...');
    try {
      const resp = await fetch('/api/system/update-extractor', { method: 'POST' });
      const data = (await resp.json()) as { ok: boolean; version: string | null; message: string };
      showToast(data.message || 'Đã cập nhật bộ giải mã!');
      await refreshAllStatus();
    } catch {
      showToast('Cập nhật bộ giải mã thất bại');
    } finally {
      setUpdatingExtractor(false);
    }
  };

  const handleClearAudioCache = async () => {
    setClearingCache(true);
    try {
      const resp = await fetch('/api/system/clear-cache', { method: 'POST' });
      const data = (await resp.json()) as { deletedFiles: number; freedBytes: number };
      showToast(
        `Đã giải phóng ${formatBytes(data.freedBytes)} (${data.deletedFiles} file bộ nhớ đệm)`
      );
      await refreshAllStatus();
    } catch {
      showToast('Không thể xóa bộ nhớ đệm lúc này');
    } finally {
      setClearingCache(false);
    }
  };

  const handleExportBackup = async () => {
    try {
      const resp = await fetch('/api/system/backup');
      if (!resp.ok) throw new Error('Backup failed');
      const data = (await resp.json()) as LibraryBackupPayload;
      const enriched: LibraryBackupPayload = {
        ...data,
        settings: {
          dsp: useAuraStore.getState().dsp,
          themePreset: useAuraStore.getState().themePreset,
          clickMixStyle: useAuraStore.getState().clickMixStyle,
          sponsorBlockEnabled: useAuraStore.getState().sponsorBlockEnabled,
          vibeRadioEnabled: useAuraStore.getState().vibeRadioEnabled,
        },
      };
      const blob = new Blob([JSON.stringify(enriched, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `auramix-backup-${new Date().toISOString().slice(0, 10)}.auramix.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast('Đã xuất file sao lưu toàn bộ thư viện (.auramix.json)!');
    } catch {
      showToast('Xuất bản sao lưu thất bại');
    }
  };

  const handleImportBackupFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as LibraryBackupPayload;
      const resp = await fetch('/api/system/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      if (!resp.ok) throw new Error('Invalid backup');
      const report = (await resp.json()) as {
        importedPlaylists: number;
        importedFavorites: number;
      };
      if (parsed.settings && typeof parsed.settings === 'object') {
        const s = parsed.settings as Record<string, unknown>;
        if (s.dsp && typeof s.dsp === 'object') {
          useAuraStore.getState().updateDsp(s.dsp as Partial<ReturnType<typeof useAuraStore.getState>['dsp']>);
        }
      }
      await Promise.all([fetchPlaylists(), fetchFavorites()]);
      showToast(
        `Đã khôi phục ${report.importedPlaylists} playlists & ${report.importedFavorites} bài Yêu thích!`
      );
    } catch {
      showToast('File sao lưu không hợp lệ');
    }
  };

  const tabs: Array<{ id: SettingsModalTab; label: string; icon: React.ReactNode }> = [
    { id: 'updater', label: 'Cập nhật tự động', icon: <RefreshCw className="w-3.5 h-3.5" /> },
    { id: 'plugins', label: 'Tiện ích (Plugins)', icon: <Puzzle className="w-3.5 h-3.5" /> },
    { id: 'backup', label: 'Sao lưu & Bộ nhớ', icon: <Database className="w-3.5 h-3.5" /> },
    { id: 'shortcuts', label: 'Phím tắt', icon: <Keyboard className="w-3.5 h-3.5" /> },
  ];

  const appVer = updateStatus?.appVersion || storageStatus?.appVersion;
  const isDesktop = Boolean(updateStatus?.isDesktop || storageStatus?.isDesktop);
  const phase = updateStatus?.phase ?? 'idle';
  const checking = checkingUpdate || phase === 'checking';
  const titles = {
    idle: updateStatus?.feedTarget ? 'Sẵn sàng kiểm tra cập nhật' : 'Chọn nguồn cập nhật',
    checking: 'Đang kiểm tra phiên bản…',
    'not-available': 'Bạn đang dùng phiên bản mới nhất',
    available: `Có bản cập nhật v${updateStatus?.availableVersion}`,
    downloading: `Đang tải v${updateStatus?.availableVersion}`,
    downloaded: `Bản v${updateStatus?.availableVersion} đã sẵn sàng cài đặt`,
    error: 'Chưa thể cập nhật AuraMix',
  };
  let releasePage = '';
  try { releasePage = getReleasePage(feedProviderInput, feedTargetInput); } catch { /* incomplete draft */ }
  const detail = phase === 'error' ? updateStatus?.errorMessage
    : !updateStatus?.feedTarget ? 'Nhập tên kho GitHub ở mục Nguồn cập nhật rồi bấm Lưu.'
    : phase === 'downloaded' && updateStatus.autoInstallOnQuit ? 'Bạn có thể cài ngay hoặc thoát hẳn AuraMix để tự cài.'
    : checking ? updateStatus.feedTarget
    : updateStatus.lastCheckedAt ? `Kiểm tra gần nhất lúc ${new Date(updateStatus.lastCheckedAt).toLocaleString('vi-VN')}`
    : isDesktop ? 'AuraMix kiểm tra khi mở và lặp lại mỗi 30 phút.' : 'Kiểm tra bản phát hành dành cho Windows.';


  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 select-none"
      onClick={() => setOpen(false)}
    >
      <div
        data-testid="settings-update-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] bg-[#0D0D12] border border-white/[0.1] rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-5 pt-4 pb-3 border-b border-white/[0.07] flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display font-extrabold text-base sm:text-lg text-white">
                AuraMix Studio Hub &amp; Auto-Update
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/10 text-[10.5px] font-mono-dsp text-[var(--aura-accent)]">
                {appVer ? `v${appVer}` : '…'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  isDesktop
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                    : 'bg-sky-500/20 text-sky-300 border border-sky-400/30'
                }`}
              >
                {isDesktop ? 'Desktop Native (.exe)' : 'Web / PWA Engine'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Quản lý tự động cập nhật đa thiết bị, tiện ích SponsorBlock, sao lưu dữ liệu &amp; phím
              tắt
            </p>
          </div>

          <button
            type="button"
            aria-label="Close Settings"
            onClick={() => setOpen(false)}
            className="p-2 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 py-2.5 bg-[#111117] border-b border-white/[0.06] flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`settings-tab-${t.id}`}
              onClick={() => setOpen(true, t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition ${
                tab === t.id
                  ? 'bg-white text-black shadow'
                  : 'bg-[#191922] hover:bg-[#23232E] text-zinc-300'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'updater' && (
            <>
              {/* Current Update Status Card */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-[#161822] to-[#111116] border border-white/[0.09] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center">
                      {checking || phase === 'downloading' ? (
                        <Loader2 className="w-5 h-5 text-emerald-300 animate-spin" />
                      ) : phase === 'error' ? (
                        <AlertCircle className="w-5 h-5 text-amber-300" />
                      ) : (
                        <RefreshCw className="w-5 h-5 text-emerald-400" />
                      )}
                    </div>
                    <div aria-live="polite">
                      <div className="text-sm font-bold text-white">{titles[phase]}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{detail}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {updateStatus?.phase === 'downloaded' ? (
                      <button
                        type="button"
                        onClick={() => void handleInstallAndRestart()}
                        className="px-4 py-2 rounded-full bg-emerald-400 hover:bg-emerald-300 text-black font-extrabold text-xs inline-flex items-center gap-1.5 shadow-lg transition"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Cài đặt &amp; Khởi động lại</span>
                      </button>
                    ) : updateStatus?.phase === 'available' ? (
                      <button
                        type="button"
                        onClick={() => void handleDownloadUpdate()}
                        className="px-4 py-2 rounded-full bg-white hover:bg-zinc-100 text-black font-bold text-xs inline-flex items-center gap-1.5 shadow transition"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{isDesktop ? 'Tải bản cập nhật' : 'Mở trang tải bản Windows'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={checking || phase === 'downloading' || !updateStatus?.feedTarget}
                        onClick={() => void handleCheckUpdateNow()}
                        data-testid="check-for-updates-btn"
                        className="px-3.5 py-2 rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-50 font-bold text-xs inline-flex items-center gap-1.5 transition"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
                        />
                        <span>Kiểm tra cập nhật</span>
                      </button>
                    )}
                  </div>
                </div>

                {updateStatus?.releaseNotes &&
                  (updateStatus.phase === 'available' ||
                    updateStatus.phase === 'downloading' ||
                    updateStatus.phase === 'downloaded') && (
                    <div className="p-3 rounded-xl bg-black/35 border border-emerald-400/20 text-xs text-zinc-200">
                      <div className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-300 mb-1">
                        Nội dung bản cập nhật v{updateStatus.availableVersion}
                      </div>
                      <p className="text-[11.5px] text-zinc-300 whitespace-pre-line">
                        {updateStatus.releaseNotes}
                      </p>
                    </div>
                  )}

                {updateStatus?.phase === 'downloading' && (
                  <div className="space-y-1">
                    <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        style={{ width: `${Math.min(100, updateStatus.downloadPercent || 0)}%` }}
                        className="h-full bg-emerald-400 transition-all duration-300"
                      />
                    </div>
                    <div className="flex justify-between text-[10.5px] font-mono-dsp text-zinc-400">
                      <span>{Math.round(updateStatus.downloadPercent || 0)}%</span>
                      <span>
                        {updateStatus.bytesPerSecond
                          ? `${formatBytes(updateStatus.bytesPerSecond)}/s`
                          : ''}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Multi-Machine Update Feed Configuration */}
              <div className="p-4 rounded-2xl bg-[#14141A] border border-white/[0.06] space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white">
                      Nguồn cập nhật
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      {feedProviderInput === 'github'
                        ? 'Dùng kho GitHub công khai nơi bạn đăng bản phát hành AuraMix.'
                        : 'Nhập địa chỉ thư mục chứa latest.yml trên máy chủ cập nhật.'}
                    </p>
                  </div>
                  {releasePage && (
                    <a href={releasePage} target="_blank" rel="noopener noreferrer"
                      className="text-xs text-emerald-300 inline-flex items-center gap-1.5">
                      <ExternalLink className="w-3.5 h-3.5" />
                      {feedProviderInput === 'github' ? 'Mở GitHub Releases' : 'Mở Web Portal'}
                    </a>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    aria-label="Loại nguồn cập nhật"
                    value={feedProviderInput}
                    onChange={(e) => {
                      const provider = e.target.value as 'github' | 'generic';
                      setFeedProviderInput(provider);
                      setFeedTargetInput(provider === updateStatus?.feedProvider ? updateStatus.feedTarget : '');
                    }}
                    className="h-9 px-3 rounded-xl bg-[#1C1C24] border border-white/10 text-xs text-white outline-none"
                  >
                    <option value="github">GitHub Releases (owner/repo)</option>
                    <option value="generic">Custom Server URL (https://...)</option>
                  </select>

                  <input
                    type="text"
                    aria-label="Địa chỉ nguồn cập nhật"
                    value={feedTargetInput}
                    onChange={(e) => setFeedTargetInput(e.target.value)}
                    placeholder={
                      feedProviderInput === 'github'
                        ? 'tên-chủ-kho/auramix-releases hoặc URL GitHub'
                        : 'Ví dụ: https://releases.yourdomain.com/win/'
                    }
                    className="sm:col-span-2 h-9 px-3 rounded-xl bg-[#1C1C24] border border-white/10 focus:border-white/25 text-xs text-white placeholder-zinc-500 outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {isDesktop && <div className="flex items-center gap-4 text-xs text-zinc-300">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={updateStatus?.autoDownload ?? true}
                        onChange={(e) =>
                          void handleSaveUpdaterConfig({ autoDownload: e.target.checked })
                        }
                        className="rounded accent-white"
                      />
                      <span>Tự tải nền</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={updateStatus?.autoInstallOnQuit ?? true}
                        onChange={(e) =>
                          void handleSaveUpdaterConfig({ autoInstallOnQuit: e.target.checked })
                        }
                        className="rounded accent-white"
                      />
                      <span>Tự cài khi thoát app</span>
                    </label>
                  </div>}

                  <button
                    type="button"
                    onClick={() =>
                      void handleSaveUpdaterConfig({
                        feedProvider: feedProviderInput,
                        feedTarget: feedTargetInput.trim(),
                      })
                    }
                    className="px-3.5 py-1.5 rounded-xl bg-white/[0.1] hover:bg-white/[0.18] border border-white/15 text-xs font-semibold text-white transition"
                  >
                    Lưu nguồn cập nhật
                  </button>
                </div>
              </div>

              {/* YouTube Audio Extractor Live Self-Updater */}
              <div className="p-4 rounded-2xl bg-[#14141A] border border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-white flex items-center gap-2">
                    <span>Bộ giải mã luồng nhạc YouTube (yt-dlp Core)</span>
                    <span className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[10px] font-mono-dsp text-emerald-300">
                      {storageStatus?.ytDlpVersion || 'Active'}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Tự động cập nhật lõi giải mã âm thanh độc lập giúp phát nhạc luôn mượt kể cả
                    khi YouTube đổi thuật toán
                  </p>
                </div>

                <button
                  type="button"
                  disabled={updatingExtractor}
                  onClick={() => void handleUpdateExtractor()}
                  className="px-3.5 py-2 rounded-xl bg-[#1F1F29] hover:bg-[#2A2A37] border border-white/10 text-xs font-semibold text-white inline-flex items-center gap-1.5 transition"
                >
                  {updatingExtractor ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
                  )}
                  <span>Cập nhật lõi giải mã</span>
                </button>
              </div>
            </>
          )}

          {tab === 'plugins' && (
            <div className="space-y-2.5">
              <PluginToggleRow
                icon={<ShieldCheck className="w-4 h-4 text-emerald-400" />}
                title="SponsorBlock Auto-Skip"
                badge="sponsor.ajay.app"
                description="Tự động phát hiện và tua qua đoạn hội thoại đầu MV, quảng cáo hoặc đoạn trống cuối video YouTube (hiển thị vạch xanh lá trên thanh tiến trình)."
                checked={sponsorBlockEnabled}
                onChange={setSponsorBlockEnabled}
              />

              <PluginToggleRow
                icon={<Radio className="w-4 h-4 text-amber-300" />}
                title="Endless Vibe Auto-Radio"
                badge="Automix"
                description="Khi phát tới bài cuối cùng trong hàng chờ, tự động tìm và DJ-mix liên tục các bài hát cùng tâm trạng, ca sĩ & khóa nhạc."
                checked={vibeRadioEnabled}
                onChange={setVibeRadioEnabled}
              />

              <PluginToggleRow
                icon={<Activity className="w-4 h-4 text-cyan-300" />}
                title="Live 60fps Audio Spectrum"
                badge="GPU Canvas"
                description="Hiển thị sóng phổ tần số âm thanh thời gian thực ngay trên thanh phát nhạc với 0% tải CPU khi tạm dừng."
                checked={visualizerEnabled}
                onChange={setVisualizerEnabled}
              />

              <PluginToggleRow
                icon={<Sparkles className="w-4 h-4 text-violet-300" />}
                title="Session Auto-Resume"
                badge="Persistence"
                description="Tự động lưu và khôi phục bài hát vừa nghe, hàng chờ, âm lượng và cấu hình EQ/8D/Reverb sau mỗi lần khởi động lại máy."
                checked={sessionResumeEnabled}
                onChange={setSessionResumeEnabled}
              />

              <PluginToggleRow
                icon={<Volume2 className="w-4 h-4 text-rose-300" />}
                title="Mastering Loudness Normalization"
                badge="LUFS"
                description="Tự động cân bằng độ lớn âm thanh đồng đều giữa các nguồn nhạc khác nhau mà không gây méo tiếng."
                checked={loudnessNormalization}
                onChange={(next) => updateDsp({ loudnessNormalization: next })}
              />

              {isDesktop && (
                <>
                  <PluginToggleRow
                    icon={<HardDrive className="w-4 h-4 text-indigo-300" />}
                    title="Thu nhỏ xuống Khay hệ thống (Minimize to Tray)"
                    badge="Desktop"
                    description="Khi bấm nút Đóng cửa sổ (X), ứng dụng thu gọn xuống khay hệ thống góc phải Windows để nhạc tiếp tục phát."
                    checked={updateStatus?.minimizeToTray ?? true}
                    onChange={(next) => void handleSaveUpdaterConfig({ minimizeToTray: next })}
                  />

                  <PluginToggleRow
                    icon={<RefreshCw className="w-4 h-4 text-sky-300" />}
                    title="Khởi động cùng Windows (Launch on Startup)"
                    badge="Desktop"
                    description="Tự động mở sẵn AuraMix khi đăng nhập vào máy tính."
                    checked={updateStatus?.launchOnStartup ?? false}
                    onChange={(next) => void handleSaveUpdaterConfig({ launchOnStartup: next })}
                  />
                </>
              )}
            </div>
          )}

          {tab === 'backup' && (
            <div className="space-y-3">
              <div className="p-4 rounded-2xl bg-[#14141A] border border-white/[0.06] space-y-3">
                <div>
                  <div className="text-xs font-bold text-white">
                    Sao lưu &amp; Chuyển máy toàn bộ Thư viện (.auramix.json)
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Bao gồm toàn bộ Playlists, điểm cắt chuyển bài DJ Mix tùy chỉnh, danh sách bài
                    hát Yêu thích và cấu hình âm thanh EQ/FX.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleExportBackup()}
                    className="px-4 py-2 rounded-xl bg-white text-black hover:bg-zinc-200 font-bold text-xs inline-flex items-center gap-1.5 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Xuất file Sao lưu (.json)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => restoreInputRef.current?.click()}
                    className="px-4 py-2 rounded-xl bg-[#1F1F28] hover:bg-[#2A2A36] border border-white/12 text-white font-semibold text-xs inline-flex items-center gap-1.5 transition"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
                    <span>Khôi phục từ file Sao lưu</span>
                  </button>

                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        void handleImportBackupFile(f);
                        e.target.value = '';
                      }
                    }}
                  />
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#14141A] border border-white/[0.06] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-white">
                      Bộ nhớ đệm Âm thanh tốc độ cao (Disk Stream Cache)
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      Đang lưu{' '}
                      <strong className="text-white">
                        {storageStatus?.audioCacheFiles ?? 0} bài nhạc
                      </strong>{' '}
                      ({formatBytes(storageStatus?.audioCacheBytes ?? 0)} / giới hạn tự dọn 500 MB
                      LRU) giúp phát lại trong &lt; 10ms.
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={clearingCache}
                    onClick={() => void handleClearAudioCache()}
                    className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Dọn bộ nhớ đệm</span>
                  </button>
                </div>

                {storageStatus?.dataDir && (
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/[0.05] text-[10.5px] font-mono-dsp text-zinc-400 break-all">
                    Thư mục dữ liệu bền vững: {storageStatus.dataDir}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                ['Space', 'Phát / Tạm dừng nhạc'],
                ['← / →', 'Tua lùi / Tua tới 5 giây'],
                ['Shift + ← / →', 'Tua nhanh 15 giây'],
                ['↑ / ↓', 'Tăng / Giảm âm lượng 5%'],
                ['M', 'Tắt tiếng / Bật tiếng (Mute)'],
                ['L', 'Thả tim / Bỏ thích bài đang phát'],
                ['N / P', 'Chuyển bài kế (Live Mix) / Bài trước'],
                ['F', 'Bật / Tắt sân khấu Full-Screen Cover-Flow'],
                ['8', 'Bật / Tắt âm thanh vòm xoay 8D Audio'],
                ['T', 'Mở TikTok Studio (Nghe & Tải Nhạc/Video TikTok)'],
                ['E', 'Mở bàn Equalizer, Reverb, Delay & Discord'],
                ['Q', 'Mở danh sách Hàng chờ & Lịch sử phát'],
                ['B', 'Đặt điểm lặp đoạn A–B Loop'],
                ['Ctrl + K', 'Mở bảng lệnh nhanh Command Palette'],
                ['Media Keys', 'Phím cứng Play/Next/Prev toàn hệ thống'],
              ].map(([keyLabel, desc]) => (
                <div
                  key={keyLabel}
                  className="px-3 py-2.5 rounded-xl bg-[#14141A] border border-white/[0.06] flex items-center justify-between gap-2"
                >
                  <span className="text-xs text-zinc-300">{desc}</span>
                  <kbd className="px-2 py-0.5 rounded-lg bg-white/[0.08] border border-white/15 text-[10.5px] font-mono-dsp font-bold text-white shrink-0">
                    {keyLabel}
                  </kbd>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
