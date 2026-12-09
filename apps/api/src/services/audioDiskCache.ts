import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const AUDIO_CACHE_DIR = process.env.AURAMIX_CACHE_DIR
  ? path.resolve(process.env.AURAMIX_CACHE_DIR)
  : process.env.AURAMIX_DATA_DIR
    ? path.join(path.resolve(process.env.AURAMIX_DATA_DIR), 'audio-cache')
    : path.resolve(__dirname, '../../.cache/audio');
const MAX_CACHE_BYTES = 500 * 1024 * 1024; // 500 MB LRU cap

function ensureAudioCacheDir(): boolean {
  try {
    if (!fs.existsSync(AUDIO_CACHE_DIR)) {
      fs.mkdirSync(AUDIO_CACHE_DIR, { recursive: true });
    }
    return true;
  } catch {
    return false;
  }
}

ensureAudioCacheDir();

export interface CachedAudioFile {
  filePath: string;
  mimeType: string;
  totalBytes: number;
}

const inflightDownloads = new Map<string, Promise<CachedAudioFile | null>>();
const activeTees = new Set<string>();

function mimeFromExt(ext: string): string {
  const lower = ext.toLowerCase();
  if (lower === '.webm' || lower === '.opus') return 'audio/webm';
  if (lower === '.mp3') return 'audio/mpeg';
  if (lower === '.wav') return 'audio/wav';
  if (lower === '.ogg') return 'audio/ogg';
  return 'audio/mp4';
}

function extFromMime(mimeType: string): string {
  if (mimeType.includes('webm') || mimeType.includes('opus')) return 'webm';
  if (mimeType.includes('mpeg') || mimeType.includes('mp3')) return 'mp3';
  if (mimeType.includes('wav')) return 'wav';
  return 'm4a';
}

export function findCachedAudioFile(videoId: string): CachedAudioFile | null {
  if (!fs.existsSync(AUDIO_CACHE_DIR)) return null;
  const prefix = `${videoId}.`;
  for (const entry of fs.readdirSync(AUDIO_CACHE_DIR)) {
    if (
      entry.startsWith(prefix) &&
      !entry.endsWith('.part') &&
      !entry.endsWith('.tee') &&
      !entry.endsWith('.ytdl')
    ) {
      const fullPath = path.join(AUDIO_CACHE_DIR, entry);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > 8192) {
          return {
            filePath: fullPath,
            mimeType: mimeFromExt(path.extname(entry)),
            totalBytes: stat.size,
          };
        }
      } catch {
        // ignore race
      }
    }
  }
  return null;
}

export function enforceAudioCacheLruLimit(): void {
  try {
    if (!fs.existsSync(AUDIO_CACHE_DIR)) return;
    const files = fs
      .readdirSync(AUDIO_CACHE_DIR)
      .filter((f) => !f.endsWith('.part') && !f.endsWith('.tee'))
      .map((name) => {
        const fullPath = path.join(AUDIO_CACHE_DIR, name);
        const stat = fs.statSync(fullPath);
        return { fullPath, size: stat.size, mtimeMs: stat.mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    let runningBytes = 0;
    for (const f of files) {
      runningBytes += f.size;
      if (runningBytes > MAX_CACHE_BYTES) {
        try {
          fs.unlinkSync(f.fullPath);
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

export function getAudioCacheStats(): { files: number; bytes: number } {
  try {
    if (!fs.existsSync(AUDIO_CACHE_DIR)) return { files: 0, bytes: 0 };
    let files = 0;
    let bytes = 0;
    for (const name of fs.readdirSync(AUDIO_CACHE_DIR)) {
      if (name.endsWith('.part') || name.endsWith('.tee')) continue;
      try {
        const st = fs.statSync(path.join(AUDIO_CACHE_DIR, name));
        if (st.isFile()) {
          files++;
          bytes += st.size;
        }
      } catch {
        // ignore
      }
    }
    return { files, bytes };
  } catch {
    return { files: 0, bytes: 0 };
  }
}

export function clearAudioDiskCache(): { deletedFiles: number; freedBytes: number } {
  let deletedFiles = 0;
  let freedBytes = 0;
  try {
    if (!fs.existsSync(AUDIO_CACHE_DIR)) return { deletedFiles: 0, freedBytes: 0 };
    for (const name of fs.readdirSync(AUDIO_CACHE_DIR)) {
      if (name.endsWith('.tee') || name.endsWith('.part')) continue;
      const full = path.join(AUDIO_CACHE_DIR, name);
      try {
        const st = fs.statSync(full);
        fs.unlinkSync(full);
        deletedFiles++;
        freedBytes += st.size;
      } catch {
        // file may be open
      }
    }
  } catch {
    // ignore
  }
  return { deletedFiles, freedBytes };
}

/**
 * Tees a full byte=0..end upstream Web ReadableStream straight to the browser with ZERO buffering
 * delay while writing a complete copy to `apps/api/.cache/audio/<videoId>.<ext>` in the background!
 */
export function teeStreamToDiskCache(
  upstreamBody: ReadableStream<Uint8Array>,
  videoId: string,
  mimeType: string,
  expectedTotalBytes: number | undefined
): ReadableStream<Uint8Array> {
  if (
    activeTees.has(videoId) ||
    inflightDownloads.has(videoId) ||
    findCachedAudioFile(videoId) ||
    !ensureAudioCacheDir()
  ) {
    return upstreamBody;
  }

  const safeId = videoId.replace(/[^a-zA-Z0-9_-]/g, '_');
  activeTees.add(videoId);
  const ext = extFromMime(mimeType);
  const nonce = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const tmpPath = path.join(AUDIO_CACHE_DIR, `${safeId}.${nonce}.${ext}.tee`);
  const finalPath = path.join(AUDIO_CACHE_DIR, `${ videoId === safeId ? videoId : safeId }.${ext}`);

  let fileStream: fs.WriteStream | null = null;
  let written = 0;
  let aborted = false;

  const cleanupTmp = () => {
    activeTees.delete(videoId);
    if (fileStream) {
      try {
        fileStream.destroy();
      } catch {
        // ignore
      }
      fileStream = null;
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
  };

  try {
    ensureAudioCacheDir();
    fileStream = fs.createWriteStream(tmpPath);
    fileStream.on('error', () => {
      aborted = true;
      cleanupTmp();
    });
  } catch {
    activeTees.delete(videoId);
    return upstreamBody;
  }

  const reader = upstreamBody.getReader();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          activeTees.delete(videoId);
          if (!fileStream || aborted || fileStream.destroyed) {
            cleanupTmp();
            return;
          }
          const ws = fileStream;
          fileStream = null;
          ws.end(() => {
            const completeEnough =
              !aborted &&
              written > 32768 &&
              (!expectedTotalBytes || written === expectedTotalBytes);
            if (completeEnough) {
              try {
                ensureAudioCacheDir();
                if (fs.existsSync(tmpPath)) {
                  fs.renameSync(tmpPath, finalPath);
                  enforceAudioCacheLruLimit();
                }
              } catch {
                try {
                  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
                } catch {
                  // ignore
                }
              }
            } else {
              try {
                if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
              } catch {
                // ignore
              }
            }
          });
          return;
        }
        if (value) {
          written += value.byteLength;
          if (fileStream && !aborted && !fileStream.destroyed) {
            try {
              fileStream.write(value);
            } catch {
              aborted = true;
              cleanupTmp();
            }
          }
          controller.enqueue(value);
        }
      } catch (err) {
        aborted = true;
        cleanupTmp();
        controller.error(err);
      }
    },
    cancel() {
      aborted = true;
      cleanupTmp();
      void reader.cancel().catch(() => {});
    },
  });
}

export async function downloadAudioToDiskCache(
  videoId: string,
  runner: { cmd: string; prefixArgs: string[] }
): Promise<CachedAudioFile | null> {
  const existing = findCachedAudioFile(videoId);
  if (existing) return existing;

  const inflight = inflightDownloads.get(videoId);
  if (inflight) return inflight;

  const task = (async (): Promise<CachedAudioFile | null> => {
    try {
      fs.mkdirSync(AUDIO_CACHE_DIR, { recursive: true });
      const outTemplate = path.join(AUDIO_CACHE_DIR, `${videoId}.%(ext)s`);
      const targetUrl = `https://www.youtube.com/watch?v=${videoId}`;

      await execFileAsync(
        runner.cmd,
        [
          ...runner.prefixArgs,
          '--no-playlist',
          '--no-warnings',
          '--http-chunk-size',
          '10M',
          '-f',
          '140/bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio',
          '-o',
          outTemplate,
          targetUrl,
        ],
        { timeout: 60000, maxBuffer: 8 * 1024 * 1024 }
      );

      enforceAudioCacheLruLimit();
      return findCachedAudioFile(videoId);
    } catch (err) {
      console.error(
        `[StreamAPI] yt-dlp disk cache download failed for ${videoId}:`,
        err instanceof Error ? err.message : err
      );
      return null;
    }
  })();

  inflightDownloads.set(videoId, task);
  try {
    return await task;
  } finally {
    inflightDownloads.delete(videoId);
  }
}

export function streamCachedFileResponse(
  cached: CachedAudioFile,
  rangeHeader: string | undefined,
  videoId: string,
  extractorLabel = 'disk-cache'
): Response {
  const total = cached.totalBytes;

  if (rangeHeader && rangeHeader.startsWith('bytes=')) {
    const spec = rangeHeader.replace('bytes=', '').split(',')[0]?.trim() || '0-';
    const [sStr, eStr] = spec.split('-');
    let start = sStr ? Number.parseInt(sStr, 10) : 0;
    let end = eStr ? Number.parseInt(eStr, 10) : total - 1;
    if (!sStr && eStr) {
      start = Math.max(0, total - Number.parseInt(eStr, 10));
      end = total - 1;
    }
    start = Math.max(0, Math.min(total - 1, Number.isNaN(start) ? 0 : start));
    end = Math.max(start, Math.min(total - 1, Number.isNaN(end) ? total - 1 : end));

    const chunkLen = end - start + 1;
    const nodeStream = fs.createReadStream(cached.filePath, { start, end });
    nodeStream.on('error', () => {});
    const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;

    return new Response(webStream, {
      status: 206,
      headers: {
        'Content-Type': cached.mimeType,
        'Content-Length': String(chunkLen),
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Range, Content-Type, Accept',
        'Access-Control-Expose-Headers':
          'Content-Range, Accept-Ranges, Content-Length, X-Resolved-Video-Id, X-Audio-Extractor',
        'X-Resolved-Video-Id': videoId,
        'X-Audio-Extractor': extractorLabel,
      },
    });
  }

  const nodeStream = fs.createReadStream(cached.filePath);
  nodeStream.on('error', () => {});
  const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
  return new Response(webStream, {
    status: 200,
    headers: {
      'Content-Type': cached.mimeType,
      'Content-Length': String(total),
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Range, Content-Type, Accept',
      'Access-Control-Expose-Headers':
        'Content-Range, Accept-Ranges, Content-Length, X-Resolved-Video-Id, X-Audio-Extractor',
      'X-Resolved-Video-Id': videoId,
      'X-Audio-Extractor': extractorLabel,
    },
  });
}
