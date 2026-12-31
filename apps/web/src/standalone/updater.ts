import { normalizeFeedTarget, type AppUpdateAsset, type AppUpdateStatus } from '@auramix/shared';
import { nativeFetch } from './bridge';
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
    // The iOS standalone app only needs the IPA; CI also publishes latest.yml for the desktop build.
    if (!assets.some((asset) => asset.name === 'latest.yml' || /^AuraMix-iOS-.*\.ipa$/i.test(asset.name ?? ''))) {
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
