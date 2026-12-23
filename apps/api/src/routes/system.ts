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
import { forceUpdateYtDlpBinary, getYtDlpVersionInfo } from '../services/youtube.js';

export const systemRoutes = new Hono();

systemRoutes.get('/status', async (c) => {
  const cache = getAudioCacheStats();
  const ytdlp = await getYtDlpVersionInfo();
  const payload: SystemStorageStatus = {
    appVersion,
    isDesktop: process.env.AURAMIX_DESKTOP === '1',
    dataDir: AURAMIX_DATA_DIR,
    audioCacheDir: AUDIO_CACHE_DIR,
    audioCacheFiles: cache.files,
    audioCacheBytes: cache.bytes,
    ytDlpRunner: ytdlp.runner,
    ytDlpVersion: ytdlp.version,
  };
  return c.json(payload);
});

systemRoutes.get('/mobile-connect', (c) => {
  const publicOrigin = getPublicOrigin();
  const requestUrl = new URL(c.req.url);
  return c.json({ primaryUrl: publicOrigin?.origin ?? (requestUrl.protocol === 'https:' ? requestUrl.origin : null) });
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
