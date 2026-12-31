import 'dotenv/config';
import fs from 'node:fs';
import { createServer as createHttpsServer } from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, type ServerType } from '@hono/node-server';
import { createNodeWebSocket } from '@hono/node-ws';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { appVersion } from './appVersion.js';
import { AURAMIX_DATA_DIR } from './db/sqlite.js';
import {
  detectMachineIpv4Interfaces,
  getActiveLocalTlsCredentials,
  preloadMachineEnvironment,
  syncMachineEnvironment,
} from './services/envAutoConfig.js';
import { ensureLocalTlsCredentials } from './services/localTls.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
preloadMachineEnvironment(AURAMIX_DATA_DIR);

import { accountRoutes, getAccount, isLocalAccountRequest, requireAccount, type AccountEnv } from './routes/accounts.js';
import { startLanDiscovery, stopLanDiscovery } from './services/discovery.js';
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
import { scrobbleRoutes } from './routes/scrobble.js';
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

// Public download of the machine's Local Root CA certificate so iOS/Android devices can optionally trust LAN HTTPS in 1 tap
app.get('/api/system/tls-ca.crt', (c) => {
  const creds = getActiveLocalTlsCredentials();
  if (!creds?.caCertPem) return c.notFound();
  return new Response(creds.caCertPem, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-x509-ca-cert',
      'Content-Disposition': 'attachment; filename="AuraMix-Local-Root-CA.crt"',
      'Cache-Control': 'no-store',
    },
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
app.route('/api/scrobble', scrobbleRoutes);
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

function resolveStaticWebRoot(): string {
  if (process.env.AURAMIX_STATIC_WEB_DIR) return process.env.AURAMIX_STATIC_WEB_DIR;
  const candidates = [
    path.resolve(process.cwd(), 'apps/web/dist'),
    path.resolve(__dirname, '../../web/dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) return dir;
  }
  return '';
}

// Serve compiled @auramix/web static SPA bundle when running inside packaged Desktop App or standalone LAN host
app.get('*', async (c) => {
  const reqUrl = new URL(c.req.url);
  const reqPath = decodeURIComponent(reqUrl.pathname);
  if (reqPath.startsWith('/api/') || reqPath.startsWith('/ws/')) {
    return c.notFound();
  }

  // Plain http:// works on LAN by default; only opt in to the HTTPS upgrade with AURAMIX_FORCE_HTTPS=1
  const encryptedSocket = Boolean(
    (c.env?.incoming?.socket as { encrypted?: boolean } | undefined)?.encrypted
  );
  const activeHttpsPort = Number.parseInt(process.env.AURAMIX_HTTPS_PORT || '', 10);
  if (
    process.env.AURAMIX_FORCE_HTTPS === '1' &&
    !isLocalAccountRequest(c) &&
    !encryptedSocket &&
    reqUrl.protocol === 'http:' &&
    c.req.header('X-Forwarded-Proto') !== 'https' &&
    Number.isFinite(activeHttpsPort) &&
    activeHttpsPort > 0
  ) {
    return c.redirect(
      `https://${reqUrl.hostname}:${activeHttpsPort}${reqUrl.pathname}${reqUrl.search}`,
      302
    );
  }

  const staticRoot = resolveStaticWebRoot();
  if (!staticRoot) {
    // In local `npm run dev` (before `npm run build`), forward LAN HTTPS SPA requests to Vite (:5173)
    try {
      const viteUrl = `http://127.0.0.1:5173${reqUrl.pathname}${reqUrl.search}`;
      const upstream = await fetch(viteUrl, { signal: AbortSignal.timeout(3000) });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          'Content-Type': upstream.headers.get('content-type') || 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
        },
      });
    } catch {
      return c.notFound();
    }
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

function bindHttpServer(
  portToTry: number,
  hostname: string,
  allowFallback: boolean
): Promise<{ server: ServerType; port: number }> {
  return new Promise((resolve, reject) => {
    try {
      const srv = serve(
        {
          fetch: app.fetch,
          port: portToTry,
          hostname,
        },
        (info) => {
          resolve({ server: srv, port: info.port });
        }
      );
      injectWebSocket(srv);
      srv.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && allowFallback) {
          console.warn(`[AuraMix API] HTTP port ${portToTry} in use, binding dynamic port...`);
          bindHttpServer(0, hostname, false).then(resolve, reject);
        } else {
          reject(err);
        }
      });
    } catch (err) {
      reject(err);
    }
  });
}

function bindHttpsServer(
  portToTry: number,
  hostname: string,
  keyPem: string,
  certChainPem: string,
  allowFallback: boolean
): Promise<{ server: ServerType; port: number } | null> {
  return new Promise((resolve) => {
    try {
      const srv = serve(
        {
          fetch: app.fetch,
          createServer: createHttpsServer,
          serverOptions: {
            key: keyPem,
            cert: certChainPem,
          },
          port: portToTry,
          hostname,
        },
        (info) => {
          resolve({ server: srv, port: info.port });
        }
      );
      injectWebSocket(srv);
      srv.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && allowFallback) {
          console.warn(`[AuraMix API] HTTPS port ${portToTry} in use, binding dynamic port...`);
          bindHttpsServer(0, hostname, keyPem, certChainPem, false).then(resolve);
        } else {
          console.warn('[AuraMix API] Optional LAN HTTPS listener warning:', err.message);
          resolve(null);
        }
      });
    } catch (err) {
      console.warn('[AuraMix API] Could not start LAN HTTPS listener:', err);
      resolve(null);
    }
  });
}

export async function startApiServer(
  preferredPort?: number,
  hostname?: string
): Promise<{ port: number; httpsPort?: number | null; close: () => void }> {
  const preloaded = preloadMachineEnvironment(AURAMIX_DATA_DIR);
  const httpPortToUse = preferredPort ?? preloaded.preferredHttpPort;
  const hostToUse = hostname ?? (process.env.AURAMIX_HOST || '0.0.0.0');

  const httpBound = await bindHttpServer(httpPortToUse, hostToUse, true);
  process.env.AURAMIX_ACTIVE_PORT = String(httpBound.port);
  console.log(`[AuraMix API] HTTP listening on http://${hostToUse}:${httpBound.port}`);

  let httpsBound: { server: ServerType; port: number } | null = null;
  try {
    const detected = await detectMachineIpv4Interfaces();
    const tlsCreds = ensureLocalTlsCredentials(
      path.join(AURAMIX_DATA_DIR, 'tls'),
      detected.interfaces.map((i) => i.ip),
      [os.hostname()]
    );
    httpsBound = await bindHttpsServer(
      preloaded.preferredHttpsPort,
      hostToUse,
      tlsCreds.keyPem,
      tlsCreds.certChainPem,
      true
    );
    if (httpsBound) {
      console.log(`[AuraMix API] Built-in HTTPS listening on https://${hostToUse}:${httpsBound.port}`);
    }
  } catch (err) {
    console.warn('[AuraMix API] Local TLS setup warning:', err);
  }

  const summary = await syncMachineEnvironment({
    dataDir: AURAMIX_DATA_DIR,
    httpPort: httpBound.port,
    httpsPort: httpsBound?.port ?? null,
    onTlsUpdated: (nextCreds) => {
      const srv = httpsBound?.server;
      if (srv && 'setSecureContext' in srv && typeof srv.setSecureContext === 'function') {
        srv.setSecureContext({
          key: nextCreds.keyPem,
          cert: nextCreds.certChainPem,
        });
      }
    },
  });

  if (summary.publicOrigin) {
    console.log(
      `[AuraMix AutoEnv] Synced ${summary.envFilePath} -> AURAMIX_PUBLIC_ORIGIN=${summary.publicOrigin}`
    );
  }

  startLanDiscovery(httpBound.port);
  void runPlaylistMetadataBackfill();

  return {
    port: httpBound.port,
    httpsPort: httpsBound?.port ?? null,
    close: () => {
      stopLanDiscovery();
      try {
        httpBound.server.close();
      } catch {
        // ignore
      }
      try {
        httpsBound?.server.close();
      } catch {
        // ignore
      }
    },
  };
}

if (process.env.AURAMIX_EMBEDDED !== '1') {
  void startApiServer();
}
