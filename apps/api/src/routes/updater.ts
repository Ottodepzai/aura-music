import { normalizeFeedTarget, type AppUpdateAsset, type AppUpdateStatus } from '@auramix/shared';
import { Hono } from 'hono';
import { load as parseYaml } from 'js-yaml';
import { appVersion } from '../appVersion.js';

type Action = 'status' | 'check' | 'download' | 'install' | 'config';
export type DesktopUpdaterBridgeHandler = (action: Action, body?: Record<string, unknown>) => Promise<AppUpdateStatus>;

let desktopBridge: DesktopUpdaterBridgeHandler | null = null;
export function registerDesktopUpdaterBridge(handler: DesktopUpdaterBridgeHandler): void {
  desktopBridge = handler;
}

const emptyRelease = { availableVersion: null, releaseDate: null, releaseNotes: null, releaseAssets: null };
const web: AppUpdateStatus = {
  isDesktop: false, appVersion, phase: 'idle', ...emptyRelease,
  feedProvider: process.env.AURAMIX_UPDATE_URL ? 'generic' : 'github',
  feedTarget: process.env.AURAMIX_UPDATE_URL || process.env.AURAMIX_GH_REPO || 'Ottodepzai/aura-music',
  autoDownload: false, autoInstallOnQuit: false, minimizeToTray: false, launchOnStartup: false,
  lastCheckedAt: null, errorMessage: null,
};

async function checkWebRelease(): Promise<void> {
  if (web.phase === 'checking') return;
  Object.assign(web, emptyRelease, { phase: 'checking', lastCheckedAt: new Date().toISOString(), errorMessage: null });
  try {
    if (!web.feedTarget) throw new Error('Hãy lưu nguồn cập nhật trước khi kiểm tra.');
    const github = web.feedProvider === 'github';
    const target = normalizeFeedTarget(github ? 'github' : 'generic', web.feedTarget);
    const url = github ? `https://api.github.com/repos/${target}/releases/latest` : new URL('latest.yml', target);
    const response = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'AuraMix-Updater' } });
    if (!response.ok) throw new Error(`Nguồn cập nhật trả về HTTP ${response.status}. Kiểm tra địa chỉ và bản phát hành công khai.`);
    let version: string, releaseNotes: string | null, releaseDate: string | null;
    let releaseAssets: AppUpdateAsset[] | null = null;
    if (github) {
      const release = await response.json() as {
        tag_name: string;
        body: string;
        published_at: string;
        assets: { name: string; browser_download_url?: string; url?: string; size?: number }[];
      };
      version = release.tag_name.replace(/^v/, '');
      if (!release.assets?.some(asset => asset.name === 'latest.yml')) throw new Error('Bản phát hành thiếu latest.yml.');
      releaseNotes = release.body;
      releaseDate = release.published_at;
      releaseAssets = release.assets
        .map(asset => ({
          name: asset.name,
          url: asset.browser_download_url ?? asset.url ?? '',
          size: asset.size,
        }))
        .filter(asset => asset.url);
    } else {
      const manifest = parseYaml(await response.text()) as { version?: string; releaseNotes?: string; releaseDate?: string | Date };
      version = manifest?.version ?? '';
      releaseNotes = manifest?.releaseNotes || null;
      releaseDate = manifest?.releaseDate instanceof Date ? manifest.releaseDate.toISOString() : manifest?.releaseDate ?? null;
      releaseAssets = [{ name: 'latest.yml', url: new URL('latest.yml', target).toString() }];
    }
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Nguồn cập nhật chưa có phiên bản ổn định hợp lệ.');
    const installed = appVersion.split('.').map(Number);
    const firstDifference = version.split('.').map((n, i) => Number(n) - installed[i]!).find(diff => diff !== 0);
    if (firstDifference !== undefined && firstDifference > 0) {
      Object.assign(web, { phase: 'available', availableVersion: version, releaseNotes, releaseDate, releaseAssets });
    } else {
      web.phase = 'not-available';
    }
  } catch (err) {
    web.phase = 'error';
    web.errorMessage = err instanceof TypeError || !(err instanceof Error)
      ? 'Không thể kết nối đến nguồn cập nhật. Vui lòng thử lại.' : err.message;
  }
}

function isLoopbackHost(hostname: string): boolean {
  return ['127.0.0.1', 'localhost', '[::1]'].includes(hostname);
}

export const updaterRoutes = new Hono();
updaterRoutes.get('/status', async c => {
  // LAN / mobile clients get the web updater state; the native desktop bridge is loopback-only.
  if (!desktopBridge || !isLoopbackHost(new URL(c.req.url).hostname)) return c.json(web);
  return c.json(await desktopBridge('status'));
});

updaterRoutes.post('/:action', async c => {
  const action = c.req.param('action');
  if (action !== 'config' && action !== 'check' && action !== 'install' && action !== 'download') return c.notFound();
  const url = new URL(c.req.url);
  const useDesktopBridge = Boolean(desktopBridge) && isLoopbackHost(url.hostname);
  // The embedded updater controls native installs. Only accept its own UI or a local client.
  if (useDesktopBridge) {
    const origin = c.req.header('Origin');
    if (origin && origin !== url.origin) {
      return c.json({ error: 'Yêu cầu cập nhật phải đến từ ứng dụng AuraMix.' }, 403);
    }
  }
  try {
    const body: Record<string, unknown> = action === 'config' ? await c.req.json() : {};
    if (useDesktopBridge && desktopBridge) return c.json(await desktopBridge(action, body));
    if (action === 'config') {
      if ('feedProvider' in body || 'feedTarget' in body) {
        if (web.phase === 'checking') throw new Error('Hãy đợi lần kiểm tra hiện tại hoàn tất.');
        const provider = body.feedProvider ?? web.feedProvider;
        const target = body.feedTarget ?? web.feedTarget;
        if ((provider !== 'generic' && provider !== 'github') || typeof target !== 'string') throw new Error('Nguồn cập nhật không hợp lệ.');
        Object.assign(web, emptyRelease, {
          feedProvider: provider, feedTarget: normalizeFeedTarget(provider, target),
          phase: 'idle', errorMessage: null, lastCheckedAt: null,
        });
      }
    } else if (action === 'check') {
      await checkWebRelease();
    }
    return c.json(web);
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : 'Yêu cầu cập nhật không hợp lệ.' }, 400);
  }
});
