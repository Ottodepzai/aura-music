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
  Globe,
  HardDrive,
  Headphones,
  Keyboard,
  Loader2,
  Puzzle,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore, type SettingsModalTab } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import {
  flushListenBrainzQueue,
  getListenBrainzConfig,
  saveListenBrainzConfig,
  validateListenBrainzToken,
} from '../utils/listenbrainz';
import { isAuraThemePreset } from '../utils/themeEngine';
import { isStandalone } from '../standalone/bridge';
import {
  getWebUpdateProgress,
  installWebBundleUpdate,
  subscribeWebUpdateProgress,
  type WebUpdateProgress,
} from '../standalone/updater';

const ReleaseNotes = React.lazy(() => import('./ReleaseNotes'));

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
    language,
    setLanguage,
    setMobileConnectOpen,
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
      language: s.language,
      setLanguage: s.setLanguage,
      setMobileConnectOpen: s.setMobileConnectOpen,
    }))
  );

  const [storageStatus, setStorageStatus] = useState<SystemStorageStatus | null>(null);
  const [feedProviderInput, setFeedProviderInput] = useState<'github' | 'generic'>('github');
  const [feedTargetInput, setFeedTargetInput] = useState('');
  const [updatingExtractor, setUpdatingExtractor] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [syncingEnv, setSyncingEnv] = useState(false);
  const [showCustomEnvForm, setShowCustomEnvForm] = useState(false);
  const [customOriginInput, setCustomOriginInput] = useState('');
  const [spotifyIdInput, setSpotifyIdInput] = useState('');
  const [spotifySecretInput, setSpotifySecretInput] = useState('');
  const [lbConfig, setLbConfig] = useState(() => getListenBrainzConfig());
  const [lbTokenInput, setLbTokenInput] = useState(() => getListenBrainzConfig().token);
  const [lbValidating, setLbValidating] = useState(false);
  const [lbResult, setLbResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [webUpdate, setWebUpdate] = useState<WebUpdateProgress>(() => getWebUpdateProgress());
  const restoreInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    return subscribeWebUpdateProgress(setWebUpdate);
  }, [open]);

  const refreshAllStatus = async () => {
    try {
      const [sysResp, updResp] = await Promise.all([
        fetch('/api/system/status'),
        fetch('/api/updater/status'),
      ]);
      if (sysResp.ok) {
        const sys = (await sysResp.json()) as SystemStorageStatus;
        setStorageStatus(sys);
        if (sys.machineEnv?.originSource === 'custom-env' && sys.machineEnv.publicOrigin) {
          setCustomOriginInput(sys.machineEnv.publicOrigin);
        } else {
          setCustomOriginInput('');
        }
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

  const handleSyncMachineEnv = async (opts: { forceAutoOrigin?: boolean; saveCustom?: boolean }) => {
    if (syncingEnv) return;
    setSyncingEnv(true);
    try {
      const payload: Record<string, unknown> = opts.saveCustom
        ? {
            publicOrigin: customOriginInput.trim() || null,
            forceAutoOrigin: !customOriginInput.trim(),
            ...(spotifyIdInput.trim() ? { spotifyClientId: spotifyIdInput.trim() } : {}),
            ...(spotifySecretInput.trim() ? { spotifyClientSecret: spotifySecretInput.trim() } : {}),
          }
        : {
            rescanOnly: true,
            forceAutoOrigin: Boolean(opts.forceAutoOrigin),
          };
      const resp = await fetch('/api/system/auto-env', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        machineEnv?: SystemStorageStatus['machineEnv'];
      };
      if (!resp.ok || !json.machineEnv) {
        throw new Error(json.error || 'Auto-env failed');
      }
      setStorageStatus((prev) => (prev ? { ...prev, machineEnv: json.machineEnv } : prev));
      if (json.machineEnv.originSource === 'custom-env' && json.machineEnv.publicOrigin) {
        setCustomOriginInput(json.machineEnv.publicOrigin);
      } else {
        setCustomOriginInput('');
      }
      setSpotifySecretInput('');
      showToast(
        tx(
          language,
          `✓ Đã tự nhận diện & ghi vào tệp .env của máy ${json.machineEnv.hostname}!`,
          `✓ Auto-detected & synced .env for ${json.machineEnv.hostname}!`
        )
      );
    } catch (err) {
      showToast(
        err instanceof Error && err.message.includes('https://')
          ? tx(
              language,
              'Địa chỉ AURAMIX_PUBLIC_ORIGIN tùy chỉnh phải bắt đầu bằng https://',
              'Custom AURAMIX_PUBLIC_ORIGIN must start with https://'
            )
          : tx(
              language,
              'Không thể cập nhật biến môi trường lúc này',
              'Could not update environment configuration right now'
            )
      );
    } finally {
      setSyncingEnv(false);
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
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          for (const r of regs) {
            await r.update().catch(() => {});
          }
        } catch {
          // ServiceWorker API is unavailable inside embedded WebViews.
        }
      }
      const resp = await fetch('/api/updater/check', { method: 'POST' });
      if (!resp.ok) {
        const failure = (await resp.json().catch(() => null)) as { error?: string } | null;
        if (failure?.error) {
          showToast(failure.error);
          return;
        }
        throw new Error();
      }
      const st = (await resp.json()) as AppUpdateStatus;
      setUpdateStatus(st);
      if (st.phase === 'available' || st.phase === 'downloading' || st.phase === 'downloaded') {
        showToast(
          tx(
            language,
            `Đã tìm thấy bản cập nhật mới v${st.availableVersion}!`,
            `Found new update v${st.availableVersion}!`
          )
        );
      } else if (st.phase === 'not-available') {
        showToast(
          tx(
            language,
            'Ứng dụng đang ở phiên bản mới nhất!',
            'You are already on the latest version!'
          )
        );
      } else if (st.phase === 'error') {
        showToast(
          st.errorMessage ||
            tx(language, 'Không thể kiểm tra cập nhật.', 'Could not check for updates.')
        );
      }
    } catch {
      showToast(
        tx(
          language,
          'Không thể kết nối tới máy chủ cập nhật',
          'Could not connect to the update server'
        )
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDownloadUpdate = async () => {
    try {
      if (!isDesktop) {
        if (updateStatus && updateStatus.feedProvider !== 'pwa') {
          if (isIosDevice && iosIpaAsset?.url) {
            showToast(
              tx(
                language,
                `Đang tải ${iosIpaAsset.name}. Sau khi xong, mở Tệp → chia sẻ tới Sideloadly để cài v${updateStatus.availableVersion}.`,
                `Downloading ${iosIpaAsset.name}. When done, open Files → share to Sideloadly to install v${updateStatus.availableVersion}.`
              )
            );
            window.location.href = iosIpaAsset.url;
            return;
          }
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

  const handleInstallOnDevice = async () => {
    if (webUpdate.active) return;
    try {
      showToast(
        tx(
          language,
          `Đang tải bản cập nhật v${updateStatus?.availableVersion} và cài trực tiếp trên máy…`,
          `Downloading v${updateStatus?.availableVersion} and installing directly on this device…`
        )
      );
      const result = await installWebBundleUpdate();
      showToast(
        tx(
          language,
          `Đã cài v${result.version}! AuraMix đang khởi động lại với bản mới.`,
          `Installed v${result.version}! AuraMix is restarting with the new version.`
        )
      );
      // Native shell reloads the WebView right after resolving; this is a fallback if it does not.
      window.setTimeout(() => {
        window.location.reload();
      }, 3000);
    } catch (err) {
      const reason = err instanceof Error && err.message ? ` (${err.message})` : '';
      showToast(
        tx(
          language,
          `Cập nhật trực tiếp thất bại${reason}. Bạn có thể tải bản IPA để cài bằng Sideloadly.`,
          `Direct update failed${reason}. You can still download the IPA and install it with Sideloadly.`
        )
      );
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
      const st = useAuraStore.getState();
      const enriched: LibraryBackupPayload = {
        ...data,
        settings: {
          dsp: st.dsp,
          themePreset: st.themePreset,
          reduceMotion: st.reduceMotion,
          clickMixStyle: st.clickMixStyle,
          clickMixHotDrop: st.clickMixHotDrop,
          sponsorBlockEnabled: st.sponsorBlockEnabled,
          vibeRadioEnabled: st.vibeRadioEnabled,
          visualizerEnabled: st.visualizerEnabled,
          sessionResumeEnabled: st.sessionResumeEnabled,
          language: st.language,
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
      showToast(
        tx(
          language,
          '✓ Đã xuất tệp sao lưu toàn bộ thư viện, lời nhạc & cài đặt (.auramix.json)!',
          '✓ Exported full library, custom lyrics & settings backup (.auramix.json)!'
        )
      );
    } catch {
      showToast(tx(language, 'Xuất bản sao lưu thất bại', 'Failed to export backup'));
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
        importedLyrics?: number;
        importedMappings?: number;
      };
      if (parsed.settings && typeof parsed.settings === 'object') {
        const s = parsed.settings as Record<string, unknown>;
        const st = useAuraStore.getState();
        if (s.dsp && typeof s.dsp === 'object') {
          st.updateDsp(s.dsp as Partial<typeof st.dsp>);
        }
        if (isAuraThemePreset(s.themePreset)) {
          st.setThemePreset(s.themePreset);
        }
        if (typeof s.reduceMotion === 'boolean') st.setReduceMotion(s.reduceMotion);
        if (
          s.clickMixStyle === 'auto' ||
          s.clickMixStyle === 'silk' ||
          s.clickMixStyle === 'club' ||
          s.clickMixStyle === 'dub' ||
          s.clickMixStyle === 'vinyl' ||
          s.clickMixStyle === 'off'
        ) {
          st.setClickMixStyle(s.clickMixStyle);
        }
        if (typeof s.clickMixHotDrop === 'boolean') st.setClickMixHotDrop(s.clickMixHotDrop);
        if (typeof s.sponsorBlockEnabled === 'boolean') {
          st.setSponsorBlockEnabled(s.sponsorBlockEnabled);
        }
        if (typeof s.vibeRadioEnabled === 'boolean') st.setVibeRadioEnabled(s.vibeRadioEnabled);
        if (typeof s.visualizerEnabled === 'boolean') st.setVisualizerEnabled(s.visualizerEnabled);
        if (typeof s.sessionResumeEnabled === 'boolean') {
          st.setSessionResumeEnabled(s.sessionResumeEnabled);
        }
      }
      await Promise.all([fetchPlaylists(), fetchFavorites()]);
      const lrcNote =
        report.importedLyrics && report.importedLyrics > 0
          ? tx(language, `, ${report.importedLyrics} lời .lrc`, `, ${report.importedLyrics} custom LRC`)
          : '';
      showToast(
        tx(
          language,
          `✓ Đã khôi phục ${report.importedPlaylists} playlists, ${report.importedFavorites} bài Yêu thích${lrcNote}!`,
          `✓ Restored ${report.importedPlaylists} playlists, ${report.importedFavorites} Favorites${lrcNote}!`
        )
      );
    } catch {
      showToast(tx(language, 'Tệp sao lưu không hợp lệ', 'Invalid backup file'));
    }
  };

  const tabs: Array<{ id: SettingsModalTab; label: string; icon: React.ReactNode }> = [
    {
      id: 'updater',
      label: tx(language, 'Cập nhật & Ngôn ngữ', 'Updates & Language'),
      icon: <RefreshCw className="w-3.5 h-3.5" />,
    },
    {
      id: 'plugins',
      label: tx(language, 'Tiện ích (Plugins)', 'Smart Plugins'),
      icon: <Puzzle className="w-3.5 h-3.5" />,
    },
    {
      id: 'backup',
      label: tx(language, 'Sao lưu & Bộ nhớ', 'Backup & Storage'),
      icon: <Database className="w-3.5 h-3.5" />,
    },
    {
      id: 'shortcuts',
      label: tx(language, 'Phím tắt', 'Shortcuts'),
      icon: <Keyboard className="w-3.5 h-3.5" />,
    },
  ];

  const appVer = updateStatus?.appVersion || storageStatus?.appVersion;
  const isDesktop = Boolean(updateStatus?.isDesktop || storageStatus?.isDesktop);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isIosDevice = /AuraMixIOS|iPad|iPhone|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
  const iosIpaAsset = updateStatus?.releaseAssets?.find((a) => /^AuraMix-iOS-.*\.ipa$/i.test(a.name)) ?? null;
  const webDistAsset = updateStatus?.releaseAssets?.find((a) => /^AuraMix-WebDist-.*\.zip$/i.test(a.name)) ?? null;
  const canDirectInstall = isIosDevice && isStandalone() && Boolean(webDistAsset);
  const phase = updateStatus?.phase ?? 'idle';
  const checking = checkingUpdate || phase === 'checking';
  const titles = {
    idle: updateStatus?.feedTarget
      ? tx(language, 'Sẵn sàng kiểm tra cập nhật', 'Ready to check for updates')
      : tx(language, 'Chọn nguồn cập nhật', 'Configure update source'),
    checking: tx(language, 'Đang kiểm tra phiên bản…', 'Checking for updates…'),
    'not-available': tx(language, 'Bạn đang dùng phiên bản mới nhất', 'AuraMix is up to date'),
    available: tx(
      language,
      `Có bản cập nhật v${updateStatus?.availableVersion}`,
      `Update v${updateStatus?.availableVersion} is available`
    ),
    downloading: tx(
      language,
      `Đang tải v${updateStatus?.availableVersion}`,
      `Downloading v${updateStatus?.availableVersion}`
    ),
    downloaded: tx(
      language,
      `Bản v${updateStatus?.availableVersion} đã sẵn sàng cài đặt`,
      `v${updateStatus?.availableVersion} is ready to install`
    ),
    error: tx(language, 'Chưa thể cập nhật AuraMix', 'Update check encountered an issue'),
  };
  let releasePage = '';
  try {
    releasePage = getReleasePage(feedProviderInput, feedTargetInput);
  } catch {
    /* incomplete draft */
  }
  const detail =
    phase === 'error'
      ? updateStatus?.errorMessage
      : !updateStatus?.feedTarget
        ? tx(
            language,
            'Nhập tên kho GitHub ở mục Nguồn cập nhật rồi bấm Lưu.',
            'Enter a GitHub repository in Update Source below and click Save.'
          )
        : phase === 'downloaded' && updateStatus.autoInstallOnQuit
          ? tx(
              language,
              'Bạn có thể cài ngay hoặc thoát hẳn AuraMix để tự cài.',
              'Install & restart now, or quit AuraMix to update automatically.'
            )
          : checking
            ? updateStatus.feedTarget
            : updateStatus.lastCheckedAt
              ? tx(
                  language,
                  `Kiểm tra gần nhất lúc ${new Date(updateStatus.lastCheckedAt).toLocaleString('vi-VN')}`,
                  `Last checked at ${new Date(updateStatus.lastCheckedAt).toLocaleString('en-US')}`
                )
              : isDesktop
                ? tx(
                    language,
                    'AuraMix tự kiểm tra khi mở và lặp lại mỗi 30 phút.',
                    'AuraMix checks on launch and every 30 minutes automatically.'
                  )
                : tx(
                    language,
                    'Đang chạy chế độ Web / Di động PWA (iOS & Android).',
                    'Running in Web / Mobile PWA mode (iOS & Android).'
                  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-2.5 sm:p-5 select-none"
      onClick={() => setOpen(false)}
    >
      <div
        data-testid="settings-update-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90dvh] bg-[#0D0D12] border border-white/[0.1] rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-white/[0.07] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display font-extrabold text-sm sm:text-lg text-white">
                {tx(language, 'Cài đặt AuraMix & Cập nhật', 'AuraMix Studio Hub & Auto-Update')}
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
                {isDesktop ? 'Desktop Native (.exe)' : 'Web / Mobile PWA'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
              {tx(
                language,
                'Ngôn ngữ Tiếng Việt / English, kết nối iOS & Android, tự động cập nhật & sao lưu',
                'Vietnamese / English language, iOS & Android QR connect, auto-update & backup'
              )}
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
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {tab === 'updater' && (
            <>
              {/* Bilingual Language Switcher + Mobile iOS/Android QR Quick Card */}
              <div className="p-4 rounded-2xl bg-[#14141A] border border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center shrink-0">
                    <Globe className="w-4.5 h-4.5 text-[var(--aura-accent)]" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-[13px] font-bold text-white">
                      {tx(language, 'Ngôn ngữ giao diện & Di động', 'Interface Language & Mobile App')}
                    </div>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {tx(
                        language,
                        'Chuyển đổi tức thì Tiếng Việt / English và mở mã QR cho iOS & Android',
                        'Switch instantly between Tiếng Việt / English and open iOS & Android QR'
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="inline-flex p-1 rounded-xl bg-[#1C1C24] border border-white/10">
                    <button
                      type="button"
                      data-testid="settings-lang-vi"
                      onClick={() => setLanguage('vi')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        language === 'vi' ? 'bg-white text-black shadow' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Tiếng Việt
                    </button>
                    <button
                      type="button"
                      data-testid="settings-lang-en"
                      onClick={() => setLanguage('en')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        language === 'en' ? 'bg-white text-black shadow' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      English
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="settings-open-mobile-qr-btn"
                    onClick={() => {
                      setOpen(false);
                      setMobileConnectOpen(true);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 font-bold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>{tx(language, 'QR iOS / Android', 'iOS / Android QR')}</span>
                  </button>
                </div>
              </div>

              {updateStatus?.storeManaged && (
                <div className="p-4 rounded-2xl bg-[#14141A] border border-white/[0.06]">
                  <h3 className="text-sm font-bold text-white">Microsoft Store</h3>
                  <p className="text-xs text-zinc-400 mt-1">
                    {tx(language,
                      'Mở Thư viện trong Microsoft Store để cập nhật AuraMix và bộ giải mã âm thanh.',
                      'Open Library in Microsoft Store to update AuraMix and its audio extractor.')}
                  </p>
                </div>
              )}
              {!updateStatus?.storeManaged && <>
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
                        <span>
                          {tx(language, 'Cài đặt & Khởi động lại', 'Install & Restart')}
                        </span>
                      </button>
                    ) : updateStatus?.phase === 'available' ? (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {canDirectInstall && (
                          <button
                            type="button"
                            onClick={() => void handleInstallOnDevice()}
                            disabled={webUpdate.active}
                            data-testid="ios-direct-update-btn"
                            className="px-4 py-2 rounded-full bg-emerald-400 hover:bg-emerald-300 disabled:opacity-60 text-black font-extrabold text-xs inline-flex items-center gap-1.5 shadow-lg transition"
                          >
                            {webUpdate.active ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Download className="w-3.5 h-3.5" />
                            )}
                            <span>{tx(language, 'Cập nhật ngay trên máy', 'Update on device')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDownloadUpdate()}
                          disabled={webUpdate.active}
                          className={`px-4 py-2 rounded-full font-bold text-xs inline-flex items-center gap-1.5 shadow transition disabled:opacity-50 ${
                            canDirectInstall
                              ? 'bg-white/10 text-white hover:bg-white/20 border border-white/15'
                              : 'bg-white text-black hover:bg-zinc-100'
                          }`}
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>
                            {isDesktop
                              ? tx(language, 'Tải bản cập nhật', 'Download Update')
                              : canDirectInstall
                                ? tx(language, 'Bản IPA (Sideloadly)', 'IPA (Sideloadly)')
                                : isIosDevice && iosIpaAsset
                                  ? tx(language, 'Tải bản iOS (.ipa)', 'Download iOS (.ipa)')
                                  : tx(language, 'Mở trang tải bản Windows', 'Open Windows Release')}
                          </span>
                        </button>
                      </div>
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
                        <span>{tx(language, 'Kiểm tra cập nhật', 'Check for Updates')}</span>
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
                        {tx(language, 'Nội dung bản cập nhật', 'Release notes')} v{updateStatus.availableVersion}
                      </div>
                      <React.Suspense fallback={null}>
                        <ReleaseNotes notes={updateStatus.releaseNotes} />
                      </React.Suspense>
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

                {(webUpdate.phase === 'downloading' || webUpdate.phase === 'installing') && (
                  <div className="space-y-1" data-testid="ios-web-update-progress">
                    <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        style={{
                          width: `${Math.round(
                            (webUpdate.phase === 'installing' ? 1 : webUpdate.progress) * 100
                          )}%`,
                        }}
                        className="h-full bg-emerald-400 transition-all duration-300"
                      />
                    </div>
                    <div className="flex justify-between text-[10.5px] font-mono-dsp text-zinc-400">
                      <span>
                        {webUpdate.phase === 'installing'
                          ? tx(language, 'Đang giải nén & cài đặt bản mới…', 'Unpacking & installing…')
                          : tx(language, 'Đang tải bản cập nhật về máy…', 'Downloading update on device…')}
                      </span>
                      <span>
                        {webUpdate.phase === 'installing'
                          ? tx(language, 'Cài đặt', 'Installing')
                          : `${Math.round(webUpdate.progress * 100)}%`}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-zinc-500">
                      {tx(
                        language,
                        'Sau khi cài xong, AuraMix sẽ tự khởi động lại — không cần Sideloadly.',
                        'AuraMix restarts automatically once installed — no Sideloadly needed.'
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Multi-Machine Update Feed Configuration */}
              <div className="p-4 rounded-2xl bg-[#14141A] border border-white/[0.06] space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white">
                      {tx(language, 'Nguồn cập nhật', 'Update Source')}
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      {feedProviderInput === 'github'
                        ? tx(
                            language,
                            'Dùng kho GitHub công khai nơi đăng bản phát hành AuraMix.',
                            'Public GitHub repository hosting official AuraMix releases.'
                          )
                        : tx(
                            language,
                            'Nhập địa chỉ thư mục chứa latest.yml trên máy chủ cập nhật.',
                            'Custom server URL hosting latest.yml and installer assets.'
                          )}
                    </p>
                  </div>
                  {releasePage && (
                    <a href={releasePage} target="_blank" rel="noopener noreferrer"
                      className="text-xs text-emerald-300 inline-flex items-center gap-1.5">
                      <ExternalLink className="w-3.5 h-3.5" />
                      {feedProviderInput === 'github'
                        ? tx(language, 'Mở GitHub Releases', 'Open GitHub Releases')
                        : tx(language, 'Mở Web Portal', 'Open Web Portal')}
                    </a>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    aria-label={tx(language, 'Loại nguồn cập nhật', 'Update source provider')}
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
                    aria-label={tx(language, 'Địa chỉ nguồn cập nhật', 'Update source target')}
                    value={feedTargetInput}
                    onChange={(e) => setFeedTargetInput(e.target.value)}
                    placeholder={
                      feedProviderInput === 'github'
                        ? tx(
                            language,
                            'tên-chủ-kho/auramix-releases hoặc URL GitHub',
                            'owner/repository or GitHub URL'
                          )
                        : tx(
                            language,
                            'Ví dụ: https://releases.yourdomain.com/win/',
                            'Example: https://releases.yourdomain.com/win/'
                          )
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
                      <span>{tx(language, 'Tự tải nền', 'Auto-download')}</span>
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
                      <span>{tx(language, 'Tự cài khi thoát app', 'Auto-install on quit')}</span>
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
                    {tx(language, 'Lưu nguồn cập nhật', 'Save Update Source')}
                  </button>
                </div>
              </div>

              {/* YouTube Audio Extractor Live Self-Updater */}
              <div className="p-4 rounded-2xl bg-[#14141A] border border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-white flex items-center gap-2">
                    <span>
                      {tx(
                        language,
                        'Bộ giải mã luồng nhạc YouTube (yt-dlp Core)',
                        'YouTube Audio Stream Extractor (yt-dlp Core)'
                      )}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[10px] font-mono-dsp text-emerald-300">
                      {storageStatus?.ytDlpVersion || 'Active'}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    {tx(
                      language,
                      'Tự động cập nhật lõi giải mã âm thanh độc lập giúp phát nhạc luôn mượt kể cả khi YouTube đổi thuật toán',
                      'Independently updates the audio extractor binary so streaming & downloads stay reliable'
                    )}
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
                  <span>{tx(language, 'Cập nhật lõi giải mã', 'Update Extractor')}</span>
                </button>
              </div>
              </>}
            </>
          )}

          {tab === 'plugins' && (
            <div className="space-y-2.5">
              <PluginToggleRow
                icon={<ShieldCheck className="w-4 h-4 text-emerald-400" />}
                title="SponsorBlock Auto-Skip"
                badge="sponsor.ajay.app"
                description={tx(
                  language,
                  'Tự động phát hiện và tua qua đoạn hội thoại đầu MV, quảng cáo hoặc đoạn trống cuối video YouTube (hiển thị vạch xanh lá trên thanh tiến trình).',
                  'Automatically detects and skips non-music intros, sponsors, and silent outros in YouTube MVs (shown in green on the progress bar).'
                )}
                checked={sponsorBlockEnabled}
                onChange={setSponsorBlockEnabled}
              />

              <PluginToggleRow
                icon={<Radio className="w-4 h-4 text-amber-300" />}
                title="Endless Vibe Auto-Radio"
                badge="Automix"
                description={tx(
                  language,
                  'Khi phát tới bài cuối cùng trong hàng chờ, tự động tìm và DJ-mix liên tục các bài hát cùng tâm trạng, ca sĩ & khóa nhạc.',
                  'When reaching the end of your queue, automatically discovers and DJ-mixes matching mood, artist & Camelot tracks.'
                )}
                checked={vibeRadioEnabled}
                onChange={setVibeRadioEnabled}
              />

              <PluginToggleRow
                icon={<Activity className="w-4 h-4 text-cyan-300" />}
                title="Live 60fps Audio Spectrum"
                badge="GPU Canvas"
                description={tx(
                  language,
                  'Hiển thị sóng phổ tần số âm thanh thời gian thực ngay trên thanh phát nhạc với 0% tải CPU khi tạm dừng.',
                  'Renders a real-time 60fps audio spectrum visualizer on the player dock with 0% CPU cost while paused.'
                )}
                checked={visualizerEnabled}
                onChange={setVisualizerEnabled}
              />

              <PluginToggleRow
                icon={<Sparkles className="w-4 h-4 text-violet-300" />}
                title="Session Auto-Resume"
                badge="Persistence"
                description={tx(
                  language,
                  'Tự động lưu và khôi phục bài hát vừa nghe, hàng chờ, âm lượng và cấu hình EQ/8D/Reverb sau mỗi lần mở lại ứng dụng.',
                  'Automatically saves and restores your last played song, queue, volume, and EQ/8D/Reverb configuration.'
                )}
                checked={sessionResumeEnabled}
                onChange={setSessionResumeEnabled}
              />

              <PluginToggleRow
                icon={<Volume2 className="w-4 h-4 text-rose-300" />}
                title="Mastering Loudness Normalization"
                badge="LUFS"
                description={tx(
                  language,
                  'Tự động cân bằng độ lớn âm thanh đồng đều giữa các nguồn nhạc khác nhau mà không gây méo tiếng.',
                  'Balances perceived loudness smoothly across heterogeneous music sources without clipping.'
                )}
                checked={loudnessNormalization}
                onChange={(next) => updateDsp({ loudnessNormalization: next })}
              />

              <div className="p-3.5 rounded-2xl bg-[#14141A] border border-white/[0.06] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                      <Headphones className="w-4 h-4 text-orange-300" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-[13px] font-bold text-white flex items-center gap-2">
                        <span>ListenBrainz Scrobbling</span>
                        <span className="px-1.5 py-0.5 rounded-md bg-white/[0.07] text-[9.5px] font-mono-dsp text-[var(--aura-accent)]">
                          Scrobble
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                        {tx(
                          language,
                          'Tự động ghi lại lịch sử nghe lên ListenBrainz (tương thích MusicBrainz) theo chuẩn "now playing" và scrobble; bài lỡ khi mất mạng sẽ được xếp hàng gửi lại sau.',
                          'Automatically scrobbles every listen to ListenBrainz (MusicBrainz-powered) with "now playing" updates; listens made offline are queued and sent later.'
                        )}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={lbConfig.enabled}
                    onClick={() => {
                      const next = !lbConfig.enabled;
                      if (next && !lbTokenInput.trim()) {
                        showToast(
                          tx(language, 'Hãy nhập ListenBrainz user token trước', 'Enter your ListenBrainz user token first')
                        );
                        return;
                      }
                      const saved = saveListenBrainzConfig({ token: lbTokenInput, enabled: next });
                      setLbConfig(saved);
                      if (saved.enabled) void flushListenBrainzQueue();
                      showToast(
                        saved.enabled
                          ? tx(language, '✓ Đã bật ListenBrainz scrobbling', '✓ ListenBrainz scrobbling enabled')
                          : tx(language, 'Đã tắt ListenBrainz', 'ListenBrainz disabled')
                      );
                    }}
                    className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${
                      lbConfig.enabled ? 'bg-white' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`absolute left-0.5 top-0.5 w-5 h-5 rounded-full transition-transform ${
                        lbConfig.enabled ? 'translate-x-5 bg-black' : 'translate-x-0 bg-white'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    value={lbTokenInput}
                    onChange={(e) => {
                      const next = e.target.value;
                      setLbTokenInput(next);
                      setLbResult(null);
                      if (lbConfig.enabled) setLbConfig(saveListenBrainzConfig({ token: next, enabled: next.trim().length > 0 }));
                    }}
                    placeholder={tx(language, 'Dán User Token từ listenbrainz.org…', 'Paste your user token from listenbrainz.org…')}
                    autoComplete="off"
                    spellCheck={false}
                    className="flex-1 h-9 px-3 rounded-xl bg-[#0D0D11] border border-white/10 text-xs text-white font-mono-dsp focus:outline-none focus:border-white/30"
                  />
                  <button
                    type="button"
                    disabled={lbValidating}
                    onClick={() => {
                      void (async () => {
                        const token = lbTokenInput.trim();
                        if (!token) {
                          setLbResult({ ok: false, message: tx(language, 'Chưa nhập token', 'Token is empty') });
                          return;
                        }
                        setLbValidating(true);
                        setLbResult(null);
                        const res = await validateListenBrainzToken(token);
                        setLbValidating(false);
                        if (res.valid) {
                          setLbResult({
                            ok: true,
                            message: tx(
                              language,
                              `✓ Token hợp lệ — ${res.userName ?? 'ListenBrainz'}`,
                              `✓ Valid token — ${res.userName ?? 'ListenBrainz'}`
                            ),
                          });
                        } else {
                          setLbResult({
                            ok: false,
                            message: res.message || res.error || tx(language, 'Token không hợp lệ', 'Invalid token'),
                          });
                        }
                      })();
                    }}
                    className="h-9 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/12 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
                  >
                    {lbValidating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                    <span>{tx(language, 'Kiểm tra', 'Validate')}</span>
                  </button>
                </div>

                {lbResult && (
                  <div
                    className={`text-[11px] font-semibold ${
                      lbResult.ok ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {lbResult.message}
                  </div>
                )}

                <a
                  href="https://listenbrainz.org/settings/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--aura-accent)] hover:underline"
                >
                  <span>{tx(language, 'Lấy User Token tại listenbrainz.org/settings', 'Get your user token at listenbrainz.org/settings')}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {isDesktop && (
                <>
                  <PluginToggleRow
                    icon={<HardDrive className="w-4 h-4 text-indigo-300" />}
                    title={tx(
                      language,
                      'Thu nhỏ xuống Khay hệ thống (Minimize to Tray)',
                      'Minimize to System Tray'
                    )}
                    badge="Desktop"
                    description={tx(
                      language,
                      'Khi bấm nút Đóng cửa sổ (X), ứng dụng thu gọn xuống khay hệ thống góc phải Windows để nhạc tiếp tục phát.',
                      'Closing the window minimizes AuraMix to the Windows system tray so music keeps playing.'
                    )}
                    checked={updateStatus?.minimizeToTray ?? true}
                    onChange={(next) => void handleSaveUpdaterConfig({ minimizeToTray: next })}
                  />

                  {!updateStatus?.storeManaged && <PluginToggleRow
                    icon={<RefreshCw className="w-4 h-4 text-sky-300" />}
                    title={tx(
                      language,
                      'Khởi động cùng Windows (Launch on Startup)',
                      'Launch on Windows Startup'
                    )}
                    badge="Desktop"
                    description={tx(
                      language,
                      'Tự động mở sẵn AuraMix khi đăng nhập vào máy tính.',
                      'Automatically starts AuraMix when signing in to Windows.'
                    )}
                    checked={updateStatus?.launchOnStartup ?? false}
                    onChange={(next) => void handleSaveUpdaterConfig({ launchOnStartup: next })}
                  />}
                </>
              )}
            </div>
          )}

          {tab === 'backup' && (
            <div className="space-y-3">
              <div className="p-4 rounded-2xl bg-[#14141A] border border-white/[0.06] space-y-3">
                <div>
                  <div className="text-xs font-bold text-white">
                    {tx(
                      language,
                      'Sao lưu & Chuyển máy toàn bộ Thư viện (.auramix.json)',
                      'Full Library Backup & Device Migration (.auramix.json)'
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    {tx(
                      language,
                      'Bao gồm toàn bộ Playlists, điểm cắt chuyển bài DJ Mix tùy chỉnh, danh sách bài hát Yêu thích và cấu hình âm thanh EQ/FX.',
                      'Includes all Playlists, custom DJ Mix transition cues, Favorite songs, and EQ/FX audio presets.'
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleExportBackup()}
                    className="px-4 py-2 rounded-xl bg-white text-black hover:bg-zinc-200 font-bold text-xs inline-flex items-center gap-1.5 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{tx(language, 'Xuất file Sao lưu (.json)', 'Export Backup (.json)')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => restoreInputRef.current?.click()}
                    className="px-4 py-2 rounded-xl bg-[#1F1F28] hover:bg-[#2A2A36] border border-white/12 text-white font-semibold text-xs inline-flex items-center gap-1.5 transition"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--aura-accent)]" />
                    <span>{tx(language, 'Khôi phục từ file Sao lưu', 'Restore from Backup')}</span>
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
                      {tx(
                        language,
                        'Bộ nhớ đệm Âm thanh tốc độ cao (Disk Stream Cache)',
                        'High-Speed Disk Audio Cache'
                      )}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      {tx(
                        language,
                        `Đang lưu ${storageStatus?.audioCacheFiles ?? 0} bài nhạc (${formatBytes(storageStatus?.audioCacheBytes ?? 0)} / giới hạn tự dọn 500 MB LRU) giúp phát lại trong < 10ms.`,
                        `Caching ${storageStatus?.audioCacheFiles ?? 0} tracks (${formatBytes(storageStatus?.audioCacheBytes ?? 0)} / 500 MB auto-pruned LRU) for <10ms instant replay.`
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={clearingCache}
                    onClick={() => void handleClearAudioCache()}
                    className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{tx(language, 'Dọn bộ nhớ đệm', 'Clear Cache')}</span>
                  </button>
                </div>

                {storageStatus?.dataDir && (
                  <div className="p-2.5 rounded-xl bg-black/40 border border-white/[0.05] text-[10.5px] font-mono-dsp text-zinc-400 break-all">
                    {tx(language, 'Thư mục dữ liệu bền vững', 'Persistent Data Directory')}:{' '}
                    {storageStatus.dataDir}
                  </div>
                )}
              </div>

              {/* Per-Machine Auto-Detected Environment (.env) */}
              <div
                data-testid="machine-auto-env-card"
                className="p-4 rounded-2xl bg-[#14141A] border border-white/[0.06] space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-white flex items-center gap-2">
                      <Globe className="w-3.5 h-3.5 text-teal-300" />
                      <span>
                        {tx(
                          language,
                          'Biến môi trường tự động theo máy (.env)',
                          'Auto-Detected Machine Environment (.env)'
                        )}
                      </span>
                      {storageStatus?.machineEnv?.hostname && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-mono-dsp text-emerald-300">
                          {storageStatus.machineEnv.hostname}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      {tx(
                        language,
                        'Tự động dò IP mạng Wi-Fi/LAN, cổng PORT, chứng chỉ HTTPS nội bộ và ghi đúng tệp .env riêng cho từng máy.',
                        'Automatically detects Wi-Fi/LAN IP, free ports, built-in HTTPS TLS, and writes the machine-specific .env file.'
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={syncingEnv}
                      onClick={() => void handleSyncMachineEnv({ forceAutoOrigin: true })}
                      className="px-3 py-1.5 rounded-xl bg-teal-400/15 hover:bg-teal-400/25 border border-teal-400/35 text-teal-200 text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                    >
                      {syncingEnv ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {tx(language, 'Tự nhận diện & ghi .env', 'Auto-Detect & Write .env')}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        setMobileConnectOpen(true);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                    >
                      <Smartphone className="w-3.5 h-3.5 text-teal-200" />
                      <span>{tx(language, 'Mã QR Điện thoại', 'Phone QR')}</span>
                    </button>
                  </div>
                </div>

                {storageStatus?.machineEnv && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono-dsp">
                    <div className="p-2.5 rounded-xl bg-black/40 border border-white/[0.05] truncate">
                      <span className="text-zinc-500">PORT / HTTPS: </span>
                      <span className="text-zinc-200">
                        {storageStatus.machineEnv.httpPort} /{' '}
                        {storageStatus.machineEnv.httpsPort ?? '—'}
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-black/40 border border-white/[0.05] truncate">
                      <span className="text-zinc-500">SPOTIFY: </span>
                      <span className="text-emerald-300">
                        {storageStatus.machineEnv.spotifyConfigured
                          ? tx(language, 'Web API Keys (.env)', 'Web API Keys (.env)')
                          : tx(language, 'Tự động (Public Parser)', 'Zero-Config Public Parser')}
                      </span>
                    </div>
                    <div className="sm:col-span-2 p-2.5 rounded-xl bg-black/40 border border-white/[0.05] break-all">
                      <span className="text-zinc-500">AURAMIX_PUBLIC_ORIGIN: </span>
                      <span className="text-teal-200">
                        {storageStatus.machineEnv.publicOrigin || '—'}
                      </span>
                    </div>
                    <div className="sm:col-span-2 p-2.5 rounded-xl bg-black/40 border border-white/[0.05] break-all">
                      <span className="text-zinc-500">
                        {tx(language, 'Tệp .env của máy', 'Machine .env Path')}:{' '}
                      </span>
                      <span className="text-zinc-300">{storageStatus.machineEnv.envFilePath}</span>
                    </div>
                  </div>
                )}

                <div className="pt-0.5">
                  <button
                    type="button"
                    onClick={() => setShowCustomEnvForm((v) => !v)}
                    className="text-[11px] font-semibold text-zinc-400 hover:text-white transition"
                  >
                    {showCustomEnvForm
                      ? tx(language, '▾ Ẩn tùy chỉnh nâng cao (.env)', '▾ Hide advanced .env overrides')
                      : tx(
                          language,
                          '▸ Tùy chỉnh nâng cao (Reverse Proxy / Spotify API Keys)',
                          '▸ Advanced overrides (Reverse Proxy / Spotify API Keys)'
                        )}
                  </button>

                  {showCustomEnvForm && (
                    <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={customOriginInput}
                        onChange={(e) => setCustomOriginInput(e.target.value)}
                        placeholder={tx(
                          language,
                          'AURAMIX_PUBLIC_ORIGIN (để trống = tự động theo IP máy)',
                          'AURAMIX_PUBLIC_ORIGIN (leave blank = auto-detect LAN IP)'
                        )}
                        className="sm:col-span-2 h-8.5 px-3 rounded-xl bg-[#1C1C24] border border-white/10 text-xs text-white placeholder-zinc-500 outline-none"
                      />
                      <input
                        type="text"
                        value={spotifyIdInput}
                        onChange={(e) => setSpotifyIdInput(e.target.value)}
                        placeholder="SPOTIFY_CLIENT_ID (optional)"
                        className="h-8.5 px-3 rounded-xl bg-[#1C1C24] border border-white/10 text-xs text-white placeholder-zinc-500 outline-none"
                      />
                      <input
                        type="password"
                        value={spotifySecretInput}
                        onChange={(e) => setSpotifySecretInput(e.target.value)}
                        placeholder="SPOTIFY_CLIENT_SECRET (optional)"
                        className="h-8.5 px-3 rounded-xl bg-[#1C1C24] border border-white/10 text-xs text-white placeholder-zinc-500 outline-none"
                      />
                      <div className="sm:col-span-2 flex justify-end">
                        <button
                          type="button"
                          disabled={syncingEnv}
                          onClick={() => void handleSyncMachineEnv({ saveCustom: true })}
                          className="px-3.5 py-1.5 rounded-xl bg-white text-black hover:bg-zinc-200 text-xs font-bold transition disabled:opacity-50"
                        >
                          {tx(language, 'Lưu vào .env của máy', 'Save to Machine .env')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'shortcuts' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                ['Space', tx(language, 'Phát / Tạm dừng nhạc', 'Play / Pause')],
                ['← / →', tx(language, 'Tua lùi / Tua tới 5 giây', 'Seek backward / forward 5s')],
                ['Shift + ← / →', tx(language, 'Tua nhanh 15 giây', 'Fast seek 15s')],
                ['↑ / ↓', tx(language, 'Tăng / Giảm âm lượng 5%', 'Volume Up / Down 5%')],
                ['M', tx(language, 'Tắt tiếng / Bật tiếng (Mute)', 'Mute / Unmute')],
                ['L', tx(language, 'Thả tim / Bỏ thích bài đang phát', 'Like / Unlike current song')],
                ['N / P', tx(language, 'Chuyển bài kế (Live Mix) / Bài trước', 'Next (Live Mix) / Previous')],
                ['F', tx(language, 'Bật / Tắt sân khấu Full-Screen', 'Toggle Full-Screen Stage')],
                ['V', tx(language, 'Bật / Tắt Aura Nebula Stage', 'Toggle Aura Nebula Stage')],
                ['8', tx(language, 'Bật / Tắt âm thanh xoay 8D Audio', 'Toggle 8D Spatial Audio')],
                ['T', tx(language, 'Mở TikTok Studio (Nghe & Tải TikTok)', 'Open TikTok Studio')],
                ['E', tx(language, 'Mở Equalizer, Reverb, Delay & Discord', 'Open EQ, Reverb, Delay & Discord')],
                ['Q', tx(language, 'Mở Hàng chờ & Lịch sử phát', 'Open Queue & History')],
                ['B', tx(language, 'Đặt điểm lặp đoạn A–B Loop', 'Cycle A–B Segment Loop')],
                ['S', tx(language, 'Bật / Tắt phát ngẫu nhiên (Shuffle)', 'Toggle Shuffle')],
                ['R', tx(language, 'Đổi chế độ lặp: Tắt → Tất cả → Một bài', 'Cycle Repeat: Off → All → One')],
                ['[ / ]', tx(language, 'Giảm / Tăng tốc độ phát 0.05×', 'Decrease / Increase playback speed 0.05×')],
                ['0', tx(language, 'Đặt tốc độ phát về 1.00× (chuẩn)', 'Reset playback speed to 1.00× (normal)')],
                ['Ctrl + K', tx(language, 'Mở bảng lệnh nhanh Command Palette', 'Open Command Palette')],
                ['Media Keys', tx(language, 'Phím cứng Play/Next/Prev toàn hệ thống', 'Global OS Media Keys')],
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
