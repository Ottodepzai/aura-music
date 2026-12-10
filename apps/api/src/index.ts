import 'dotenv/config';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createNodeWebSocket } from '@hono/node-ws';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { appVersion } from './appVersion.js';
import { accountRoutes, getAccount, isLocalAccountRequest, requireAccount, type AccountEnv } from './routes/accounts.js';
import { updaterRoutes } from './routes/updater.js';
export { registerDesktopUpdaterBridge, type DesktopUpdaterBridgeHandler } from './routes/updater.js';
import { analyzeRoutes } from './routes/analyze.js';
import { coverRoutes } from './routes/cover.js';
import { discordRoutes } from './routes/discord.js';
import { favoritesRoutes } from './routes/favorites.js';
import { libraryRoutes } from './routes/library.js';
import { lyricsRoutes } from './routes/lyrics.js';
import { resolveRoutes } from './routes/resolve.js';
import { searchRoutes } from './routes/search.js';
import { sponsorBlockRoutes } from './routes/sponsorblock.js';
import { statsRoutes } from './routes/stats.js';
import { downloadRoutes, streamRoutes } from './routes/stream.js';
import { syncRoutes } from './routes/sync.js';
import { systemRoutes } from './routes/system.js';
import { tiktokRoutes } from './routes/tiktok.js';
import { trendingRoutes } from './routes/trending.js';
import { handleJamDisconnect, handleJamMessage } from './services/jamHub.js';
import { runPlaylistMetadataBackfill } from './services/metadataRepair.js';
import {
  getOrBootstrapYtDlpRunner,
  resolveDirectAudioUrl,
  searchYouTubeMusic,
} from './services/youtube.js';

export const app = new Hono<AccountEnv>();
export const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });

app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Range', 'Authorization', 'Accept'],
    exposeHeaders: [
      'Content-Range',
      'Accept-Ranges',
      'Content-Length',
      'Content-Disposition',
      'X-Resolved-Video-Id',
      'X-Audio-Extractor',
    ],
  })
);

app.get('/api/health', (c) =>
  c.json({
    ok: true,
    service: 'AuraMix Ultimate API',
    version: appVersion,
    isDesktop: process.env.AURAMIX_DESKTOP === '1',
    timestamp: Date.now(),
  })
);

app.get('/api/health/audio', requireAccount, async (c) => {
  const startedAt = Date.now();
  const q = c.req.query('q') || 'Nắng có mang em về Orinn Lofi';
  const runner = await getOrBootstrapYtDlpRunner();
  const hits = await searchYouTubeMusic(q, 3);
  const candidate = hits.find((t) => !t.streamId.startsWith('demo:'));
  if (!candidate) {
    return c.json(
      {
        ok: false,
        ytDlpRunner: runner?.label ?? null,
        error: 'Search returned no YouTube candidates',
      },
      502
    );
  }

  const resolved = await resolveDirectAudioUrl(candidate.streamId);
  if (!resolved) {
    return c.json(
      {
        ok: false,
        ytDlpRunner: runner?.label ?? null,
        videoId: candidate.streamId,
        error: 'Failed to extract playable stream URL',
      },
      502
    );
  }

  const probe = await fetch(resolved.url, {
    headers: {
      ...resolved.httpHeaders,
      Range: 'bytes=0-65535',
    },
  });
  const bytes = (await probe.arrayBuffer()).byteLength;

  return c.json({
    ok: (probe.status === 206 || probe.ok) && bytes > 50_000,
    extractor: resolved.extractor,
    ytDlpRunner: runner?.label ?? null,
    videoId: candidate.streamId,
    title: candidate.title,
    status: probe.status,
    contentType: probe.headers.get('content-type') || resolved.mimeType,
    bytesVerified: bytes,
    latencyMs: Date.now() - startedAt,
  });
});

app.route('/api/account', accountRoutes);
app.use('/api/*', requireAccount);
app.use('/ws/*', requireAccount);
app.use('/api/discord/*', async (c, next) => {
  if (getAccount(c)?.id !== 'legacy' || !isLocalAccountRequest(c)) return c.json({ error: 'host_only' }, 403);
  await next();
});
app.route('/api/updater', updaterRoutes);

app.route('/api/search', searchRoutes);
app.route('/api/resolve', resolveRoutes);
app.route('/api/stream', streamRoutes);
app.route('/api/download', downloadRoutes);
app.route('/api/analyze', analyzeRoutes);
app.route('/api/cover', coverRoutes);
app.route('/api/lyrics', lyricsRoutes);
app.route('/api/sync', syncRoutes);
app.route('/api/stats', statsRoutes);
app.route('/api/discord', discordRoutes);
app.route('/api/trending', trendingRoutes);
app.route('/api/tiktok', tiktokRoutes);
app.route('/api/favorites', favoritesRoutes);
app.route('/api/sponsorblock', sponsorBlockRoutes);
app.route('/api/system', systemRoutes);
app.route('/api', libraryRoutes);

// Real-Time WebSocket Listening Rooms ("Jam Mode")
app.get(
  '/ws/jam',
  upgradeWebSocket((c) => {
    const ctxRef = {
      peerId: `peer-${Math.random().toString(36).slice(2, 9)}`,
      roomId: null as string | null,
    };

    return {
      onMessage(event, ws) {
        if (!getAccount(c)) {
          ws.close(1008, 'Session ended');
          return;
        }
        handleJamMessage(ws, String(event.data), ctxRef);
      },
      onClose() {
        handleJamDisconnect(ctxRef);
      },
      onError() {
        handleJamDisconnect(ctxRef);
      },
    };
  })
);

const STATIC_MIMES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

// Serve compiled @auramix/web static SPA bundle when running inside packaged Desktop App or standalone LAN host
app.get('*', (c) => {
  const fallbackDist = path.resolve(process.cwd(), 'apps/web/dist');
  const staticRoot =
    process.env.AURAMIX_STATIC_WEB_DIR ||
    (fs.existsSync(path.join(fallbackDist, 'index.html')) ? fallbackDist : '');
  if (!staticRoot) return c.notFound();

  const reqPath = decodeURIComponent(new URL(c.req.url).pathname);
  if (reqPath.startsWith('/api/') || reqPath.startsWith('/ws/')) {
    return c.notFound();
  }

  const rootResolved = path.resolve(staticRoot);
  const candidate = path.resolve(rootResolved, `.${reqPath === '/' ? '/index.html' : reqPath}`);
  if (!candidate.startsWith(rootResolved + path.sep)) {
    return c.text('Forbidden', 403);
  }

  let targetFile = candidate;
  if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
    targetFile = path.join(rootResolved, 'index.html');
  }
  if (!fs.existsSync(targetFile)) return c.notFound();

  const ext = path.extname(targetFile).toLowerCase();
  const mime = STATIC_MIMES[ext] || 'application/octet-stream';
  const buf = fs.readFileSync(targetFile);
  return new Response(buf, {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    },
  });
});

export function startApiServer(
  preferredPort = Number.parseInt(process.env.PORT || '3001', 10),
  hostname = process.env.AURAMIX_HOST || '127.0.0.1'
): Promise<{ port: number; close: () => void }> {
  return new Promise((resolve, reject) => {
    const tryListen = (portToTry: number, allowFallback: boolean) => {
      try {
        const srv = serve(
          {
            fetch: app.fetch,
            port: portToTry,
            hostname,
          },
          (info) => {
            process.env.AURAMIX_ACTIVE_PORT = String(info.port);
            console.log(`[AuraMix API] Listening on http://${hostname}:${info.port}`);
            resolve({
              port: info.port,
              close: () => {
                srv.close();
              },
            });
          }
        );
        injectWebSocket(srv);
        srv.on('error', (err: NodeJS.ErrnoException) => {
          if (err.code === 'EADDRINUSE' && allowFallback) {
            console.warn(`[AuraMix API] Port ${portToTry} in use, binding dynamic port...`);
            tryListen(0, false);
          } else {
            reject(err);
          }
        });
      } catch (err) {
        reject(err);
      }
    };

    tryListen(preferredPort, process.env.AURAMIX_DESKTOP === '1');
    void runPlaylistMetadataBackfill();
  });
}

if (process.env.AURAMIX_EMBEDDED !== '1') {
  void startApiServer();
}
