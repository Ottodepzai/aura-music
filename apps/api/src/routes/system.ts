import os from 'node:os';
import type { LibraryBackupPayload, SystemStorageStatus } from '@auramix/shared';
import { Hono } from 'hono';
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
  const apiPort = Number.parseInt(
    process.env.AURAMIX_ACTIVE_PORT || process.env.AURAMIX_PORT || process.env.PORT || '3001',
    10
  );
  // If requests arrive via Vite dev proxy (e.g. port 5173) and AURAMIX_STATIC_WEB_DIR isn't active,
  // prefer the client's frontend port so iOS/Android opens the live SPA cleanly.
  const referer = c.req.header('Referer') || c.req.header('Origin') || '';
  let webPort = apiPort;
  if (!process.env.AURAMIX_STATIC_WEB_DIR && referer) {
    try {
      const refPort = Number.parseInt(new URL(referer).port, 10);
      if (Number.isFinite(refPort) && refPort > 0) webPort = refPort;
    } catch {
      // keep apiPort
    }
  }

  const virtualAdapterRe =
    /vethernet|wsl|docker|vmware|virtualbox|vbox|hyper-v|loopback|tailscale|zerotier|radmin|hamachi|tun|tap/i;
  const wifiPreferredRe = /wi-?fi|wlan|wireless|airport|en0|wlan0/i;

  const nets = os.networkInterfaces();
  const candidates: Array<{
    name: string;
    ip: string;
    url: string;
    score: number;
    preferred: boolean;
  }> = [];

  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      const family = String(addr.family);
      if ((family !== 'IPv4' && family !== '4') || addr.internal) continue;
      const ip = addr.address;
      if (!ip || ip.startsWith('127.') || ip.startsWith('169.254.')) continue;

      let score = 50;
      if (wifiPreferredRe.test(name)) score += 40;
      if (ip.startsWith('192.168.')) score += 30;
      else if (ip.startsWith('10.')) score += 20;
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) score += 10;

      if (virtualAdapterRe.test(name)) score -= 60;

      candidates.push({
        name,
        ip,
        url: `http://${ip}:${webPort}`,
        score,
        preferred: false,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  if (candidates[0]) candidates[0].preferred = true;

  const primaryUrl = candidates[0]?.url ?? `http://127.0.0.1:${webPort}`;
  return c.json({
    ok: true,
    hostname: os.hostname(),
    port: webPort,
    primaryUrl,
    urls: candidates.map(({ name, ip, url, preferred }) => ({ name, ip, url, preferred })),
  });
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

systemRoutes.post('/restore', async (c) => {
  try {
    const body = (await c.req.json()) as LibraryBackupPayload;
    if (!body || (!Array.isArray(body.playlists) && !Array.isArray(body.favorites))) {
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
