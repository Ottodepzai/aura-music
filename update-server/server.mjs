import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number.parseInt(process.env.PORT || '4010', 10);
const HOST = process.env.HOST || '0.0.0.0';
const ADMIN_TOKEN = (process.env.ADMIN_TOKEN || '').trim();

const PUBLIC_DIR = path.join(__dirname, 'public');
const RELEASES_DIR = path.join(__dirname, 'releases');
const MONOREPO_RELEASE_DIR = path.resolve(__dirname, '../release');
const DESKTOP_UPDATE_CFG_PATH = path.resolve(__dirname, '../apps/desktop/extra/update-config.json');
const META_PATH = path.join(RELEASES_DIR, 'release-meta.json');
const LATEST_YML_PATH = path.join(RELEASES_DIR, 'latest.yml');

fs.mkdirSync(RELEASES_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.exe': 'application/vnd.microsoft.portable-executable',
  '.blockmap': 'application/octet-stream',
  '.zip': 'application/zip',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function computeFileSha512Base64(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512');
    const rs = fs.createReadStream(filePath);
    rs.on('error', reject);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('base64')));
  });
}

function linkOrCopyFile(src, dest) {
  if (!fs.existsSync(src)) return false;
  if (path.resolve(src) === path.resolve(dest)) return true;
  try {
    if (fs.existsSync(dest)) fs.unlinkSync(dest);
  } catch {
    // ignore
  }
  try {
    // Hardlink on same NTFS volume uses 0 extra MB while creating a real standalone file
    fs.linkSync(src, dest);
    return true;
  } catch {
    fs.copyFileSync(src, dest);
    return true;
  }
}

function buildLatestYmlString(meta) {
  const cleanNotes = String(meta.releaseNotes || '')
    .replace(/\r\n/g, '\n')
    .trim();

  const lines = [
    `version: ${meta.version}`,
    'files:',
    `  - url: ${meta.exeFile}`,
    `    sha512: ${meta.sha512}`,
    `    size: ${meta.sizeBytes}`,
    `path: ${meta.exeFile}`,
    `sha512: ${meta.sha512}`,
    `releaseDate: '${meta.releaseDate}'`,
  ];

  if (cleanNotes) {
    if (cleanNotes.includes('\n')) {
      lines.push('releaseNotes: |-');
      for (const ln of cleanNotes.split('\n')) {
        lines.push(`  ${ln}`);
      }
    } else {
      lines.push(`releaseNotes: '${cleanNotes.replace(/'/g, "''")}'`);
    }
  }

  return `${lines.join('\n')}\n`;
}

function readMeta() {
  if (fs.existsSync(META_PATH)) {
    try {
      return JSON.parse(fs.readFileSync(META_PATH, 'utf-8'));
    } catch {
      // fall through
    }
  }
  return {
    appName: 'AuraMix Ultimate',
    channel: 'stable',
    version: '1.0.0',
    title: 'AuraMix Ultimate Studio Noir',
    exeFile: 'AuraMix-Setup-1.0.0.exe',
    sha512: '',
    sizeBytes: 0,
    hasBlockmap: false,
    releaseDate: new Date().toISOString(),
    releaseNotes:
      '• Hoàn thiện kết nối Discord Rich Presence Local IPC\n• Sửa triệt để bộ nhớ đệm âm thanh tốc độ cao (.m4a)\n• Hỗ trợ nghe & tải nhạc/video TikTok, 8D Audio chạy nền & tự động cập nhật Delta',
    publicFeedUrl: `http://localhost:${PORT}/releases/`,
    history: [],
  };
}

function writeMetaAndYml(nextMeta, customRawYml = null) {
  fs.mkdirSync(RELEASES_DIR, { recursive: true });
  fs.writeFileSync(META_PATH, `${JSON.stringify(nextMeta, null, 2)}\n`, 'utf-8');
  const yml = customRawYml && customRawYml.trim() ? `${customRawYml.trim()}\n` : buildLatestYmlString(nextMeta);
  fs.writeFileSync(LATEST_YML_PATH, yml, 'utf-8');
  return { meta: nextMeta, yml };
}

async function syncFromMonorepoReleaseDir(overrideNotes, overrideVersion) {
  const searchDirs = [MONOREPO_RELEASE_DIR, RELEASES_DIR].filter((d) => fs.existsSync(d));
  let newestExe = null;

  for (const dir of searchDirs) {
    const entries = fs
      .readdirSync(dir)
      .filter((f) => /^AuraMix-Setup-.*\.exe$/i.test(f))
      .map((name) => {
        const full = path.join(dir, name);
        const st = fs.statSync(full);
        return { name, full, dir, size: st.size, mtimeMs: st.mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    if (entries.length > 0) {
      newestExe = entries[0];
      break;
    }
  }

  const current = readMeta();
  if (!newestExe) {
    if (!fs.existsSync(LATEST_YML_PATH) && current.sha512) {
      writeMetaAndYml(current);
    }
    return current;
  }

  const destExe = path.join(RELEASES_DIR, newestExe.name);
  linkOrCopyFile(newestExe.full, destExe);

  const srcBlockmap = `${newestExe.full}.blockmap`;
  const destBlockmap = `${destExe}.blockmap`;
  const hasBlockmap = linkOrCopyFile(srcBlockmap, destBlockmap) || fs.existsSync(destBlockmap);

  const verFromFilename = newestExe.name.match(/AuraMix-Setup-([0-9]+\.[0-9]+\.[0-9]+[^\s]*?)\.exe/i)?.[1];
  const version = (overrideVersion || verFromFilename || current.version || '1.0.0').trim();

  // If target version differs from exe filename, also alias AuraMix-Setup-<version>.exe so electron-updater resolves cleanly
  const desiredExeName = `AuraMix-Setup-${version}.exe`;
  const desiredExePath = path.join(RELEASES_DIR, desiredExeName);
  if (desiredExeName !== newestExe.name) {
    linkOrCopyFile(destExe, desiredExePath);
    if (hasBlockmap) {
      linkOrCopyFile(destBlockmap, `${desiredExePath}.blockmap`);
    }
  }

  const finalExePath = fs.existsSync(desiredExePath) ? desiredExePath : destExe;
  const finalExeName = path.basename(finalExePath);
  const stat = fs.statSync(finalExePath);
  const sha512 = await computeFileSha512Base64(finalExePath);
  const nowIso = new Date().toISOString();

  const nextMeta = {
    ...current,
    version,
    exeFile: finalExeName,
    sha512,
    sizeBytes: stat.size,
    hasBlockmap: fs.existsSync(`${finalExePath}.blockmap`),
    releaseDate: nowIso,
    releaseNotes:
      typeof overrideNotes === 'string' && overrideNotes.trim()
        ? overrideNotes.trim()
        : current.releaseNotes,
    history: [
      {
        version,
        exeFile: finalExeName,
        sizeBytes: stat.size,
        releaseDate: nowIso,
      },
      ...(current.history || []).filter((h) => h.version !== version),
    ].slice(0, 12),
  };

  writeMetaAndYml(nextMeta);
  return nextMeta;
}

// Auto-bootstrap on boot so releases/latest.yml is immediately live!
await syncFromMonorepoReleaseDir().catch((err) => {
  console.warn('[UpdateServer] Initial sync warning:', err);
});

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range, x-admin-token');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function checkAdminAuth(req, res) {
  if (!ADMIN_TOKEN) return true;
  const provided = (req.headers['x-admin-token'] || '').toString().trim();
  if (provided === ADMIN_TOKEN) return true;
  sendJson(res, 401, { error: 'Sai mã bảo mật ADMIN_TOKEN' });
  return false;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 5 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf-8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function serveFileWithRange(req, res, filePath, forceAttachment = false) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_MAP[ext] || 'application/octet-stream';
  const fileName = path.basename(filePath);
  const isYml = ext === '.yml' || ext === '.yaml';

  const baseHeaders = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': isYml || ext === '.html' ? 'no-cache, no-store, must-revalidate' : 'public, max-age=300',
    ...(forceAttachment
      ? { 'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName)}"` }
      : {}),
  };

  if (req.method === 'HEAD') {
    res.writeHead(200, { ...baseHeaders, 'Content-Length': String(stat.size) });
    res.end();
    return;
  }

  const range = req.headers.range;
  if (range && range.startsWith('bytes=') && stat.size > 0) {
    const firstRange = range.replace('bytes=', '').split(',')[0].trim();
    const [sStr, eStr] = firstRange.split('-');
    let start = sStr ? Number.parseInt(sStr, 10) : 0;
    let end = eStr ? Number.parseInt(eStr, 10) : stat.size - 1;
    if (!sStr && eStr) {
      start = Math.max(0, stat.size - Number.parseInt(eStr, 10));
      end = stat.size - 1;
    }
    start = Math.max(0, Math.min(stat.size - 1, Number.isNaN(start) ? 0 : start));
    end = Math.max(start, Math.min(stat.size - 1, Number.isNaN(end) ? stat.size - 1 : end));

    res.writeHead(206, {
      ...baseHeaders,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Content-Length': String(end - start + 1),
    });
    const rs = fs.createReadStream(filePath, { start, end });
    rs.on('error', () => res.end());
    rs.pipe(res);
    return;
  }

  res.writeHead(200, {
    ...baseHeaders,
    'Content-Length': String(stat.size),
  });
  const rs = fs.createReadStream(filePath);
  rs.on('error', () => res.end());
  rs.pipe(res);
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || `localhost:${PORT}`}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);
  const origin = `${parsedUrl.protocol}//${parsedUrl.host}`;

  // 1. Live Release Metadata API for Web UI & Monitoring
  if (req.method === 'GET' && pathname === '/api/release-info') {
    const meta = readMeta();
    const latestYmlRaw = fs.existsSync(LATEST_YML_PATH)
      ? fs.readFileSync(LATEST_YML_PATH, 'utf-8')
      : buildLatestYmlString(meta);
    const files = fs
      .readdirSync(RELEASES_DIR)
      .filter((f) => f !== 'release-meta.json')
      .map((name) => {
        const st = fs.statSync(path.join(RELEASES_DIR, name));
        return {
          name,
          sizeBytes: st.size,
          updatedAt: st.mtime.toISOString(),
          url: `${origin}/releases/${encodeURIComponent(name)}`,
        };
      });

    let bundledFeed = null;
    if (fs.existsSync(DESKTOP_UPDATE_CFG_PATH)) {
      try {
        bundledFeed = JSON.parse(fs.readFileSync(DESKTOP_UPDATE_CFG_PATH, 'utf-8'));
      } catch {
        // ignore
      }
    }

    sendJson(res, 200, {
      ok: true,
      requiresToken: Boolean(ADMIN_TOKEN),
      feedUrl: `${origin}/releases/`,
      downloadUrl: `${origin}/releases/${encodeURIComponent(meta.exeFile)}`,
      meta,
      latestYmlRaw,
      files,
      bundledDesktopFeed: bundledFeed,
    });
    return;
  }

  // 2. Edit & Save Version / Release Notes / Custom latest.yml directly from Web UI
  if (req.method === 'POST' && pathname === '/api/admin/save-metadata') {
    if (!checkAdminAuth(req, res)) return;
    try {
      const body = await readJsonBody(req);
      const current = readMeta();
      const nextVer = String(body.version || current.version || '1.0.0').trim();
      const nextTitle = String(body.title ?? current.title ?? 'AuraMix Ultimate').trim();
      const nextNotes = String(body.releaseNotes ?? current.releaseNotes ?? '').trim();
      const nextChannel = String(body.channel || current.channel || 'stable').trim();
      const nextPublicFeedUrl = String(body.publicFeedUrl || current.publicFeedUrl || `${origin}/releases/`).trim();

      let exeFile = String(body.exeFile || current.exeFile || `AuraMix-Setup-${nextVer}.exe`).trim();
      let sha512 = current.sha512;
      let sizeBytes = current.sizeBytes;
      let hasBlockmap = current.hasBlockmap;

      // If version changed and existing .exe is present, automatically alias AuraMix-Setup-<nextVer>.exe & recompute hash
      const existingExePath = path.join(RELEASES_DIR, current.exeFile);
      const desiredExeName = `AuraMix-Setup-${nextVer}.exe`;
      const desiredExePath = path.join(RELEASES_DIR, desiredExeName);

      if (body.autoAliasInstaller !== false && fs.existsSync(existingExePath)) {
        if (desiredExeName !== current.exeFile && !fs.existsSync(desiredExePath)) {
          linkOrCopyFile(existingExePath, desiredExePath);
          if (fs.existsSync(`${existingExePath}.blockmap`)) {
            linkOrCopyFile(`${existingExePath}.blockmap`, `${desiredExePath}.blockmap`);
          }
        }
        const activePath = fs.existsSync(desiredExePath) ? desiredExePath : existingExePath;
        const activeStat = fs.statSync(activePath);
        exeFile = path.basename(activePath);
        if (!sha512 || sizeBytes !== activeStat.size) {
          sha512 = await computeFileSha512Base64(activePath);
        }
        sizeBytes = activeStat.size;
        hasBlockmap = fs.existsSync(`${activePath}.blockmap`);
      }

      const nowIso = new Date().toISOString();
      const updated = {
        ...current,
        version: nextVer,
        title: nextTitle,
        channel: nextChannel,
        releaseNotes: nextNotes,
        publicFeedUrl: nextPublicFeedUrl,
        exeFile,
        sha512,
        sizeBytes,
        hasBlockmap,
        releaseDate: nowIso,
        history: [
          { version: nextVer, exeFile, sizeBytes, releaseDate: nowIso },
          ...(current.history || []).filter((h) => h.version !== nextVer),
        ].slice(0, 12),
      };

      const customYml = typeof body.customLatestYml === 'string' && body.customLatestYml.trim()
        ? body.customLatestYml
        : null;

      const saved = writeMetaAndYml(updated, customYml);
      sendJson(res, 200, {
        ok: true,
        message: `Đã xuất bản phiên bản v${nextVer} lên kênh Auto-Update!`,
        meta: saved.meta,
        latestYmlRaw: saved.yml,
      });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request' });
    }
    return;
  }

  // 3. 1-Click Sync artifacts from Monorepo ./release folder
  if (req.method === 'POST' && pathname === '/api/admin/sync-local-release') {
    if (!checkAdminAuth(req, res)) return;
    try {
      const body = await readJsonBody(req);
      const synced = await syncFromMonorepoReleaseDir(body.releaseNotes, body.version);
      sendJson(res, 200, {
        ok: true,
        message: `Đã đồng bộ bộ cài ${synced.exeFile} (v${synced.version}) & mã băm SHA-512!`,
        meta: synced,
      });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Sync failed' });
    }
    return;
  }

  // 4. Streaming Binary Upload (PUT /api/admin/upload/:filename) for Browser Drag-and-Drop (.exe / .blockmap)
  if (req.method === 'PUT' && pathname.startsWith('/api/admin/upload/')) {
    if (!checkAdminAuth(req, res)) return;
    const rawName = path.basename(pathname.slice('/api/admin/upload/'.length));
    const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!safeName) {
      sendJson(res, 400, { error: 'Invalid filename' });
      return;
    }

    const destPath = path.join(RELEASES_DIR, safeName);
    const tmpUpload = `${destPath}.uploading`;
    const ws = fs.createWriteStream(tmpUpload);
    const hash = crypto.createHash('sha512');
    let bytes = 0;

    req.on('data', (chunk) => {
      bytes += chunk.length;
      hash.update(chunk);
    });

    req.pipe(ws);

    ws.on('finish', () => {
      try {
        if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
        fs.renameSync(tmpUpload, destPath);
        const sha512 = hash.digest('base64');

        // If uploaded file is an .exe installer, automatically update metadata & regenerate latest.yml!
        let meta = readMeta();
        if (safeName.toLowerCase().endsWith('.exe')) {
          const detectedVer =
            safeName.match(/([0-9]+\.[0-9]+\.[0-9]+[^\s]*?)\.exe$/i)?.[1] || meta.version;
          const nowIso = new Date().toISOString();
          meta = {
            ...meta,
            version: detectedVer,
            exeFile: safeName,
            sha512,
            sizeBytes: bytes,
            hasBlockmap: fs.existsSync(`${destPath}.blockmap`),
            releaseDate: nowIso,
            history: [
              { version: detectedVer, exeFile: safeName, sizeBytes: bytes, releaseDate: nowIso },
              ...(meta.history || []).filter((h) => h.version !== detectedVer),
            ].slice(0, 12),
          };
          writeMetaAndYml(meta);
        } else if (safeName.toLowerCase().endsWith('.blockmap')) {
          meta = {
            ...meta,
            hasBlockmap: fs.existsSync(path.join(RELEASES_DIR, `${meta.exeFile}.blockmap`)),
          };
          writeMetaAndYml(meta);
        }

        sendJson(res, 200, {
          ok: true,
          file: safeName,
          sizeBytes: bytes,
          sha512,
          meta,
        });
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Upload finalize failed' });
      }
    });

    ws.on('error', (err) => {
      try {
        if (fs.existsSync(tmpUpload)) fs.unlinkSync(tmpUpload);
      } catch {
        // ignore
      }
      sendJson(res, 500, { error: err.message });
    });
    return;
  }

  // 5. Bind this Web Feed URL into apps/desktop/extra/update-config.json (for future .exe builds)
  if (req.method === 'POST' && pathname === '/api/admin/bind-app-feed') {
    if (!checkAdminAuth(req, res)) return;
    try {
      const body = await readJsonBody(req);
      const feedUrl = String(body.feedUrl || `${origin}/releases/`).trim();
      const normalized = feedUrl.endsWith('/') ? feedUrl : `${feedUrl}/`;

      fs.mkdirSync(path.dirname(DESKTOP_UPDATE_CFG_PATH), { recursive: true });
      fs.writeFileSync(
        DESKTOP_UPDATE_CFG_PATH,
        `${JSON.stringify({ feedProvider: 'generic', feedTarget: normalized }, null, 2)}\n`,
        'utf-8'
      );

      const current = readMeta();
      writeMetaAndYml({ ...current, publicFeedUrl: normalized });

      sendJson(res, 200, {
        ok: true,
        feedUrl: normalized,
        message: `Đã gắn URL ${normalized} làm nguồn cập nhật mặc định trong apps/desktop/extra/update-config.json!`,
      });
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to bind feed URL' });
    }
    return;
  }

  // 6. Serve electron-updater feed & binary artifacts at BOTH /releases/* AND root /*.yml|*.exe|*.blockmap
  const isRootReleaseAsset =
    /^\/[^/]+\.(yml|yaml|exe|blockmap)$/i.test(pathname);
  if (pathname.startsWith('/releases/') || isRootReleaseAsset) {
    const relName = path.basename(
      pathname.startsWith('/releases/') ? pathname.slice('/releases/'.length) : pathname
    );
    if (!relName) {
      sendJson(res, 200, { ok: true, latestYml: `${origin}/releases/latest.yml` });
      return;
    }
    let targetPath = path.join(RELEASES_DIR, relName);
    if (!fs.existsSync(targetPath)) {
      const fallbackMono = path.join(MONOREPO_RELEASE_DIR, relName);
      if (fs.existsSync(fallbackMono)) targetPath = fallbackMono;
    }
    const isDirectExeDownload = parsedUrl.searchParams.get('download') === '1';
    serveFileWithRange(req, res, targetPath, isDirectExeDownload);
    return;
  }

  // Return clean 404 (not HTML) for any missing .yml/.exe/.blockmap path
  if (/\.(yml|yaml|exe|blockmap)$/i.test(pathname)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  // 7. Serve Editable Static Web Portal UI (/public/*)
  const cleanRel = pathname === '/' || pathname === '/admin' ? '/index.html' : pathname;
  const staticPath = path.resolve(PUBLIC_DIR, `.${cleanRel}`);
  if (!staticPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(staticPath) && fs.statSync(staticPath).isFile()) {
    serveFileWithRange(req, res, staticPath, false);
    return;
  }

  serveFileWithRange(req, res, path.join(PUBLIC_DIR, 'index.html'), false);
});

server.listen(PORT, HOST, () => {
  console.log(`\n==================================================================`);
  console.log(`  AuraMix Web Auto-Update Server & Visual Release Admin Portal`);
  console.log(`  • Trang Tải & Quản Trị Web : http://localhost:${PORT}`);
  console.log(`  • Nguồn Auto-Update Feed   : http://localhost:${PORT}/releases/`);
  console.log(`  • Manifest electron-updater: http://localhost:${PORT}/releases/latest.yml`);
  console.log(`==================================================================\n`);
});
