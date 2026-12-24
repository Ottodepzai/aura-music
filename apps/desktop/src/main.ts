import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  shell,
  Tray,
} from 'electron';
import { autoUpdater } from 'electron-updater';
import { normalizeFeedTarget, type AppUpdateStatus } from '@auramix/shared';
import { readDesktopSettings, type DesktopConfig, type FeedConfig } from './desktopSettings';

const nodeRequire = createRequire(__filename);
const storeManaged = process.windowsStore === true || nodeRequire('../package.json').distribution === 'microsoft-store';

process.on('uncaughtException', (err) => {
  console.error('[AuraMix Main] Handled background exception:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[AuraMix Main] Handled background rejection:', reason);
});

// Unlock Web Audio & Dual-Deck crossfade playback immediately without browser gesture gates
app.setName('AuraMix');
const userDataPath = process.env.AURAMIX_SMOKE_TEST_OUT
  ? fs.mkdtempSync(path.join(app.getPath('temp'), 'auramix-smoke-'))
  : path.join(app.getPath('appData'), 'AuraMix');
app.setPath('userData', userDataPath);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let needsQuitInstall = false;
let apiCloseFn: (() => void) | null = null;

function loadBundledDefaultFeed(): FeedConfig {
  const files = [
    path.join(process.resourcesPath, 'update-config.json'),
    path.resolve(__dirname, '../build/update-config.json'),
    path.resolve(__dirname, '../extra/update-config.json'),
  ];
  for (const file of files) {
    try {
      const { feedProvider, feedTarget } = JSON.parse(fs.readFileSync(file, 'utf8')) as FeedConfig;
      if (feedProvider === 'github' && !feedTarget) return { feedProvider, feedTarget: '' };
      return { feedProvider, feedTarget: normalizeFeedTarget(feedProvider, feedTarget) };
    } catch { /* try the development config next */ }
  }
  return { feedProvider: 'github', feedTarget: '' };
}

function getSettingsFilePath(): string {
  return path.join(app.getPath('userData'), 'desktop-settings.json');
}

function loadDesktopConfig(): DesktopConfig {
  let defaults = loadBundledDefaultFeed();
  if (process.env.AURAMIX_UPDATE_URL) {
    try {
      defaults = { feedProvider: 'generic', feedTarget: normalizeFeedTarget('generic', process.env.AURAMIX_UPDATE_URL) };
    } catch (err) {
      console.warn('[AuraMix] AURAMIX_UPDATE_URL:', err);
    }
  }
  try {
    return readDesktopSettings(defaults, JSON.parse(fs.readFileSync(getSettingsFilePath(), 'utf8')));
  } catch {
    return readDesktopSettings(defaults, {});
  }
}

function saveDesktopConfig(cfg: DesktopConfig): void {
  const file = getSettingsFilePath();
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(cfg, null, 2), 'utf8');
    fs.renameSync(file + '.tmp', file);
  } catch {
    throw new Error('Không thể ghi cài đặt AuraMix vào thư mục dữ liệu người dùng.');
  }
}

let desktopCfg: DesktopConfig;
const clearRelease = {
  availableVersion: null, releaseNotes: null, releaseDate: null,
  downloadPercent: 0, bytesPerSecond: 0, transferredBytes: 0, totalBytes: 0,
};

let updateState: AppUpdateStatus = {
  isDesktop: true,
  storeManaged,
  appVersion: app.getVersion(),
  phase: 'idle',
  ...clearRelease,
  feedProvider: 'github',
  feedTarget: '',
  autoDownload: true,
  autoInstallOnQuit: true,
  minimizeToTray: true,
  launchOnStartup: false,
  lastCheckedAt: null,
  errorMessage: null,
};

function sendCommandToRenderer(action: string, payload?: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const serialized = JSON.stringify({ action, payload });
  void mainWindow.webContents
    .executeJavaScript(
      `window.dispatchEvent(new CustomEvent('auramix:desktop-command', { detail: ${serialized} }));`
    )
    .catch(() => {});
}

function pushUpdaterState(): void {
  sendCommandToRenderer('updater-status', updateState);
  refreshTrayMenu();
}

function updateError(err: unknown): void {
  const raw = err instanceof Error ? err.message : String(err);
  let message = 'Không thể kiểm tra hoặc tải bản cập nhật. Kiểm tra kết nối mạng và thử lại.';
  if (/cannot find latest\.yml|channel file|sha512|checksum/i.test(raw)) {
    message = 'Gói cập nhật không hợp lệ. Kiểm tra latest.yml và bộ cài trên bản phát hành.';
  } else if (/404|no published versions|production release|latest version on github/i.test(raw)) {
    message = 'Kiểm tra lại nguồn và bảo đảm kho có bản phát hành công khai kèm latest.yml.';
  } else if (/403|429|rate limit/i.test(raw)) {
    message = 'Nguồn cập nhật từ chối truy cập hoặc đã giới hạn yêu cầu. Vui lòng thử lại sau.';
  }
  if (updateState.phase === 'error' && updateState.errorMessage === message) return;
  console.warn('[AuraMix Updater]', raw);
  mainWindow?.setProgressBar(-1);
  updateState = { ...updateState, ...clearRelease, phase: 'error', errorMessage: message };
  pushUpdaterState();
}

async function triggerUpdateCheck(manual = false): Promise<AppUpdateStatus> {
  if (storeManaged) return updateState;
  if (['checking', 'downloading', 'downloaded'].includes(updateState.phase)) return updateState;
  const dev = process.env.AURAMIX_FORCE_DEV_UPDATER === '1';
  if (!desktopCfg.feedTarget || (!app.isPackaged && !dev)) {
    if (manual) {
      updateState = { ...updateState, phase: 'error', errorMessage: !desktopCfg.feedTarget
        ? 'Hãy lưu kho GitHub trong mục Nguồn cập nhật trước khi kiểm tra.'
        : 'Hãy mở bản AuraMix đã cài đặt để kiểm tra cập nhật Windows.' };
      pushUpdaterState();
    }
    return updateState;
  }

  try {
    autoUpdater.forceDevUpdateConfig = dev;
    autoUpdater.allowDowngrade = false;
    autoUpdater.allowPrerelease = false;
    autoUpdater.disableWebInstaller = true;
    if (desktopCfg.feedProvider === 'github') {
      const [owner, repo] = desktopCfg.feedTarget.split('/');
      autoUpdater.setFeedURL({ provider: 'github', owner: owner!, repo: repo! });
    } else {
      autoUpdater.setFeedURL({ provider: 'generic', url: desktopCfg.feedTarget });
    }
    const result = await autoUpdater.checkForUpdates();
    // Download errors are also emitted as events. Observe the promise for background downloads.
    void result?.downloadPromise?.catch(updateError);
  } catch (err) {
    updateError(err);
  }
  return updateState;
}

function startDownload(): void {
  if (updateState.phase !== 'available') return;
  updateState = { ...updateState, phase: 'downloading', errorMessage: null };
  pushUpdaterState();
  void autoUpdater.downloadUpdate().catch(updateError);
}

function wireAutoUpdaterEvents(): void {
  autoUpdater.on('checking-for-update', () => {
    updateState = {
      ...updateState,
      ...clearRelease,
      phase: 'checking',
      lastCheckedAt: new Date().toISOString(),
      errorMessage: null,
    };
    pushUpdaterState();
  });

  autoUpdater.on('update-available', (info) => {
    updateState = {
      ...updateState,
      phase: desktopCfg.autoDownload ? 'downloading' : 'available',
      availableVersion: info.version,
      releaseDate: info.releaseDate ?? null,
      releaseNotes:
        typeof info.releaseNotes === 'string'
          ? info.releaseNotes
          : Array.isArray(info.releaseNotes)
            ? info.releaseNotes.map((n) => n.note).join('\n')
            : null,
      downloadPercent: 0,
      errorMessage: null,
    };
    pushUpdaterState();
  });

  autoUpdater.on('update-not-available', () => {
    updateState = {
      ...updateState,
      ...clearRelease,
      phase: 'not-available',
      lastCheckedAt: new Date().toISOString(),
      errorMessage: null,
    };
    pushUpdaterState();
  });

  autoUpdater.on('download-progress', (prog) => {
    updateState = {
      ...updateState,
      phase: 'downloading',
      downloadPercent: Number(prog.percent.toFixed(1)),
      bytesPerSecond: prog.bytesPerSecond,
      transferredBytes: prog.transferred,
      totalBytes: prog.total,
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(Math.max(0, Math.min(1, prog.percent / 100)));
    }
    pushUpdaterState();
  });

  autoUpdater.on('update-downloaded', (info) => {
    // electron-updater only registers its quit handler if the option is on at download time.
    needsQuitInstall = !autoUpdater.autoInstallOnAppQuit;
    updateState = {
      ...updateState,
      phase: 'downloaded',
      availableVersion: info.version,
      downloadPercent: 100,
      errorMessage: null,
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(-1);
    }
    pushUpdaterState();

    if (Notification.isSupported()) {
      const n = new Notification({
        title: `AuraMix v${info.version} đã sẵn sàng!`,
        body: 'Bản cập nhật mới đã tải xong. Bấm để khởi động lại & áp dụng ngay.',
      });
      n.on('click', () => {
        isQuitting = true;
        setImmediate(() => autoUpdater.quitAndInstall(false, true));
      });
      n.show();
    }
  });

  autoUpdater.on('error', updateError);
}

function getAppIcon(): Electron.NativeImage {
  const iconPath = path.join(__dirname, 'icon.png');
  if (fs.existsSync(iconPath)) {
    return nativeImage.createFromPath(iconPath);
  }
  return nativeImage.createEmpty();
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const hasDownloadedUpdate = updateState.phase === 'downloaded';

  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: `AuraMix Ultimate v${app.getVersion()}`,
      enabled: false,
    },
    ...(hasDownloadedUpdate
      ? [
          {
            label: `🎉 Cập nhật ngay lên v${updateState.availableVersion}`,
            click: () => {
              isQuitting = true;
              setImmediate(() => autoUpdater.quitAndInstall(false, true));
            },
          },
        ]
      : []),
    { type: 'separator' },
    {
      label: '⏯ Phát / Tạm dừng (Play / Pause)',
      click: () => sendCommandToRenderer('play-pause'),
    },
    {
      label: '⏭ Bài tiếp theo (Live DJ Mix)',
      click: () => sendCommandToRenderer('next'),
    },
    {
      label: '⏮ Bài trước (Previous)',
      click: () => sendCommandToRenderer('prev'),
    },
    {
      label: '♥ Thả tim bài đang phát (Like)',
      click: () => sendCommandToRenderer('like'),
    },
    {
      label: '🎧 Bật / Tắt 8D Spatial Audio',
      click: () => sendCommandToRenderer('toggle-8d'),
    },
    { type: 'separator' },
    {
      label: '🔄 Kiểm tra cập nhật...',
      click: () => {
        showMainWindow();
        sendCommandToRenderer('open-updater');
        void triggerUpdateCheck(true);
      },
    },
    {
      label: '🖥 Mở cửa sổ AuraMix',
      click: () => showMainWindow(),
    },
    { type: 'separator' },
    {
      label: '❌ Thoát hẳn AuraMix',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ];

  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function setupSystemTray(): void {
  try {
    const icon = getAppIcon();
    const trayIcon = icon.isEmpty() ? icon : icon.resize({ width: 16, height: 16 });
    tray = new Tray(trayIcon);
    tray.setToolTip('AuraMix Ultimate — Live DJ & Spatial Audio Studio');
    tray.on('click', () => showMainWindow());
    tray.on('double-click', () => showMainWindow());
    refreshTrayMenu();
  } catch (err) {
    console.warn('[AuraMix Desktop] System tray init warning:', err);
  }
}

function registerGlobalMediaShortcuts(): void {
  const bindings: Array<[string, string]> = [
    ['MediaPlayPause', 'play-pause'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'prev'],
    ['CommandOrControl+Alt+Space', 'play-pause'],
    ['CommandOrControl+Alt+Right', 'next'],
    ['CommandOrControl+Alt+Left', 'prev'],
    ['CommandOrControl+Alt+L', 'like'],
  ];

  for (const [accel, action] of bindings) {
    try {
      globalShortcut.register(accel, () => sendCommandToRenderer(action));
    } catch {
      // ignore if reserved by another app
    }
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    apiCloseFn?.();
  });
  app.on('quit', (_event, code) => {
    if (code === 0 && needsQuitInstall && updateState.phase === 'downloaded' && desktopCfg.autoInstallOnQuit) {
      autoUpdater.quitAndInstall(true, false);
    }
  });

  void app.whenReady().then(async () => {
    if (!storeManaged) app.setAppUserModelId('com.auramix.ultimate');

    const userDataDir = app.getPath('userData');
    desktopCfg = loadDesktopConfig();
    if (!storeManaged) {
      autoUpdater.autoDownload = desktopCfg.autoDownload;
      autoUpdater.autoInstallOnAppQuit = desktopCfg.autoInstallOnQuit;
    }

    updateState = {
      ...updateState,
      appVersion: app.getVersion(),
      feedProvider: desktopCfg.feedProvider,
      feedTarget: storeManaged ? '' : desktopCfg.feedTarget,
      autoDownload: !storeManaged && desktopCfg.autoDownload,
      autoInstallOnQuit: !storeManaged && desktopCfg.autoInstallOnQuit,
      minimizeToTray: desktopCfg.minimizeToTray,
      launchOnStartup: !storeManaged && desktopCfg.launchOnStartup,
    };

    // Configure embedded backend paths inside writable %APPDATA%/AuraMix BEFORE loading API module
    // Note: Keep audio-cache separate from Chromium's internal %APPDATA%/AuraMix/Cache directory!
    process.env.AURAMIX_DESKTOP = '1';
    if (storeManaged) process.env.AURAMIX_STORE_MANAGED = '1';
    process.env.AURAMIX_EMBEDDED = '1';
    process.env.AURAMIX_APP_VERSION = app.getVersion();
    process.env.AURAMIX_DATA_DIR = path.join(userDataDir, 'data');
    process.env.AURAMIX_CACHE_DIR = path.join(userDataDir, 'audio-cache');
    process.env.AURAMIX_BIN_DIR = app.isPackaged
      ? path.join(process.resourcesPath, 'bin')
      : path.resolve(__dirname, '../../api/.bin');
    process.env.AURAMIX_STATIC_WEB_DIR = path.join(__dirname, 'web');

    try {
      fs.mkdirSync(process.env.AURAMIX_DATA_DIR, { recursive: true });
      fs.mkdirSync(process.env.AURAMIX_CACHE_DIR, { recursive: true });
    } catch {
      // ignore
    }

    const apiMod = nodeRequire('./api-server.cjs') as {
      startApiServer: (
        preferredPort?: number,
        hostname?: string
      ) => Promise<{ port: number; close: () => void }>;
      registerDesktopUpdaterBridge: (
        fn: (action: string, body?: Record<string, unknown>) => Promise<AppUpdateStatus>
      ) => void;
    };

    apiMod.registerDesktopUpdaterBridge(async (action, body = {}) => {
      if (action === 'status') {
        return updateState;
      }
      if (action === 'check') {
        return triggerUpdateCheck(true);
      }
      if (action === 'download') {
        startDownload();
        return updateState;
      }
      if (action === 'install') {
        if (updateState.phase === 'downloaded') {
          isQuitting = true;
          setImmediate(() => autoUpdater.quitAndInstall(false, true));
        }
        return updateState;
      }
      if (action === 'config') {
        const next = { ...desktopCfg };
        if (storeManaged) {
          if (typeof body.minimizeToTray === 'boolean') {
            next.minimizeToTray = body.minimizeToTray;
            saveDesktopConfig(next);
            desktopCfg = next;
            updateState.minimizeToTray = next.minimizeToTray;
            pushUpdaterState();
          }
          return updateState;
        }
        if ('feedProvider' in body || 'feedTarget' in body) {
          const provider = body.feedProvider ?? next.feedProvider;
          if (provider !== 'github' && provider !== 'generic') throw new Error('Nguồn cập nhật không hợp lệ.');
          const target = body.feedTarget ?? next.feedTarget;
          if (typeof target !== 'string') throw new Error('Thiếu địa chỉ nguồn cập nhật.');
          next.feedTarget = normalizeFeedTarget(provider, target);
          next.feedProvider = provider;
          next.feedCustomized = true;
        }
        const sourceChanged = next.feedProvider !== desktopCfg.feedProvider || next.feedTarget !== desktopCfg.feedTarget;
        if (sourceChanged && ['checking', 'downloading', 'downloaded'].includes(updateState.phase)) {
          throw new Error('Hãy hoàn tất lần kiểm tra hoặc cài bản đã tải trước khi đổi nguồn.');
        }
        for (const key of ['autoDownload', 'autoInstallOnQuit', 'minimizeToTray', 'launchOnStartup'] as const) {
          if (typeof body[key] === 'boolean') next[key] = body[key];
        }
        saveDesktopConfig(next);
        if (next.launchOnStartup !== desktopCfg.launchOnStartup) {
          try {
            app.setLoginItemSettings({ openAtLogin: next.launchOnStartup });
          } catch (err) {
            console.warn('[AuraMix] Could not set launch on startup:', err);
          }
        }
        desktopCfg = next;
        autoUpdater.autoDownload = next.autoDownload;
        autoUpdater.autoInstallOnAppQuit = next.autoInstallOnQuit;
        updateState = {
          ...updateState,
          ...(sourceChanged ? { ...clearRelease, phase: 'idle', lastCheckedAt: null, errorMessage: null } : {}),
          feedProvider: next.feedProvider, feedTarget: next.feedTarget,
          autoDownload: next.autoDownload, autoInstallOnQuit: next.autoInstallOnQuit,
          minimizeToTray: next.minimizeToTray, launchOnStartup: next.launchOnStartup,
        };
        if (sourceChanged) void triggerUpdateCheck();
        else if (next.autoDownload) startDownload();
        pushUpdaterState();
        return updateState;
      }
      return updateState;
    });

    const rawEnvPort = process.env.AURAMIX_PORT || process.env.PORT;
    const preferredPort = rawEnvPort ? Number.parseInt(rawEnvPort, 10) : undefined;
    const { port, close } = await apiMod.startApiServer(preferredPort);
    apiCloseFn = close;

    ipcMain.handle('auramix:open-external', async (_e, url: string) => {
      if (/^https?:\/\//i.test(url)) {
        await shell.openExternal(url);
      }
    });

    ipcMain.handle('auramix:updater-action', async (_e, act: string) => {
      if (act === 'check') return triggerUpdateCheck(true);
      if (act === 'install' && updateState.phase === 'downloaded') {
        isQuitting = true;
        setImmediate(() => autoUpdater.quitAndInstall(false, true));
      }
      return updateState;
    });

    if (!storeManaged) wireAutoUpdaterEvents();
    setupSystemTray();
    registerGlobalMediaShortcuts();

    const appIcon = getAppIcon();
    mainWindow = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 960,
      minHeight: 640,
      title: 'AuraMix Ultimate',
      backgroundColor: '#05060B',
      autoHideMenuBar: true,
      icon: appIcon.isEmpty() ? undefined : appIcon,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });

    mainWindow.setMenuBarVisibility(false);

    // Save audio (.m4a/.mp3/.wav), video (.mp4), lyrics (.lrc), and backup (.json) downloads
    // directly into the user's Windows Downloads folder with safe deduplicated filenames & progress feedback!
    mainWindow.webContents.session.on('will-download', (_event, item) => {
      try {
        const downloadsDir = app.getPath('downloads');
        fs.mkdirSync(downloadsDir, { recursive: true });
        const rawName = item.getFilename() || `AuraMix-${Date.now()}.m4a`;
        const sanitized =
          rawName
            .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
            .replace(/\s+/g, ' ')
            .replace(/[. ]+$/g, '')
            .trim() || `AuraMix-${Date.now()}.m4a`;

        const ext = path.extname(sanitized);
        const base = ext ? sanitized.slice(0, -ext.length) : sanitized;
        let finalName = sanitized;
        let savePath = path.join(downloadsDir, finalName);
        let counter = 1;
        while (fs.existsSync(savePath) && counter < 100) {
          finalName = `${base} (${counter})${ext}`;
          savePath = path.join(downloadsDir, finalName);
          counter++;
        }

        item.setSavePath(savePath);

        item.on('updated', (_e, state) => {
          if (state === 'progressing' && !item.isPaused() && updateState.phase !== 'downloading') {
            const total = item.getTotalBytes();
            if (total > 0 && mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.setProgressBar(Math.max(0, Math.min(1, item.getReceivedBytes() / total)));
            }
          }
        });

        item.once('done', (_e, state) => {
          if (updateState.phase !== 'downloading' && mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.setProgressBar(-1);
          }
          sendCommandToRenderer('download-finished', {
            ok: state === 'completed',
            filename: finalName,
            savePath,
            state,
          });
        });
      } catch (dlErr) {
        console.warn('[AuraMix Desktop] will-download handler warning:', dlErr);
      }
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url) && !url.startsWith(`http://127.0.0.1:${port}`)) {
        void shell.openExternal(url);
        return { action: 'deny' };
      }
      return { action: 'allow' };
    });

    mainWindow.once('ready-to-show', () => {
      mainWindow?.show();
    });

    mainWindow.on('close', (e) => {
      if (!isQuitting && desktopCfg.minimizeToTray && tray) {
        e.preventDefault();
        mainWindow?.hide();
      }
    });

    try {
      await mainWindow.webContents.session.clearStorageData({
        storages: ['serviceworkers', 'cachestorage'],
      });
    } catch {
      // ignore
    }

    await mainWindow.loadURL(`http://127.0.0.1:${port}`);

    // Headless smoke-test hook for automated CI / build verification
    if (process.env.AURAMIX_SMOKE_TEST_OUT) {
      try {
        const base = `http://127.0.0.1:${port}/api`;
        const registration = await fetch(`${base}/account/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'smoke-test', password: randomBytes(32).toString('hex') }),
        });
        const cookie = registration.headers.get('set-cookie')?.split(';', 1)[0];
        if (!registration.ok || !cookie) throw new Error('Could not create isolated smoke-test account');
        const authenticatedFetch = (route: string, init: RequestInit = {}) =>
          fetch(`${base}${route}`, { ...init, headers: { ...init.headers, Cookie: cookie } });
        if (process.env.AURAMIX_UPDATE_URL) {
          await authenticatedFetch('/updater/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              feedProvider: 'generic',
              feedTarget: process.env.AURAMIX_UPDATE_URL,
              autoDownload: false,
            }),
          });
          await authenticatedFetch('/updater/check', { method: 'POST' });
        }
        const health = await authenticatedFetch('/health').then((r) => r.json());
        const upd = await authenticatedFetch('/updater/status').then((r) => r.json());
        const sys = await authenticatedFetch('/system/status').then((r) => r.json());
        fs.writeFileSync(
          process.env.AURAMIX_SMOKE_TEST_OUT,
          JSON.stringify({ ok: true, port, health, updater: upd, system: sys }, null, 2),
          'utf-8'
        );
      } catch (err) {
        fs.writeFileSync(
          process.env.AURAMIX_SMOKE_TEST_OUT,
          JSON.stringify({ ok: false, error: String(err) }, null, 2),
          'utf-8'
        );
      }
      setTimeout(() => {
        isQuitting = true;
        app.quit();
      }, 600);
      return;
    }

    if (storeManaged) return;
    // Automatic background update check on launch (4s after boot) + every 30 minutes
    setTimeout(() => {
      void triggerUpdateCheck(false);
    }, 4000);

    setInterval(() => {
      void triggerUpdateCheck(false);
    }, 30 * 60_000);
  });
}
