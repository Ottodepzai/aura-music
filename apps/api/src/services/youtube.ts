import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ALL_CAMELOT_KEYS, type CamelotKey, type Track } from '@auramix/shared';
import { Innertube, Log, Platform, UniversalCache } from 'youtubei.js';
import { buildDemoTrackObject, DEMO_TRACKS } from './demoAudio.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localBinDir = process.env.AURAMIX_DATA_DIR
  ? path.join(path.resolve(process.env.AURAMIX_DATA_DIR), 'bin')
  : path.resolve(__dirname, '../../.bin');
const bundledBinDir = process.env.AURAMIX_BIN_DIR
  ? path.resolve(process.env.AURAMIX_BIN_DIR)
  : path.resolve(__dirname, '../../.bin');

Log.setLevel(Log.Level.NONE);
Platform.shim.eval = async (
  data: { output: string },
  env: Record<string, unknown>
): Promise<unknown> => {
  const properties: string[] = [];
  if (env.n) properties.push(`n: exportedVars.nFunction("${String(env.n)}")`);
  if (env.sig) properties.push(`sig: exportedVars.sigFunction("${String(env.sig)}")`);
  const code = `${data.output}\nreturn { ${properties.join(', ')} };`;
  return new Function(code)();
};

let innertubePromise: Promise<Innertube> | null = null;

export function getInnertube(): Promise<Innertube> {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      cache: new UniversalCache(false),
      generate_session_locally: true,
    }).catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}

export function isValidYouTubeVideoId(id: string | undefined | null): id is string {
  if (!id) return false;
  return /^[A-Za-z0-9_-]{11}$/.test(id.trim());
}

export function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function estimateBpmAndKey(title: string, artist: string): { bpm: number; camelotKey: CamelotKey } {
  const lower = `${title} ${artist}`.toLowerCase();
  const h = hashString(lower);
  let baseBpm = 120;
  if (/dnb|drum\s*&?\s*bass|jungle|nightcore/.test(lower)) {
    baseBpm = 168 + (h % 10);
  } else if (/techno|trance|hard|eurodance/.test(lower)) {
    baseBpm = 132 + (h % 10);
  } else if (/house|club|disco|dance|edm|remix|boiler/.test(lower)) {
    baseBpm = 122 + (h % 8);
  } else if (/lofi|lo-fi|chill|ambient|ballad|acoustic|rain/.test(lower)) {
    baseBpm = 84 + (h % 18);
  } else if (/hip\s*hop|trap|drill|rap|r&b/.test(lower)) {
    baseBpm = 94 + (h % 20);
  } else {
    baseBpm = 112 + (h % 20);
  }
  const camelotKey = ALL_CAMELOT_KEYS[h % ALL_CAMELOT_KEYS.length] ?? '8A';
  return { bpm: baseBpm, camelotKey };
}

export function parseDurationText(text?: string | null): number {
  if (!text) return 210;
  const parts = text
    .trim()
    .split(':')
    .map((n) => Number.parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 210;
  if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
  return parts[0] || 210;
}

export function wrapCoverProxy(rawUrl?: string | null, fallbackTitle = 'AuraMix'): string {
  if (!rawUrl) {
    return `/api/cover/artwork?title=${encodeURIComponent(fallbackTitle)}&artist=AuraMix`;
  }
  if (rawUrl.startsWith('/api/cover')) return rawUrl;
  const hiRes = rawUrl
    .replace(/=w\d+-h\d+[^&]*/, '=w544-h544-l90-rj')
    .replace(/100x100bb/g, '600x600bb');
  const needsSquareCrop = /ytimg\.com|img\.youtube\.com/i.test(hiRes);
  return `/api/cover?url=${encodeURIComponent(hiRes)}${needsSquareCrop ? '&square=1' : ''}`;
}

export async function searchYouTubeMusic(query: string, limit = 15): Promise<Track[]> {
  const results: Track[] = [];
  const qLower = query.trim().toLowerCase();

  for (const spec of DEMO_TRACKS) {
    if (
      spec.title.toLowerCase().includes(qLower) ||
      spec.artist.toLowerCase().includes(qLower) ||
      qLower === 'demo' ||
      qLower === 'auramix'
    ) {
      results.push(buildDemoTrackObject(spec));
    }
  }

  try {
    const yt = await getInnertube();
    const ytmSearch = await yt.music.search(query, { type: 'song' });
    const contents = (ytmSearch.songs?.contents ?? []) as Array<Record<string, unknown>>;

    for (const item of contents) {
      if (results.length >= limit) break;
      const videoId = String(item.id ?? '');
      if (!isValidYouTubeVideoId(videoId)) continue;

      const title = String(item.title ?? 'Unknown Title');
      const artistsArr = (item.artists as Array<{ name?: string }> | undefined) ?? [];
      const artist = artistsArr.map((a) => a.name).filter(Boolean).join(', ') || 'Unknown Artist';
      const albumObj = item.album as { name?: string } | undefined;
      const album = albumObj?.name || 'Single';
      const durObj = item.duration as { seconds?: number; text?: string } | undefined;
      const duration = durObj?.seconds || parseDurationText(durObj?.text);

      const thumbs =
        (item.thumbnails as Array<{ url?: string }> | undefined) ??
        ((item.thumbnail as { contents?: Array<{ url?: string }> } | undefined)?.contents ?? []);
      const rawThumb = thumbs[thumbs.length - 1]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      const { bpm, camelotKey } = estimateBpmAndKey(title, artist);
      results.push({
        id: `ytm:${videoId}`,
        streamId: videoId,
        source: 'ytm',
        title,
        artist,
        album,
        duration,
        coverUrl: wrapCoverProxy(rawThumb, title),
        bpm,
        camelotKey,
        addedAt: new Date().toISOString(),
        externalUrl: `https://music.youtube.com/watch?v=${videoId}`,
      });
    }
  } catch {
    // Fall through to standard YouTube search
  }

  if (results.length < Math.min(6, limit)) {
    const ytFallback = await searchStandardYouTube(query, limit - results.length);
    const seen = new Set(results.map((r) => r.streamId));
    for (const item of ytFallback) {
      if (!seen.has(item.streamId)) {
        results.push(item);
        seen.add(item.streamId);
      }
    }
  }

  return results.slice(0, limit);
}

function parsePublishedAt(value: string | undefined, now: number): string | undefined {
  if (!value) return;
  const label = value.trim().replace(/^premiered\s+/i, '');
  const relative = /^(\d+)\s+(second|minute|hour|day|week|month|year)s? ago$/i.exec(label);
  const units = { second: 1000, minute: 60_000, hour: 3600_000, day: 86_400_000, week: 604_800_000, month: 2_592_000_000, year: 31_536_000_000 };
  const unit = relative?.[2]?.toLowerCase() as keyof typeof units | undefined;
  const time = relative && unit ? now - Number(relative[1]) * units[unit]
    : /^(?:[A-Za-z]{3,9} \d{1,2}, \d{4}|\d{4}-\d{2}-\d{2})$/i.test(label) ? Date.parse(label) : NaN;
  if (Number.isFinite(time) && time <= now) return new Date(time).toISOString();
}

export function parseYouTubeViews(value: string | undefined): number | undefined {
  const match = /^(\d[\d,]*(?:\.\d+)?)\s*([KMB])?\s+views?$/i.exec(value?.trim() ?? '');
  if (!match) return;
  const scale: Record<string, number> = { K: 1_000, M: 1_000_000, B: 1_000_000_000 };
  const multiplier = scale[match[2]?.toUpperCase() ?? ''] ?? 1;
  const count = Math.round(Number(match[1]!.replaceAll(',', '')) * multiplier);
  return Number.isSafeInteger(count) ? count : undefined;
}

export async function searchStandardYouTube(
  query: string,
  limit = 12,
  uploadDate?: 'week' | 'month',
  prioritize?: 'popularity',
): Promise<Track[]> {
  try {
    const yt = await getInnertube();
    const search = await yt.search(query, { type: 'video', upload_date: uploadDate, prioritize });
    const videos = (search.videos ?? []) as unknown as Array<Record<string, unknown>>;
    const tracks: Track[] = [];
    const now = Date.now();

    for (const v of videos) {
      if (tracks.length >= limit) break;
      const videoId = String(v.video_id ?? v.id ?? v.content_id ?? '');
      if (!isValidYouTubeVideoId(videoId)) continue;

      const titleObj = v.title as { text?: string } | string | undefined;
      const title = typeof titleObj === 'string' ? titleObj : String(titleObj?.text ?? 'YouTube Audio');
      const authorObj = v.author as { name?: string } | undefined;
      const artist = String(authorObj?.name ?? 'YouTube Creator').replace(/\s*-\s*Topic$/i, '');
      const durObj = v.duration as { seconds?: number; text?: string } | undefined;
      if (uploadDate && !durObj?.seconds && !durObj?.text) continue;
      const duration = durObj?.seconds || parseDurationText(durObj?.text);
      const published = v.published as { text?: string } | undefined;
      const views = v.view_count as { text?: string } | undefined;
      const thumbs = (v.thumbnails as Array<{ url?: string }> | undefined) ?? [];
      const rawThumb = thumbs[0]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

      const { bpm, camelotKey } = estimateBpmAndKey(title, artist);
      tracks.push({
        id: `yt:${videoId}`,
        streamId: videoId,
        source: 'youtube',
        title,
        artist,
        album: 'YouTube',
        duration,
        coverUrl: wrapCoverProxy(rawThumb, title),
        bpm,
        camelotKey,
        addedAt: new Date().toISOString(),
        publishedAt: parsePublishedAt(published?.text, now),
        viewCount: parseYouTubeViews(views?.text),
        externalUrl: `https://www.youtube.com/watch?v=${videoId}`,
      });
    }
    return tracks;
  } catch {
    return [];
  }
}

export async function getYouTubeVideoTrack(videoId: string, platform: 'ytm' | 'youtube' = 'ytm'): Promise<Track | null> {
  if (!isValidYouTubeVideoId(videoId)) return null;
  try {
    const yt = await getInnertube();
    const info = await yt.getBasicInfo(videoId);
    const basic = info.basic_info;
    const title = basic.title || 'YouTube Track';
    const artist = (basic.author || 'Unknown Artist').replace(/\s*-\s*Topic$/i, '');
    const duration = basic.duration || 210;
    const thumb = basic.thumbnail?.[0]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const { bpm, camelotKey } = estimateBpmAndKey(title, artist);

    return {
      id: `${platform}:${videoId}`,
      streamId: videoId,
      source: platform,
      title,
      artist,
      album: platform === 'ytm' ? 'YouTube Music' : 'YouTube',
      duration,
      coverUrl: wrapCoverProxy(thumb, title),
      bpm,
      camelotKey,
      addedAt: new Date().toISOString(),
      externalUrl:
        platform === 'ytm'
          ? `https://music.youtube.com/watch?v=${videoId}`
          : `https://www.youtube.com/watch?v=${videoId}`,
    };
  } catch {
    return null;
  }
}

export async function getYouTubePlaylistTracks(
  playlistId: string,
  platform: 'ytm' | 'youtube' = 'ytm'
): Promise<{ title: string; subtitle: string; coverUrl: string; tracks: Track[]; positions: number[] }> {
  const yt = await getInnertube();
  const cleanId = playlistId.replace(/^VL/, '');
  const pl = await yt.getPlaylist(cleanId);
  const title = pl.info.title || 'Imported YouTube Playlist';
  const subtitle = pl.info.author?.name || `${pl.items.length} tracks`;
  const tracks: Track[] = [];
  const positions: number[] = [];
  const now = Date.now();

  for (const [index, item] of (pl.items as unknown as Array<Record<string, unknown>>).entries()) {
    const videoId = String(item.video_id ?? item.id ?? item.content_id ?? '');
    if (!isValidYouTubeVideoId(videoId)) continue;
    const metadata = item.metadata as {
      title?: { text?: string };
      metadata?: { metadata_rows?: Array<{ metadata_parts?: Array<{ text?: { text?: string } }> }> };
    } | undefined;
    const tObj = item.title as { text?: string } | string | undefined;
    const itemTitle = (typeof tObj === 'string' ? tObj : tObj?.text) || metadata?.title?.text;
    if (!itemTitle || /^(?:private|deleted) video$/i.test(itemTitle)) continue;
    const aObj = item.author as { name?: string } | undefined;
    const rows = metadata?.metadata?.metadata_rows ?? [];
    const channelRow = rows[0]?.metadata_parts;
    const channel = channelRow?.length === 1 ? channelRow[0]?.text?.text : undefined;
    const artist = (aObj?.name || channel || 'Unknown Artist').replace(/\s*-\s*Topic$/i, '');
    const labels = rows.flatMap((row) => row.metadata_parts?.map((part) => part.text?.text) ?? []);
    const publishedAt = labels.map((label) => parsePublishedAt(label, now)).find(Boolean);
    const dObj = item.duration as { seconds?: number; text?: string } | undefined;
    const thumbnail = item.content_image as {
      image?: Array<{ url?: string }>;
      overlays?: Array<{ badges?: Array<{ text?: string }> }>;
    } | undefined;
    const durationLabel = thumbnail?.overlays?.flatMap((overlay) => overlay.badges ?? [])
      .find((badge) => /^\d+(?::\d{2}){1,2}$/.test(badge.text ?? ''))?.text;
    const duration = dObj?.seconds || parseDurationText(dObj?.text || durationLabel);
    const thumbs = (item.thumbnails as Array<{ url?: string }> | undefined) ?? thumbnail?.image ?? [];
    const rawThumb = thumbs[0]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
    const { bpm, camelotKey } = estimateBpmAndKey(itemTitle, artist);

    positions.push(index + 1);
    tracks.push({
      id: `${platform}:${videoId}`,
      streamId: videoId,
      source: platform,
      title: itemTitle,
      artist,
      album: title,
      duration,
      coverUrl: wrapCoverProxy(rawThumb, itemTitle),
      bpm,
      camelotKey,
      addedAt: new Date().toISOString(),
      publishedAt,
      externalUrl: `https://${platform === 'ytm' ? 'music' : 'www'}.youtube.com/watch?v=${videoId}`,
    });
  }

  const coverUrl = tracks[0]?.coverUrl || wrapCoverProxy(pl.info.thumbnails?.[0]?.url, title);
  return { title, subtitle, coverUrl, tracks, positions };
}

export interface ResolvedStreamInfo {
  url: string;
  mimeType: string;
  contentLength?: number;
  httpHeaders: Record<string, string>;
  extractor: 'yt-dlp' | 'youtubei.js';
  requiresChunking?: boolean;
  expiresAt: number;
}

export interface YtDlpCommandSpec {
  cmd: string;
  prefixArgs: string[];
  label: string;
}

let cachedYtDlpRunner: YtDlpCommandSpec | null | undefined;
let bootstrapInFlight: Promise<YtDlpCommandSpec | null> | null = null;

/**
 * Discovers or auto-bootstraps a working `yt-dlp` runner across Windows, macOS, and Linux
 * without requiring manual PATH setup.
 */
export async function getOrBootstrapYtDlpRunner(): Promise<YtDlpCommandSpec | null> {
  if (cachedYtDlpRunner !== undefined) return cachedYtDlpRunner;
  if (bootstrapInFlight) return bootstrapInFlight;

  bootstrapInFlight = (async (): Promise<YtDlpCommandSpec | null> => {
    const isWin = process.platform === 'win32';
    const exeName = isWin ? 'yt-dlp.exe' : 'yt-dlp';
    const localBinPath = path.join(localBinDir, exeName);
    const bundledBinPath = path.join(bundledBinDir, exeName);
    if (process.env.AURAMIX_STORE_MANAGED === '1') {
      cachedYtDlpRunner = fs.existsSync(bundledBinPath)
        ? { cmd: bundledBinPath, prefixArgs: [], label: 'bundled-bin:yt-dlp' }
        : null;
      return cachedYtDlpRunner;
    }

    const candidates: YtDlpCommandSpec[] = [
      { cmd: localBinPath, prefixArgs: [], label: 'user-bin:yt-dlp' },
      ...(bundledBinPath !== localBinPath
        ? [{ cmd: bundledBinPath, prefixArgs: [], label: 'bundled-bin:yt-dlp' }]
        : []),
      { cmd: 'yt-dlp', prefixArgs: [], label: 'path:yt-dlp' },
    ];

    // Scan Windows/Linux user Python Scripts directories if not on PATH
    if (isWin && process.env.APPDATA) {
      const pyRoot = path.join(process.env.APPDATA, 'Python');
      if (fs.existsSync(pyRoot)) {
        for (const sub of fs.readdirSync(pyRoot)) {
          const exe = path.join(pyRoot, sub, 'Scripts', 'yt-dlp.exe');
          if (fs.existsSync(exe)) {
            candidates.push({ cmd: exe, prefixArgs: [], label: `appdata:${sub}/yt-dlp.exe` });
          }
        }
      }
    } else {
      const homeBin = path.join(os.homedir(), '.local', 'bin', 'yt-dlp');
      if (fs.existsSync(homeBin)) {
        candidates.push({ cmd: homeBin, prefixArgs: [], label: '~/.local/bin/yt-dlp' });
      }
    }

    candidates.push(
      { cmd: 'python', prefixArgs: ['-m', 'yt_dlp'], label: 'python -m yt_dlp' },
      { cmd: 'python3', prefixArgs: ['-m', 'yt_dlp'], label: 'python3 -m yt_dlp' }
    );

    for (const c of candidates) {
      try {
        const { stdout } = await execFileAsync(c.cmd, [...c.prefixArgs, '--version'], { timeout: 6000 });
        if (stdout.trim()) {
          // Ensure apps/api/.bin/yt-dlp(.exe) also has a self-contained copy when possible
          if (c.prefixArgs.length === 0 && c.cmd !== localBinPath && fs.existsSync(c.cmd) && !fs.existsSync(localBinPath)) {
            try {
              fs.mkdirSync(localBinDir, { recursive: true });
              fs.copyFileSync(c.cmd, localBinPath);
              if (!isWin) fs.chmodSync(localBinPath, 0o755);
            } catch {
              // ignore copy error
            }
          }
          console.log(`[StreamAPI] Active yt-dlp extractor detected: ${c.label} (${stdout.trim()})`);
          cachedYtDlpRunner = c;
          return c;
        }
      } catch {
        // try next
      }
    }

    // Download official standalone yt-dlp binary from GitHub Releases into apps/api/.bin/
    try {
      fs.mkdirSync(localBinDir, { recursive: true });
      const asset = isWin
        ? 'yt-dlp.exe'
        : process.platform === 'darwin'
          ? 'yt-dlp_macos'
          : 'yt-dlp_linux';
      console.log(`[StreamAPI] Downloading standalone ${asset} from GitHub Releases into ${localBinPath}...`);
      const dlResp = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`, {
        redirect: 'follow',
      });
      if (dlResp.ok) {
        const bytes = new Uint8Array(await dlResp.arrayBuffer());
        fs.writeFileSync(localBinPath, bytes);
        if (!isWin) fs.chmodSync(localBinPath, 0o755);
        const { stdout } = await execFileAsync(localBinPath, ['--version'], { timeout: 8000 });
        if (stdout.trim()) {
          const spec: YtDlpCommandSpec = { cmd: localBinPath, prefixArgs: [], label: `downloaded:${asset}` };
          console.log(`[StreamAPI] Standalone ${asset} ready (${stdout.trim()})`);
          cachedYtDlpRunner = spec;
          return spec;
        }
      }
    } catch (dlErr) {
      console.warn('[StreamAPI] GitHub binary download fallback warning:', dlErr);
    }

    // Secondary auto-bootstrap via pip (--user)
    for (const pyCmd of ['python', 'python3']) {
      try {
        await execFileAsync(pyCmd, ['-m', 'pip', 'install', '--user', '-q', 'yt-dlp'], { timeout: 45000 });
        const { stdout } = await execFileAsync(pyCmd, ['-m', 'yt_dlp', '--version'], { timeout: 6000 });
        if (stdout.trim()) {
          const spec: YtDlpCommandSpec = { cmd: pyCmd, prefixArgs: ['-m', 'yt_dlp'], label: `${pyCmd} -m yt_dlp` };
          console.log(`[StreamAPI] Auto-installed yt-dlp via ${pyCmd}: ${stdout.trim()}`);
          cachedYtDlpRunner = spec;
          return spec;
        }
      } catch {
        // ignore
      }
    }

    cachedYtDlpRunner = null;
    return null;
  })();

  try {
    return await bootstrapInFlight;
  } finally {
    bootstrapInFlight = null;
  }
}

const streamUrlCache = new Map<string, ResolvedStreamInfo>();
const inflightResolves = new Map<string, Promise<ResolvedStreamInfo | null>>();
const prewarmedInitialChunk = new Map<string, { data: Uint8Array; mimeType: string; totalLength?: number; expiresAt: number }>();

export function invalidateCachedStreamUrl(videoId: string): void {
  streamUrlCache.delete(videoId);
  prewarmedInitialChunk.delete(videoId);
}

export function getPrewarmedChunk(videoId: string) {
  const hit = prewarmedInitialChunk.get(videoId);
  if (hit && hit.expiresAt > Date.now()) return hit;
  prewarmedInitialChunk.delete(videoId);
  return null;
}

/**
 * Ultra-fast `yt-dlp -g` URL extraction (~850ms-1.2s vs ~2.8s for --dump-single-json + probe).
 */
async function extractWithYtDlp(videoId: string): Promise<ResolvedStreamInfo | null> {
  const runner = await getOrBootstrapYtDlpRunner();
  if (!runner) return null;

  const targetUrl = `https://www.youtube.com/watch?v=${videoId}`;
  try {
    const { stdout } = await execFileAsync(
      runner.cmd,
      [
        ...runner.prefixArgs,
        '--no-playlist',
        '--no-warnings',
        '--skip-download',
        '-g',
        '-f',
        '140/bestaudio[ext=m4a][protocol^=http]/bestaudio[ext=webm][protocol^=http]/bestaudio',
        targetUrl,
      ],
      { timeout: 14000 }
    );

    const directUrl = stdout
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.startsWith('http'));

    if (!directUrl || directUrl.includes('.m3u8')) {
      return null;
    }

    const mimeType = directUrl.includes('mime=audio%2Fwebm') ? 'audio/webm' : 'audio/mp4';
    const clenMatch = directUrl.match(/[?&]clen=(\d+)/);
    const contentLength = clenMatch?.[1] ? Number.parseInt(clenMatch[1], 10) : undefined;

    // Match User-Agent to the client tag `c=` embedded inside googlevideo URL
    const cMatch = directUrl.match(/[?&]c=([A-Z0-9_]+)/i);
    const clientTag = (cMatch?.[1] || '').toUpperCase();
    let ua =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    if (clientTag.includes('IOS')) {
      ua = 'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)';
    } else if (clientTag === 'ANDROID_VR') {
      ua =
        'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip';
    } else if (clientTag.includes('ANDROID')) {
      ua = 'com.google.android.youtube/19.44.38 (Linux; U; Android 14) gzip';
    }

    return {
      url: directUrl,
      mimeType,
      contentLength,
      httpHeaders: {
        'User-Agent': ua,
        Accept: '*/*',
      },
      extractor: 'yt-dlp',
      requiresChunking: false,
      expiresAt: Date.now() + 30 * 60_000,
    };
  } catch (err) {
    console.warn(`[StreamAPI] yt-dlp -g failed for ${videoId}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

const INNERTUBE_CLIENT_UAS: Array<{
  client: 'IOS' | 'YTMUSIC' | 'TV_EMBEDDED' | 'ANDROID';
  ua: string;
}> = [
  {
    client: 'IOS',
    ua: 'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)',
  },
  {
    client: 'YTMUSIC',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  {
    client: 'ANDROID',
    ua: 'com.google.android.youtube/19.44.38 (Linux; U; Android 14) gzip',
  },
];

async function extractWithInnertubeFast(videoId: string): Promise<ResolvedStreamInfo | null> {
  try {
    const yt = await getInnertube();
    for (const { client, ua } of INNERTUBE_CLIENT_UAS) {
      try {
        const info = await Promise.race([
          yt.getBasicInfo(videoId, { client: client as never }),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('innertube-timeout')), 1500)),
        ]);
        // Strictly use itag 140 (standard 128kbps M4A AAC) in fast Innertube path so byte offsets
        // and container headers match yt-dlp 100% and never splice mismatched formats!
        const streamingFormats = [
          ...(info.streaming_data?.adaptive_formats ?? []),
          ...(info.streaming_data?.formats ?? []),
        ];
        const format = streamingFormats.find(
          (f) => f.itag === 140 && !String((f as { audio_track?: { id?: string } }).audio_track?.id || '').includes('drc')
        ) ?? streamingFormats.find((f) => f.itag === 140);
        if (!format) continue;
        const url = await format.decipher(yt.session.player);
        if (!url || !url.startsWith('http')) continue;

        const clenMatch = url.match(/[?&]clen=(\d+)/);
        const contentLength =
          format.content_length ||
          (clenMatch?.[1] ? Number.parseInt(clenMatch[1], 10) : undefined);

        // Quick 2-byte non-blocking header verification (120ms)
        const probe = await fetch(url, {
          headers: { 'User-Agent': ua, Range: 'bytes=0-1' },
          signal: AbortSignal.timeout(2500),
        });
        const ok = probe.status === 206 || probe.ok;
        await probe.body?.cancel().catch(() => {});
        if (!ok) continue;

        return {
          url,
          mimeType: (format.mime_type?.split(';')[0] || 'audio/mp4').trim(),
          contentLength,
          httpHeaders: { 'User-Agent': ua, Accept: '*/*' },
          extractor: 'youtubei.js',
          requiresChunking: true,
          expiresAt: Date.now() + 20 * 60_000,
        };
      } catch {
        // try next fast client
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Fast-first stream URL resolver:
 * 1. Returns cached URL in 0ms if warm.
 * 2. Races fast in-process `youtubei.js` (<= 1500ms, typically ~280ms!) with `yt-dlp -g`:
 *    - `youtubei.js` delivers instant <350ms first-chunk playback while `yt-dlp -g` upgrades
 *      the 30-min cache entry in the background for unrestricted full-file streaming!
 */
export async function resolveDirectAudioUrl(
  videoId: string,
  forceRefresh = false,
  requireFullYtDlp = false
): Promise<ResolvedStreamInfo | null> {
  if (!isValidYouTubeVideoId(videoId)) return null;

  if (!forceRefresh) {
    const cached = streamUrlCache.get(videoId);
    if (cached && cached.expiresAt > Date.now()) {
      if (!requireFullYtDlp || cached.extractor === 'yt-dlp') {
        return cached;
      }
    }
  } else {
    streamUrlCache.delete(videoId);
  }

  const inflightKey = `${videoId}:${requireFullYtDlp ? 'ytdlp' : 'fast'}`;
  const existingInflight = inflightResolves.get(inflightKey);
  if (existingInflight) return existingInflight;

  const promise = (async (): Promise<ResolvedStreamInfo | null> => {
    if (requireFullYtDlp) {
      const ytdlpOnly = await extractWithYtDlp(videoId);
      if (ytdlpOnly) {
        streamUrlCache.set(videoId, ytdlpOnly);
        return ytdlpOnly;
      }
      return null;
    }

    // Share the full-file lookup with downloads and prefetch while racing for playable audio.
    const ytdlpTask = resolveDirectAudioUrl(videoId, false, true);
    const fastTask = extractWithInnertubeFast(videoId).then(result => {
      if (!result) return null;
      const cached = streamUrlCache.get(videoId);
      if (cached?.extractor === 'yt-dlp' && cached.expiresAt > Date.now()) return cached;
      streamUrlCache.set(videoId, result);
      return result;
    });
    return await Promise.race([ytdlpTask, fastTask]) ?? await ytdlpTask ?? await fastTask;
  })();

  inflightResolves.set(inflightKey, promise);
  try {
    return await promise;
  } finally {
    inflightResolves.delete(inflightKey);
  }
}

// Low-concurrency background prefetcher queue (warms direct URL + initial 512KB RAM buffer)
const prefetchQueue: string[] = [];
let activePrefetchWorkers = 0;

async function runPrefetchWorker(): Promise<void> {
  while (prefetchQueue.length > 0) {
    const vid = prefetchQueue.shift();
    if (!vid) continue;
    const cachedChunk = getPrewarmedChunk(vid);
    if (cachedChunk) {
      continue;
    }
    try {
      // Always prewarm using unrestricted yt-dlp URL so the cached URL + 512KB RAM buffer share
      // the exact same container/clen and play continuously without mid-stream 403s or format splices!
      const resolved = await resolveDirectAudioUrl(vid, false, true);
      if (resolved && !getPrewarmedChunk(vid)) {
        const end = resolved.contentLength
          ? Math.min(resolved.contentLength - 1, 524287)
          : 524287;
        const resp = await fetch(resolved.url, {
          headers: {
            ...resolved.httpHeaders,
            Range: `bytes=0-${end}`,
          },
        });
        if (resp.ok || resp.status === 206) {
          const cr = resp.headers.get('content-range');
          const totalMatch = cr?.match(/\/(\d+)$/);
          const totalLength = totalMatch
            ? Number.parseInt(totalMatch[1]!, 10)
            : resolved.contentLength;
          const bytes = new Uint8Array(await resp.arrayBuffer());
          if (bytes.byteLength > 16384) {
            // Keep max 18 prewarmed 512KB chunks (~9MB RAM) in LRU order
            if (prewarmedInitialChunk.size >= 18) {
              const oldest = prewarmedInitialChunk.keys().next().value;
              if (oldest) prewarmedInitialChunk.delete(oldest);
            }
            prewarmedInitialChunk.set(vid, {
              data: bytes,
              mimeType: resolved.mimeType,
              totalLength,
              expiresAt: Date.now() + 25 * 60_000,
            });
          }
        } else {
          await resp.body?.cancel().catch(() => {});
        }
      }
    } catch {
      // background prefetch never throws
    }
  }
}

export function enqueueStreamPrefetch(videoIds: string[]): string[] {
  const accepted: string[] = [];
  for (const raw of videoIds.slice(0, 4)) {
    const clean = raw.replace(/^(ytm:|yt:|sp:)/, '').trim();
    if (!isValidYouTubeVideoId(clean)) continue;
    if (!prefetchQueue.includes(clean)) {
      prefetchQueue.push(clean);
      accepted.push(clean);
    }
  }

  while (activePrefetchWorkers < 2 && prefetchQueue.length > 0) {
    activePrefetchWorkers++;
    void runPrefetchWorker().finally(() => {
      activePrefetchWorkers--;
    });
  }

  return accepted;
}

export async function getYtDlpVersionInfo(): Promise<{ runner: string | null; version: string | null }> {
  const r = await getOrBootstrapYtDlpRunner();
  if (!r) return { runner: null, version: null };
  try {
    const { stdout } = await execFileAsync(r.cmd, [...r.prefixArgs, '--version'], { timeout: 6000 });
    return { runner: r.label, version: stdout.trim() || null };
  } catch {
    return { runner: r.label, version: null };
  }
}

/**
 * Downloads the latest standalone `yt-dlp` release binary straight into the writable user data
 * directory (`%APPDATA%/AuraMix/bin/yt-dlp.exe`) so any installed PC stays compatible with YouTube.
 */
export async function forceUpdateYtDlpBinary(): Promise<{ ok: boolean; version: string | null; message: string }> {
  if (process.env.AURAMIX_STORE_MANAGED === '1') {
    return { ok: false, version: null, message: 'Bộ giải mã được cập nhật cùng AuraMix qua Microsoft Store.' };
  }
  const isWin = process.platform === 'win32';
  const asset = isWin
    ? 'yt-dlp.exe'
    : process.platform === 'darwin'
      ? 'yt-dlp_macos'
      : 'yt-dlp_linux';
  const targetPath = path.join(localBinDir, isWin ? 'yt-dlp.exe' : 'yt-dlp');
  const tmpPath = `${targetPath}.download`;

  try {
    fs.mkdirSync(localBinDir, { recursive: true });
    const resp = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`, {
      redirect: 'follow',
    });
    if (!resp.ok) {
      return { ok: false, version: null, message: `GitHub returned HTTP ${resp.status}` };
    }
    const bytes = new Uint8Array(await resp.arrayBuffer());
    if (bytes.byteLength < 100_000) {
      return { ok: false, version: null, message: 'Downloaded binary was unexpectedly small' };
    }
    fs.writeFileSync(tmpPath, bytes);
    if (!isWin) fs.chmodSync(tmpPath, 0o755);
    fs.renameSync(tmpPath, targetPath);

    const { stdout } = await execFileAsync(targetPath, ['--version'], { timeout: 8000 });
    const ver = stdout.trim();
    cachedYtDlpRunner = { cmd: targetPath, prefixArgs: [], label: `user-bin:${asset}` };
    return { ok: true, version: ver, message: `Updated audio extractor to ${ver}` };
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    return {
      ok: false,
      version: null,
      message: err instanceof Error ? err.message : 'Extractor update failed',
    };
  }
}

/**
 * Fetches YouTube Music Automix / Up-Next related tracks for Endless Auto-Radio DJ sets.
 */
export async function getRelatedRadioTracks(
  seedVideoId: string,
  seedTitle: string,
  seedArtist: string,
  excludeStreamIds: string[] = [],
  limit = 10
): Promise<Track[]> {
  const excluded = new Set(excludeStreamIds.map((id) => id.replace(/^(ytm:|yt:|sp:)/, '')));
  const cleanVid = seedVideoId.replace(/^(ytm:|yt:|sp:)/, '').trim();
  if (cleanVid) excluded.add(cleanVid);

  const results: Track[] = [];

  if (isValidYouTubeVideoId(cleanVid)) {
    try {
      const yt = await getInnertube();
      const upNext = (await yt.music.getUpNext(cleanVid, true)) as unknown as {
        contents?: Array<Record<string, unknown>>;
      };
      const items = upNext?.contents ?? [];
      for (const item of items) {
        if (results.length >= limit) break;
        const vid = String(item.video_id ?? item.id ?? '');
        if (!isValidYouTubeVideoId(vid) || excluded.has(vid)) continue;

        const titleObj = item.title as { text?: string } | string | undefined;
        const title = typeof titleObj === 'string' ? titleObj : String(titleObj?.text ?? '');
        if (!title) continue;

        const artistsArr = (item.artists as Array<{ name?: string }> | undefined) ?? [];
        const authorObj = item.author as { name?: string } | undefined;
        const artist =
          artistsArr.map((a) => a.name).filter(Boolean).join(', ') ||
          (authorObj?.name ? authorObj.name.replace(/\s*-\s*Topic$/i, '') : 'YouTube Music');

        const durObj = item.duration as { seconds?: number; text?: string } | undefined;
        const duration = durObj?.seconds || parseDurationText(durObj?.text);
        const thumbs =
          (item.thumbnail as Array<{ url?: string }> | undefined) ??
          (item.thumbnails as Array<{ url?: string }> | undefined) ??
          [];
        const rawThumb =
          (Array.isArray(thumbs) ? thumbs[thumbs.length - 1]?.url : undefined) ||
          `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        const { bpm, camelotKey } = estimateBpmAndKey(title, artist);
        excluded.add(vid);
        results.push({
          id: `ytm:${vid}`,
          streamId: vid,
          source: 'ytm',
          title,
          artist,
          album: 'Auto-Radio Mix',
          duration,
          coverUrl: wrapCoverProxy(rawThumb, title),
          bpm,
          camelotKey,
          addedAt: new Date().toISOString(),
          externalUrl: `https://music.youtube.com/watch?v=${vid}`,
        });
      }
    } catch {
      // Fall back to search
    }
  }

  if (results.length < Math.min(5, limit)) {
    const fallbackQuery =
      seedArtist && seedArtist !== 'Unknown Artist'
        ? `${seedArtist} ${seedTitle.split(/[-(]/)[0]?.trim() || ''} mix`
        : `${seedTitle || 'Nhạc trẻ remix chill'} mix`;
    const searched = await searchYouTubeMusic(fallbackQuery.trim(), limit + 6);
    for (const tr of searched) {
      if (results.length >= limit) break;
      if (tr.streamId.startsWith('demo:')) continue;
      if (excluded.has(tr.streamId)) continue;
      excluded.add(tr.streamId);
      results.push(tr);
    }
  }

  return results;
}
