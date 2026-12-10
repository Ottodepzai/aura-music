import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { writeBuildFeed } from './build-feed.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopDir, '../..');
const distDir = path.join(desktopDir, 'dist');
const buildResDir = path.join(desktopDir, 'build');
const extraBinDir = path.join(desktopDir, 'extra', 'bin');

// CRC32 table for valid PNG chunks
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Renders a crisp Studio Noir Obsidian + Liquid Gold Vinyl Disc RGBA PNG at `size x size`
 */
function renderAuraMixIconPng(size, width = size) {
  const raw = Buffer.alloc(size * (1 + width * 4));
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const half = size / 2;
  const cornerR = size * 0.23;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // PNG filter type None

    for (let x = 0; x < size; x++) {
      const pxOffset = rowStart + 1 + (x + Math.floor((width - size) / 2)) * 4;
      // Rounded squircle SDF
      const qx = Math.abs(x - cx) - (half - cornerR);
      const qy = Math.abs(y - cy) - (half - cornerR);
      const sdf =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
        Math.min(Math.max(qx, qy), 0) -
        cornerR;

      if (sdf > 0.8) {
        raw[pxOffset] = 0;
        raw[pxOffset + 1] = 0;
        raw[pxOffset + 2] = 0;
        raw[pxOffset + 3] = 0;
        continue;
      }

      const edgeAlpha = sdf > -0.8 ? Math.max(0, Math.min(1, (0.8 - sdf) / 1.6)) : 1;

      // Obsidian squircle base
      let r = 12;
      let g = 13;
      let b = 19;

      const dx = (x - cx) / half;
      const dy = (y - cy) / half;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);

      // Subtle diagonal specular aura
      const glow = Math.max(0, 1 - Math.hypot(dx + 0.35, dy + 0.35) * 0.95);
      r += Math.round(glow * 24);
      g += Math.round(glow * 19);
      b += Math.round(glow * 12);

      // Vinyl disc body (dist <= 0.76)
      if (dist <= 0.77) {
        const sheen = Math.pow(Math.abs(Math.sin(angle * 2 + 0.65)), 5) * 0.38;
        const groove = 0.5 + 0.5 * Math.sin(dist * 75);
        r = Math.round(18 + sheen * 110 + groove * 7);
        g = Math.round(19 + sheen * 92 + groove * 7);
        b = Math.round(27 + sheen * 55 + groove * 9);

        // Outer gold rim
        if (dist > 0.72) {
          r = 226;
          g = 178;
          b = 86;
        }
      }

      // Center Liquid Gold Vinyl Label (dist <= 0.29)
      if (dist <= 0.29) {
        const grad = 0.6 + 0.4 * (( -dx - dy + 1.4 ) / 2.8);
        r = Math.min(255, Math.round(234 * grad + 35));
        g = Math.min(255, Math.round(180 * grad + 22));
        b = Math.min(255, Math.round(78 * grad + 12));
      }

      // Spindle hole (dist <= 0.075)
      if (dist <= 0.075) {
        r = 10;
        g = 11;
        b = 15;
      }

      raw[pxOffset] = r;
      raw[pxOffset + 1] = g;
      raw[pxOffset + 2] = b;
      raw[pxOffset + 3] = Math.round(edgeAlpha * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildWindowsIco(sizes) {
  const pngs = sizes.map((sz) => ({ size: sz, data: renderAuraMixIconPng(sz) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(pngs.length, 4);

  const dirEntries = Buffer.alloc(16 * pngs.length);
  let dataOffset = 6 + 16 * pngs.length;

  pngs.forEach((item, idx) => {
    const base = idx * 16;
    dirEntries[base] = item.size >= 256 ? 0 : item.size;
    dirEntries[base + 1] = item.size >= 256 ? 0 : item.size;
    dirEntries[base + 2] = 0;
    dirEntries[base + 3] = 0;
    dirEntries.writeUInt16LE(1, base + 4); // planes
    dirEntries.writeUInt16LE(32, base + 6); // bpp
    dirEntries.writeUInt32LE(item.data.length, base + 8);
    dirEntries.writeUInt32LE(dataOffset, base + 12);
    dataOffset += item.data.length;
  });

  return Buffer.concat([header, dirEntries, ...pngs.map((p) => p.data)]);
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

async function main() {
  const esbuild = await import('esbuild');

  fs.mkdirSync(distDir, { recursive: true });
  fs.mkdirSync(buildResDir, { recursive: true });
  fs.mkdirSync(extraBinDir, { recursive: true });

  // 1. Generate branded Windows .ico (256, 64, 48, 32, 16) + 256px PNG icon
  const icoBuf = buildWindowsIco([256, 64, 48, 32, 16]);
  fs.writeFileSync(path.join(buildResDir, 'icon.ico'), icoBuf);
  const png256 = renderAuraMixIconPng(256);
  fs.writeFileSync(path.join(buildResDir, 'icon.png'), png256);
  fs.writeFileSync(path.join(distDir, 'icon.png'), png256);
  const tileDir = path.join(buildResDir, 'appx');
  fs.mkdirSync(tileDir, { recursive: true });
  for (const [filename, size, width] of [
    ['StoreLogo.png', 50, 50], ['Square44x44Logo.png', 44, 44],
    ['Square150x150Logo.png', 150, 150], ['Wide310x150Logo.png', 150, 310],
  ]) {
    fs.writeFileSync(path.join(tileDir, filename), renderAuraMixIconPng(size, width));
  }

  // 2. Copy compiled @auramix/web SPA into apps/desktop/dist/web
  const webDistSrc = path.join(repoRoot, 'apps', 'web', 'dist');
  if (!fs.existsSync(path.join(webDistSrc, 'index.html'))) {
    throw new Error(
      `Missing compiled web frontend at ${webDistSrc}. Run "npm run build" at root first.`
    );
  }
  const webDistTarget = path.join(distDir, 'web');
  fs.rmSync(webDistTarget, { recursive: true, force: true });
  copyDirRecursive(webDistSrc, webDistTarget);

  // 3. Ensure a true standalone (>= 5 MB PyInstaller, zero-Python-required) yt-dlp.exe is bundled
  // so ANY clean Windows PC can stream & download YouTube + TikTok out of the box!
  const apiYtDlp = path.join(repoRoot, 'apps', 'api', '.bin', 'yt-dlp.exe');
  const targetBundledYtDlp = path.join(extraBinDir, 'yt-dlp.exe');
  const hasStandaloneLocal =
    fs.existsSync(apiYtDlp) && fs.statSync(apiYtDlp).size > 5_000_000;
  const hasStandaloneBundled =
    fs.existsSync(targetBundledYtDlp) && fs.statSync(targetBundledYtDlp).size > 5_000_000;

  if (hasStandaloneLocal) {
    fs.copyFileSync(apiYtDlp, targetBundledYtDlp);
  } else if (!hasStandaloneBundled) {
    console.log('[AuraMix Desktop] Downloading official standalone yt-dlp.exe (zero-Python required)...');
    try {
      const resp = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe', {
        redirect: 'follow',
      });
      if (resp.ok) {
        const bytes = new Uint8Array(await resp.arrayBuffer());
        if (bytes.byteLength > 5_000_000) {
          fs.mkdirSync(path.dirname(apiYtDlp), { recursive: true });
          fs.writeFileSync(apiYtDlp, bytes);
          fs.writeFileSync(targetBundledYtDlp, bytes);
          console.log(`[AuraMix Desktop] Bundled standalone yt-dlp.exe (${(bytes.byteLength / 1048576).toFixed(1)} MB)`);
        }
      }
    } catch (e) {
      console.warn('[AuraMix Desktop] Standalone yt-dlp download warning, falling back to local binary:', e);
      if (fs.existsSync(apiYtDlp)) {
        fs.copyFileSync(apiYtDlp, targetBundledYtDlp);
      }
    }
  }

  writeBuildFeed();

  // 5. Bundle Electron Main, Preload & Embedded API Server via esbuild
  await esbuild.build({
    entryPoints: [path.join(desktopDir, 'src', 'main.ts')],
    outfile: path.join(distDir, 'main.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: ['electron', './api-server.cjs'],
    sourcemap: false,
  });

  await esbuild.build({
    entryPoints: [path.join(desktopDir, 'src', 'preload.ts')],
    outfile: path.join(distDir, 'preload.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: ['electron'],
    sourcemap: false,
  });

  await esbuild.build({
    entryPoints: [path.join(repoRoot, 'apps', 'api', 'src', 'index.ts')],
    outfile: path.join(distDir, 'api-server.cjs'),
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    external: ['electron', 'better-sqlite3', 'node:sqlite'],
    banner: {
      js: 'const __importMetaUrl = require("node:url").pathToFileURL(__filename).href;',
    },
    define: {
      'import.meta.url': '__importMetaUrl',
    },
    sourcemap: false,
  });

  console.log('[AuraMix Desktop] Prepared self-contained desktop bundle in apps/desktop/dist/');
}

main().catch((err) => {
  console.error('[AuraMix Desktop] Bundle preparation failed:', err);
  process.exit(1);
});
