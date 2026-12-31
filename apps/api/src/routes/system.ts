import { getPublicOrigin } from './accounts.js';
import type { LibraryBackupPayload, SystemStorageStatus } from '@auramix/shared';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { appVersion } from '../appVersion.js';
import {
  AURAMIX_DATA_DIR,
  exportFullLibraryBackup,
  importFullLibraryBackup,
  listFavoriteTracks,
  listPlaylists,
} from '../db/sqlite.js';
import {
  AUDIO_CACHE_DIR,
  clearAudioDiskCache,
  getAudioCacheStats,
} from '../services/audioDiskCache.js';
import {
  getCachedMachineEnvSummary,
  syncMachineEnvironment,
  updateMachineEnvOverrides,
} from '../services/envAutoConfig.js';
import { forceUpdateYtDlpBinary, getYtDlpVersionInfo } from '../services/youtube.js';

export const systemRoutes = new Hono();

systemRoutes.get('/status', async (c) => {
  const [cache, ytdlp, machineEnv] = await Promise.all([
    Promise.resolve(getAudioCacheStats()),
    getYtDlpVersionInfo(),
    Promise.resolve(getCachedMachineEnvSummary() ?? syncMachineEnvironment()),
  ]);
  const hostname = new URL(c.req.url).hostname;
  const isLoopback = ['127.0.0.1', 'localhost', '[::1]'].includes(hostname);
  const payload: SystemStorageStatus = {
    appVersion,
    // A phone browsing over LAN talks to the desktop server but is not the desktop app itself.
    isDesktop: process.env.AURAMIX_DESKTOP === '1' && isLoopback,
    dataDir: AURAMIX_DATA_DIR,
    audioCacheDir: AUDIO_CACHE_DIR,
    audioCacheFiles: cache.files,
    audioCacheBytes: cache.bytes,
    ytDlpRunner: ytdlp.runner,
    ytDlpVersion: ytdlp.version,
    machineEnv,
  };
  return c.json(payload);
});

systemRoutes.get('/mobile-connect', async (c) => {
  const machineEnv = await syncMachineEnvironment();
  const publicOrigin = getPublicOrigin();
  const requestUrl = new URL(c.req.url);
  const encryptedSocket = Boolean(
    (
      (c.env as { incoming?: { socket?: { encrypted?: boolean } } } | undefined)?.incoming?.socket
    )?.encrypted
  );
  const preferredHttp = machineEnv.originSource === 'auto-lan-https'
    ? machineEnv.endpoints.find((e) => e.url.startsWith('http://'))?.url ?? null
    : null;
  const primaryUrl =
    preferredHttp ??
    machineEnv.publicOrigin ??
    publicOrigin?.origin ??
    (requestUrl.protocol === 'https:' || encryptedSocket ? requestUrl.origin : null);
  return c.json({
    primaryUrl,
    machineEnv,
  });
});

systemRoutes.post('/auto-env', bodyLimit({ maxSize: 8192 }), async (c) => {
  try {
    const body = (await c.req.json().catch(() => ({}))) as {
      rescanOnly?: boolean;
      forceAutoOrigin?: boolean;
      publicOrigin?: string | null;
      spotifyClientId?: string;
      spotifyClientSecret?: string;
    };
    const machineEnv = body.rescanOnly
      ? await syncMachineEnvironment({ forceAutoOrigin: Boolean(body.forceAutoOrigin) })
      : await updateMachineEnvOverrides({
          publicOrigin: body.publicOrigin,
          autoOrigin: Boolean(body.forceAutoOrigin),
          spotifyClientId: body.spotifyClientId,
          spotifyClientSecret: body.spotifyClientSecret,
        });
    return c.json({ ok: true, machineEnv });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Could not update machine environment' },
      400
    );
  }
});

systemRoutes.post('/clear-cache', (c) => {
  const res = clearAudioDiskCache();
  return c.json({ ok: true, ...res });
});

systemRoutes.post('/update-extractor', async (c) => {
  const res = await forceUpdateYtDlpBinary();
  return c.json(res, res.ok ? 200 : 502);
});

systemRoutes.get('/backup', (c) => {
  const backup = exportFullLibraryBackup(appVersion);
  return c.json(backup);
});

systemRoutes.post('/restore', bodyLimit({ maxSize: 25 * 1024 * 1024 }), async (c) => {
  try {
    const body = (await c.req.json()) as LibraryBackupPayload;
    if (
      !body ||
      (!Array.isArray(body.playlists) &&
        !Array.isArray(body.favorites) &&
        !Array.isArray(body.customLyrics) &&
        !Array.isArray(body.streamMappings))
    ) {
      return c.json({ error: 'Invalid backup JSON file' }, 400);
    }
    const report = importFullLibraryBackup(body);
    return c.json({
      ok: true,
      ...report,
      playlists: listPlaylists(),
      favorites: listFavoriteTracks(),
    });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Failed to restore backup' },
      500
    );
  }
});
