import { normalizeFeedTarget, type AppUpdateAsset, type AppUpdateStatus } from '@auramix/shared';
import { hasNativeBridge, installWebUpdate, nativeFetch } from './bridge';
import { APP_VERSION } from './version';

const emptyRelease = { availableVersion: null, releaseDate: null, releaseNotes: null, releaseAssets: null };

const state: AppUpdateStatus = {
  isDesktop: false,
  appVersion: APP_VERSION,
  phase: 'idle',
  ...emptyRelease,
  feedProvider: 'github',
  feedTarget: 'Ottodepzai/aura-music',
  autoDownload: false,
  autoInstallOnQuit: false,
  minimizeToTray: false,
  launchOnStartup: false,
  lastCheckedAt: null,
  errorMessage: null,
};

export function getUpdateStatus(): AppUpdateStatus {
  return { ...state };
}

export async function checkForUpdate(): Promise<void> {
  if (state.phase === 'checking') return;
  Object.assign(state, emptyRelease, {
    phase: 'checking',
    lastCheckedAt: new Date().toISOString(),
    errorMessage: null,
  });
  try {
    if (!state.feedTarget) throw new Error('Hãy lưu nguồn cập nhật trước khi kiểm tra.');
    if (state.feedProvider !== 'github') {
      throw new Error('Chế độ độc lập trên iPhone chỉ hỗ trợ cập nhật từ GitHub Releases.');
    }
    const target = normalizeFeedTarget('github', state.feedTarget);
    const response = await nativeFetch(`https://api.github.com/repos/${target}/releases/latest`, {
      headers: { 'User-Agent': 'AuraMix-Updater', Accept: 'application/vnd.github+json' },
    });
    if (!response.ok) {
      throw new Error(`Nguồn cập nhật trả về HTTP ${response.status}. Kiểm tra địa chỉ và bản phát hành công khai.`);
    }
    const release = (await response.json()) as {
      tag_name?: string;
      body?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; url?: string; size?: number }>;
    };
    const version = String(release.tag_name ?? '').replace(/^v/, '');
    const assets = release.assets ?? [];
    // Standalone iOS installs AuraMix-WebDist-*.zip in place; CI also publishes the IPA and latest.yml.
    if (
      !assets.some(
        (asset) =>
          asset.name === 'latest.yml' ||
          /^AuraMix-iOS-.*\.ipa$/i.test(asset.name ?? '') ||
          /^AuraMix-WebDist-.*\.zip$/i.test(asset.name ?? '')
      )
    ) {
      throw new Error('Bản phát hành thiếu tệp cài đặt.');
    }
    const releaseAssets: AppUpdateAsset[] = assets
      .map((asset) => ({
        name: String(asset.name ?? ''),
        url: asset.browser_download_url ?? asset.url ?? '',
        size: asset.size,
      }))
      .filter((asset) => asset.name && asset.url);
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Nguồn cập nhật chưa có phiên bản ổn định hợp lệ.');
    const installed = APP_VERSION.split('.').map(Number);
    const firstDifference = version
      .split('.')
      .map((n, i) => Number(n) - (installed[i] ?? 0))
      .find((diff) => diff !== 0);
    if (firstDifference !== undefined && firstDifference > 0) {
      Object.assign(state, {
        phase: 'available',
        availableVersion: version,
        releaseNotes: release.body || null,
        releaseDate: release.published_at || null,
        releaseAssets,
      });
    } else {
      state.phase = 'not-available';
    }
  } catch (err) {
    state.phase = 'error';
    state.errorMessage =
      err instanceof TypeError || !(err instanceof Error)
        ? 'Không thể kết nối đến nguồn cập nhật. Vui lòng thử lại.'
        : err.message;
  }
}

export function configureUpdater(body: Record<string, unknown>): void {
  if (!('feedProvider' in body) && !('feedTarget' in body)) return;
  if (state.phase === 'checking') throw new Error('Hãy đợi lần kiểm tra hiện tại hoàn tất.');
  const provider = body.feedProvider ?? state.feedProvider;
  const target = body.feedTarget ?? state.feedTarget;
  if ((provider !== 'generic' && provider !== 'github') || typeof target !== 'string') {
    throw new Error('Nguồn cập nhật không hợp lệ.');
  }
  Object.assign(state, emptyRelease, {
    feedProvider: provider,
    feedTarget: normalizeFeedTarget(provider, target),
    phase: 'idle',
    errorMessage: null,
    lastCheckedAt: null,
  });
}

// MARK: - In-app iOS web bundle update (downloads AuraMix-WebDist-*.zip on device)

export interface WebUpdateProgress {
  active: boolean;
  phase: 'idle' | 'downloading' | 'installing' | 'done' | 'error';
  progress: number;
  version: string | null;
  error: string | null;
}

let webUpdateProgress: WebUpdateProgress = {
  active: false,
  phase: 'idle',
  progress: 0,
  version: null,
  error: null,
};
let webUpdateEventsInstalled = false;
const webUpdateListeners = new Set<(progress: WebUpdateProgress) => void>();

function emitWebUpdateProgress(patch: Partial<WebUpdateProgress>): void {
  webUpdateProgress = { ...webUpdateProgress, ...patch };
  const snapshot = { ...webUpdateProgress };
  webUpdateListeners.forEach((listener) => listener(snapshot));
}

export function getWebUpdateProgress(): WebUpdateProgress {
  return { ...webUpdateProgress };
}

function installWebUpdateEvents(): void {
  if (webUpdateEventsInstalled || typeof window === 'undefined') return;
  webUpdateEventsInstalled = true;
  window.addEventListener('auramix:web-update', (event: Event) => {
    const detail = (event as CustomEvent<{ phase?: string; progress?: number; version?: string }>).detail ?? {};
    const phase = detail.phase;
    if (phase === 'downloading') {
      emitWebUpdateProgress({
        active: true,
        phase: 'downloading',
        progress: Math.max(0, Math.min(1, Number(detail.progress) || 0)),
        version: detail.version ?? webUpdateProgress.version,
        error: null,
      });
    } else if (phase === 'installing') {
      emitWebUpdateProgress({ active: true, phase: 'installing', progress: 1, error: null });
    } else if (phase === 'done') {
      emitWebUpdateProgress({ active: false, phase: 'done', progress: 1, version: detail.version ?? webUpdateProgress.version, error: null });
    } else if (phase === 'error') {
      emitWebUpdateProgress({ active: false, phase: 'error', error: webUpdateProgress.error ?? 'Update failed' });
    }
  });
}

export function subscribeWebUpdateProgress(listener: (progress: WebUpdateProgress) => void): () => void {
  installWebUpdateEvents();
  webUpdateListeners.add(listener);
  listener({ ...webUpdateProgress });
  return () => {
    webUpdateListeners.delete(listener);
  };
}

export function findWebDistAsset(): AppUpdateAsset | null {
  return state.releaseAssets?.find((asset) => /^AuraMix-WebDist-.*\.zip$/i.test(asset.name)) ?? null;
}

export function canInstallWebUpdateOnDevice(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.__AURA_STANDALONE__ === true &&
    hasNativeBridge() &&
    Boolean(findWebDistAsset())
  );
}

export async function installWebBundleUpdate(): Promise<{ ok: boolean; version: string }> {
  const asset = findWebDistAsset();
  if (!asset) throw new Error('Bản phát hành không có gói cập nhật trên máy.');
  if (!hasNativeBridge()) throw new Error('Thiết bị không hỗ trợ cập nhật trực tiếp.');
  if (webUpdateProgress.active) throw new Error('Đang có bản cập nhật được cài đặt.');
  installWebUpdateEvents();
  const targetVersion = state.availableVersion ?? APP_VERSION;
  emitWebUpdateProgress({ active: true, phase: 'downloading', progress: 0, version: targetVersion, error: null });
  try {
    const result = await installWebUpdate(asset.url, targetVersion);
    emitWebUpdateProgress({ active: false, phase: 'done', progress: 1, version: result.version, error: null });
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emitWebUpdateProgress({ active: false, phase: 'error', error: message });
    throw err;
  }
}
