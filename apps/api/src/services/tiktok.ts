import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { ResolvedResource, Track } from '@auramix/shared';
import { getTikTokSource, saveTikTokSource } from '../db/sqlite.js';
import {
  AUDIO_CACHE_DIR,
  enforceAudioCacheLruLimit,
  findCachedAudioFile,
  type CachedAudioFile,
} from './audioDiskCache.js';
import {
  estimateBpmAndKey,
  getOrBootstrapYtDlpRunner,
  searchStandardYouTube,
  searchYouTubeMusic,
  wrapCoverProxy,
} from './youtube.js';

const execFileAsync = promisify(execFile);
const inflightTikTokAudio = new Map<string, Promise<CachedAudioFile | null>>();
const inflightTikTokVideo = new Map<string, Promise<string | null>>();

export function isTikTokUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    const h = u.hostname.toLowerCase();
    return (
      h === 'tiktok.com' ||
      h.endsWith('.tiktok.com') ||
      h === 'tikwm.com'
    );
  } catch {
    return false;
  }
}

export function isTikTokStreamId(rawId: string | undefined | null): boolean {
  if (!rawId) return false;
  return /^(tt:|tiktok:|tt_)\d{8,26}$/i.test(rawId.trim());
}

export function extractTikTokIdFromStreamId(rawId: string): string {
  return rawId.trim().replace(/^(tiktok:|tt:|tt_)/i, '');
}

function cleanTikTokTitle(entry: Record<string, unknown>): string {
  const trackName = typeof entry.track === 'string' ? entry.track.trim() : '';
  const rawTitle = typeof entry.title === 'string' ? entry.title.trim() : '';
  const strippedCaption = rawTitle
    .replace(/#[\p{L}\p{N}_]+/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (trackName && !/^original sound|^âm thanh gốc|^nhạc nền/i.test(trackName)) {
    if (strippedCaption && !strippedCaption.toLowerCase().includes(trackName.toLowerCase())) {
      return `${trackName} — ${strippedCaption.slice(0, 48)}`;
    }
    return trackName;
  }

  if (strippedCaption) {
    return strippedCaption.slice(0, 90);
  }
  if (trackName) {
    return trackName;
  }
  return `TikTok Sound #${String(entry.id ?? '').slice(-6)}`;
}

function cleanTikTokArtist(entry: Record<string, unknown>): string {
  const artist = typeof entry.artist === 'string' ? entry.artist.trim() : '';
  const creator = typeof entry.creator === 'string' ? entry.creator.trim() : '';
  const uploader = typeof entry.uploader === 'string' ? entry.uploader.trim() : '';
  if (artist && !/^tiktok$/i.test(artist)) return artist;
  if (creator) return creator;
  if (uploader) return `@${uploader.replace(/^@/, '')}`;
  return 'TikTok Creator';
}

function pickBestThumbnail(entry: Record<string, unknown>): string | null {
  if (typeof entry.thumbnail === 'string' && entry.thumbnail.startsWith('http')) {
    return entry.thumbnail;
  }
  const thumbs = entry.thumbnails as Array<{ url?: string }> | undefined;
  if (Array.isArray(thumbs) && thumbs.length > 0) {
    for (let i = thumbs.length - 1; i >= 0; i--) {
      const u = thumbs[i]?.url;
      if (u && u.startsWith('http')) return u;
    }
  }
  return null;
}

function entryToTikTokTrack(entry: Record<string, unknown>, fallbackUrl: string): Track | null {
  const ttId = String(entry.id ?? '').trim();
  if (!/^\d{8,26}$/.test(ttId)) return null;

  const title = cleanTikTokTitle(entry);
  const artist = cleanTikTokArtist(entry);
  const duration = Math.max(8, Math.round(Number(entry.duration) || 32));
  const rawThumb = pickBestThumbnail(entry);
  const coverUrl = wrapCoverProxy(rawThumb, title);
  const webpageUrl =
    (typeof entry.webpage_url === 'string' && entry.webpage_url.startsWith('http')
      ? entry.webpage_url
      : null) || fallbackUrl;

  saveTikTokSource({
    ttId,
    sourceUrl: webpageUrl,
    title,
    artist,
    coverUrl,
    duration,
  });

  const { bpm, camelotKey } = estimateBpmAndKey(title, artist);
  return {
    id: `tiktok:${ttId}`,
    streamId: `tt:${ttId}`,
    source: 'tiktok',
    title,
    artist,
    album: 'TikTok Sound',
    duration,
    coverUrl,
    bpm,
    camelotKey,
    addedAt: new Date().toISOString(),
    externalUrl: webpageUrl,
  };
}

/**
 * Resolves ANY TikTok URL (video, photo-mode music, vt.tiktok.com / vm.tiktok.com shortlink,
 * or @creator profile collection) into playable AuraMix Track(s) and warms the first track's audio!
 */
export async function resolveTikTokResource(rawUrl: string): Promise<ResolvedResource | null> {
  const runner = await getOrBootstrapYtDlpRunner();
  if (!runner) {
    throw new Error('Audio extractor (yt-dlp) is not ready yet');
  }

  const { stdout } = await execFileAsync(
    runner.cmd,
    [
      ...runner.prefixArgs,
      '--no-warnings',
      '--playlist-end',
      '12',
      '--dump-single-json',
      rawUrl.trim(),
    ],
    { timeout: 35000, maxBuffer: 16 * 1024 * 1024 }
  );

  const json = JSON.parse(stdout) as Record<string, unknown>;
  const entries = Array.isArray(json.entries)
    ? (json.entries as Array<Record<string, unknown>>)
    : null;

  if (entries && entries.length > 0) {
    const tracks = entries
      .map((e) => entryToTikTokTrack(e, rawUrl))
      .filter((t): t is Track => Boolean(t));
    if (tracks.length === 0) return null;

    // Pre-warm first TikTok track audio immediately in background
    const firstId = extractTikTokIdFromStreamId(tracks[0]!.streamId);
    void ensureTikTokAudioCached(firstId, tracks[0]!.externalUrl);

    const uploader = String(json.uploader || json.title || 'TikTok Collection');
    return {
      kind: tracks.length > 1 ? 'playlist' : 'track',
      platform: 'tiktok',
      title: `TikTok • ${uploader}`,
      subtitle: `${tracks.length} viral TikTok sounds`,
      coverUrl: tracks[0]!.coverUrl,
      sourceUrl: rawUrl,
      tracks,
    };
  }

  const single = entryToTikTokTrack(json, rawUrl);
  if (!single) return null;

  const ttId = extractTikTokIdFromStreamId(single.streamId);
  void ensureTikTokAudioCached(ttId, single.externalUrl);

  return {
    kind: 'track',
    platform: 'tiktok',
    title: single.title,
    subtitle: single.artist,
    coverUrl: single.coverUrl,
    sourceUrl: rawUrl,
    tracks: [single],
  };
}

/**
 * Downloads pure TikTok audio (`audio/bestaudio/best`) via yt-dlp (automatically handling TikTok's
 * challenge cookie & Referer headers) into `AUDIO_CACHE_DIR/tt_<ttId>.<ext>` for <2ms HTTP 206 streaming!
 */
export async function ensureTikTokAudioCached(
  rawTtId: string,
  fallbackUrl?: string
): Promise<CachedAudioFile | null> {
  const ttId = extractTikTokIdFromStreamId(rawTtId);
  const cacheKey = `tt_${ttId}`;

  const existing = findCachedAudioFile(cacheKey);
  if (existing) return existing;

  const inflight = inflightTikTokAudio.get(ttId);
  if (inflight) return inflight;

  const task = (async (): Promise<CachedAudioFile | null> => {
    const saved = getTikTokSource(ttId);
    const targetUrl =
      saved?.sourceUrl ||
      (fallbackUrl && isTikTokUrl(fallbackUrl) ? fallbackUrl : null) ||
      `https://www.tiktok.com/@tiktok/video/${ttId}`;

    const runner = await getOrBootstrapYtDlpRunner();
    if (!runner) return null;

    try {
      fs.mkdirSync(AUDIO_CACHE_DIR, { recursive: true });
      const outTemplate = path.join(AUDIO_CACHE_DIR, `${cacheKey}.%(ext)s`);

      await execFileAsync(
        runner.cmd,
        [
          ...runner.prefixArgs,
          '--no-playlist',
          '--no-warnings',
          '-f',
          'audio/bestaudio/best',
          '-o',
          outTemplate,
          targetUrl,
        ],
        { timeout: 45000, maxBuffer: 8 * 1024 * 1024 }
      );

      enforceAudioCacheLruLimit();
      return findCachedAudioFile(cacheKey);
    } catch (err) {
      console.error(
        `[TikTokService] Failed to cache audio for tt:${ttId}:`,
        err instanceof Error ? err.message : err
      );
      return null;
    }
  })();

  inflightTikTokAudio.set(ttId, task);
  try {
    return await task;
  } finally {
    inflightTikTokAudio.delete(ttId);
  }
}

/**
 * Downloads clean HD MP4 TikTok video (`download/best[ext=mp4]/best`) for 1-click Video saving!
 */
export async function downloadTikTokVideoFile(
  rawTtId: string,
  fallbackUrl?: string
): Promise<string | null> {
  const ttId = extractTikTokIdFromStreamId(rawTtId);
  const videoDir = path.join(AUDIO_CACHE_DIR, '..', 'tiktok-video');
  fs.mkdirSync(videoDir, { recursive: true });
  const finalMp4 = path.join(videoDir, `tt_video_${ttId}.mp4`);

  if (fs.existsSync(finalMp4) && fs.statSync(finalMp4).size > 32768) {
    return finalMp4;
  }

  const inflight = inflightTikTokVideo.get(ttId);
  if (inflight) return inflight;

  const task = (async (): Promise<string | null> => {
    const saved = getTikTokSource(ttId);
    const targetUrl =
      saved?.sourceUrl ||
      (fallbackUrl && isTikTokUrl(fallbackUrl) ? fallbackUrl : null) ||
      `https://www.tiktok.com/@tiktok/video/${ttId}`;

    const runner = await getOrBootstrapYtDlpRunner();
    if (!runner) return null;

    try {
      await execFileAsync(
        runner.cmd,
        [
          ...runner.prefixArgs,
          '--no-playlist',
          '--no-warnings',
          '-f',
          'download/h264_540p_1071120-0/best[ext=mp4]/best',
          '-o',
          finalMp4,
          targetUrl,
        ],
        { timeout: 60000, maxBuffer: 8 * 1024 * 1024 }
      );
      if (fs.existsSync(finalMp4) && fs.statSync(finalMp4).size > 32768) {
        return finalMp4;
      }
      return null;
    } catch {
      return null;
    }
  })();

  inflightTikTokVideo.set(ttId, task);
  try {
    return await task;
  } finally {
    inflightTikTokVideo.delete(ttId);
  }
}

function searchWords(text: string): string[] {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd').match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Resolve a TikTok link directly, or find TikTok-related music on YouTube by keyword. */
export async function searchTikTokMusic(query: string, limit = 18): Promise<Track[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  if (isTikTokUrl(trimmed)) {
    const resolved = await resolveTikTokResource(trimmed);
    return resolved?.tracks ?? [];
  }

  const tiktokQuery = /tiktok|douyin/i.test(trimmed)
    ? trimmed
    : `${trimmed} tiktok`;

  const [ytmHits, ytHits] = await Promise.all([
    searchYouTubeMusic(tiktokQuery, Math.ceil(limit * 0.7)),
    searchStandardYouTube(`${tiktokQuery} remix`, Math.ceil(limit * 0.5)),
  ]);

  const keywords = [...new Set(searchWords(trimmed))].filter((word) => word !== 'tiktok' && word !== 'douyin');
  const candidates = new Map<string, { track: Track; score: number }>();
  for (const t of [...ytmHits, ...ytHits]) {
    if (t.streamId.startsWith('demo:') || candidates.has(t.streamId)) continue;
    const words = new Set(searchWords(`${t.title} ${t.artist}`));
    const score = keywords.filter((word) => words.has(word)).length;
    candidates.set(t.streamId, { track: t, score });
  }
  return [...candidates.values()].sort((a, b) => b.score - a.score).slice(0, limit).map(({ track }) => track);
}
