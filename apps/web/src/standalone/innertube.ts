/* eslint-disable @typescript-eslint/no-explicit-any */
import { ALL_CAMELOT_KEYS, type CamelotKey, type Track } from '@auramix/shared';
import { nativeFetch } from './bridge';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const YTM_CLIENT = {
  clientName: 'WEB_REMIX',
  clientVersion: '1.20250101.01.00',
  hl: 'vi',
  gl: 'VN',
};

const YT_CLIENT = {
  clientName: 'WEB',
  clientVersion: '2.20250101.00.00',
  hl: 'vi',
  gl: 'VN',
};

const IOS_CLIENT = {
  clientName: 'IOS',
  clientVersion: '20.10.4',
  deviceMake: 'Apple',
  deviceModel: 'iPhone16,2',
  osName: 'iPhone',
  osVersion: '18.3.2.0',
  hl: 'vi',
  gl: 'VN',
};

const ANDROID_VR_CLIENT = {
  clientName: 'ANDROID_VR',
  clientVersion: '1.62.27',
  deviceMake: 'Oculus',
  deviceModel: 'Quest 3',
  androidSdkVersion: 32,
  osName: 'Android',
  osVersion: '12',
  hl: 'vi',
  gl: 'VN',
};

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
  if (parts.length === 3) return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
  if (parts.length === 2) return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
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

// ---------- Raw InnerTube helpers ----------

async function innertubePost(host: 'www.youtube.com' | 'music.youtube.com', endpoint: string, body: Record<string, unknown>): Promise<any> {
  const response = await nativeFetch(`https://${host}/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'vi-VN,vi;q=0.9',
      'X-Goog-Api-Format-Version': '2',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`InnerTube ${endpoint} HTTP ${response.status}`);
  }
  return response.json();
}

async function ytmPost(endpoint: string, body: Record<string, unknown> = {}): Promise<any> {
  return innertubePost('music.youtube.com', endpoint, { context: { client: YTM_CLIENT }, ...body });
}

async function webPost(endpoint: string, body: Record<string, unknown> = {}): Promise<any> {
  return innertubePost('www.youtube.com', endpoint, { context: { client: YT_CLIENT }, ...body });
}

function findAll(node: any, key: string, out: any[] = [], depth = 0): any[] {
  if (!node || typeof node !== 'object' || depth > 40) return out;
  if (Array.isArray(node)) {
    for (const item of node) findAll(item, key, out, depth + 1);
    return out;
  }
  if (Object.prototype.hasOwnProperty.call(node, key)) {
    const value = node[key];
    if (Array.isArray(value)) out.push(...value);
    else if (value !== undefined && value !== null) out.push(value);
  }
  for (const value of Object.values(node)) {
    if (value && typeof value === 'object') findAll(value, key, out, depth + 1);
  }
  return out;
}

function findFirst(node: any, key: string): any {
  return findAll(node, key)[0] ?? null;
}

function runsText(runs: any): string {
  if (!Array.isArray(runs)) return typeof runs === 'string' ? runs : '';
  return runs
    .map((r) => (typeof r?.text === 'string' ? r.text : ''))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function flexColumnRuns(renderer: any, columnIndex: number): any[] {
  const col = renderer?.flexColumns?.[columnIndex];
  const runs = col?.musicResponsiveListItemFlexColumnRenderer?.text?.runs;
  return Array.isArray(runs) ? runs : [];
}

function flexColumnText(renderer: any, columnIndex: number): string {
  const col = renderer?.flexColumns?.[columnIndex];
  const text = col?.musicResponsiveListItemFlexColumnRenderer?.text;
  if (!text) return '';
  if (typeof text.simpleText === 'string') return text.simpleText.trim();
  return runsText(text.runs);
}

function videoIdFromResponsiveItem(renderer: any): string {
  const candidates = [
    renderer?.playlistItemData?.videoId,
    renderer?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId,
    renderer?.navigationEndpoint?.watchEndpoint?.videoId,
    renderer?.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId,
    renderer?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.navigationEndpoint?.watchEndpoint?.videoId,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && isValidYouTubeVideoId(c)) return c.trim();
  }
  return '';
}

function thumbFromResponsiveItem(renderer: any): string {
  const thumbs =
    renderer?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ??
    renderer?.thumbnail?.thumbnails ??
    [];
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  return String(thumbs[thumbs.length - 1]?.url ?? '');
}

function pageTypeOfRun(run: any): string {
  return String(run?.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType ?? '');
}

function parseResponsiveMusicItem(renderer: any): {
  videoId: string;
  title: string;
  artists: string[];
  album: string;
  duration: number;
  rawThumb: string;
} | null {
  const videoId = videoIdFromResponsiveItem(renderer);
  const title = flexColumnText(renderer, 0);
  if (!videoId || !title) return null;

  const artists: string[] = [];
  let album = '';
  let duration = 0;
  const columns = Array.isArray(renderer?.flexColumns) ? renderer.flexColumns.length : 0;
  for (let i = 1; i < columns; i++) {
    for (const run of flexColumnRuns(renderer, i)) {
      const text = typeof run?.text === 'string' ? run.text.trim() : '';
      if (!text) continue;
      const pageType = pageTypeOfRun(run);
      if (pageType === 'MUSIC_PAGE_TYPE_ARTIST') {
        if (!artists.includes(text)) artists.push(text);
      } else if (pageType === 'MUSIC_PAGE_TYPE_ALBUM') {
        if (!album) album = text;
      }
    }
  }
  const firstColRuns = flexColumnRuns(renderer, 0);
  for (const run of firstColRuns) {
    if (pageTypeOfRun(run) === 'MUSIC_PAGE_TYPE_ARTIST') {
      const text = typeof run?.text === 'string' ? run.text.trim() : '';
      if (text && !artists.includes(text)) artists.push(text);
    }
  }

  const durationCandidates: string[] = [];
  for (let i = 0; i < columns; i++) {
    for (const run of flexColumnRuns(renderer, i)) {
      if (typeof run?.text === 'string') durationCandidates.push(run.text.trim());
    }
  }
  const fixed = renderer?.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text;
  if (typeof fixed?.simpleText === 'string') durationCandidates.unshift(fixed.simpleText.trim());
  else if (Array.isArray(fixed?.runs)) durationCandidates.unshift(runsText(fixed.runs));
  for (const text of durationCandidates) {
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(text)) {
      duration = parseDurationText(text);
      break;
    }
  }

  return { videoId, title, artists, album, duration: duration || 210, rawThumb: thumbFromResponsiveItem(renderer) };
}

// ---------- View counts / publish dates (Vietnamese + English) ----------

const UNIT_MS: Record<string, number> = {
  second: 1000,
  giây: 1000,
  minute: 60_000,
  phút: 60_000,
  hour: 3600_000,
  giờ: 3600_000,
  day: 86_400_000,
  ngày: 86_400_000,
  week: 604_800_000,
  tuần: 604_800_000,
  month: 2_592_000_000,
  tháng: 2_592_000_000,
  year: 31_536_000_000,
  năm: 31_536_000_000,
};

export function parsePublishedAt(value: string | undefined, now: number = Date.now()): string | undefined {
  if (!value) return undefined;
  const label = value.trim().replace(/^(?:premiered|streamed live on|đã công chiếu|đã phát trực tiếp)\s+/i, '');
  const relative = /^(\d+)\s+(giây|phút|giờ|ngày|tuần|tháng|năm|seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s+(?:ago|trước)$/i.exec(label);
  let time = NaN;
  if (relative) {
    const unit = UNIT_MS[(relative[2] ?? '').toLowerCase()];
    if (unit !== undefined) time = now - Number(relative[1]) * unit;
  } else {
    const viDate = /^(\d{1,2})\s+thg\s+(\d{1,2}),?\s+(\d{4})$/i.exec(label);
    if (viDate) {
      time = new Date(Number(viDate[3]), Number(viDate[2]) - 1, Number(viDate[1])).getTime();
    } else if (/^(?:[A-Za-z]{3,9} \d{1,2}, \d{4}|\d{4}-\d{2}-\d{2})$/i.test(label)) {
      time = Date.parse(label);
    }
  }
  if (Number.isFinite(time) && time <= now + 86_400_000) return new Date(time).toISOString();
  return undefined;
}

export function parseYouTubeViews(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const cleaned = value
    .trim()
    .replace(/\s*(?:lượt xem|người xem|views?|watching)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  const match = /^([\d.,]+)\s*(nt|tr|nghìn|n|k|m|b|triệu)?$/i.exec(cleaned);
  if (!match) return undefined;
  const raw = match[1] ?? '';
  const suffix = (match[2] ?? '').toLowerCase();
  let multiplier = 1;
  if (suffix === 'n' || suffix === 'k' || suffix === 'nghìn') multiplier = 1_000;
  else if (suffix === 'tr' || suffix === 'm' || suffix === 'triệu') multiplier = 1_000_000;
  else if (suffix === 'nt' || suffix === 'b') multiplier = 1_000_000_000;

  let numeric: number;
  if (multiplier === 1) {
    numeric = Number(raw.replace(/[.,]/g, ''));
  } else {
    numeric = Number(raw.replace(/\./g, '').replace(',', '.'));
  }
  if (!Number.isFinite(numeric)) return undefined;
  const count = Math.round(numeric * multiplier);
  return Number.isSafeInteger(count) ? count : undefined;
}

// ---------- Search ----------

export async function searchYouTubeMusic(query: string, limit = 15): Promise<Track[]> {
  const results: Track[] = [];
  try {
    const data = await ytmPost('search', { query });
    const items = findAll(data, 'musicResponsiveListItemRenderer');
    const seen = new Set<string>();
    for (const renderer of items) {
      if (results.length >= limit) break;
      const parsed = parseResponsiveMusicItem(renderer);
      if (!parsed || seen.has(parsed.videoId)) continue;
      seen.add(parsed.videoId);

      const artist = parsed.artists.join(', ') || 'Unknown Artist';
      const rawThumb = parsed.rawThumb || `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg`;
      const { bpm, camelotKey } = estimateBpmAndKey(parsed.title, artist);
      results.push({
        id: `ytm:${parsed.videoId}`,
        streamId: parsed.videoId,
        source: 'ytm',
        title: parsed.title,
        artist,
        album: parsed.album || 'Single',
        duration: parsed.duration,
        coverUrl: wrapCoverProxy(rawThumb, parsed.title),
        bpm,
        camelotKey,
        addedAt: new Date().toISOString(),
        externalUrl: `https://music.youtube.com/watch?v=${parsed.videoId}`,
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

export interface YouTubePlaylistHit {
  playlistId: string;
  title: string;
  author: string;
  count: string;
  coverUrl: string;
}

export async function searchYouTubeMusicPlaylists(query: string, limit = 9): Promise<YouTubePlaylistHit[]> {
  const hits: YouTubePlaylistHit[] = [];
  try {
    // params "EgIQAw%3D%3D" restricts YouTube Music search to playlists
    const data = await ytmPost('search', { query, params: 'EgIQAw%3D%3D' });
    const items = findAll(data, 'musicResponsiveListItemRenderer');
    const seen = new Set<string>();
    for (const renderer of items) {
      if (hits.length >= limit) break;
      const title = flexColumnText(renderer, 0);
      const candidateIds = [
        renderer?.navigationEndpoint?.browseEndpoint?.browseId,
        ...flexColumnRuns(renderer, 0).map((r: any) => r?.navigationEndpoint?.browseEndpoint?.browseId),
        ...flexColumnRuns(renderer, 1).map((r: any) => r?.navigationEndpoint?.browseEndpoint?.browseId),
      ];
      const browseId = candidateIds.find((id: unknown) => typeof id === 'string' && /^VL[\w-]{10,80}$/.test(id));
      const playlistId = typeof browseId === 'string' ? browseId.replace(/^VL/, '') : '';
      if (!title || !playlistId || seen.has(playlistId)) continue;
      seen.add(playlistId);

      let author = '';
      let count = '';
      for (const run of flexColumnRuns(renderer, 1)) {
        const text = typeof run?.text === 'string' ? run.text.trim() : '';
        if (!text) continue;
        const pageType = pageTypeOfRun(run);
        if (!author && (pageType === 'MUSIC_PAGE_TYPE_USER_CHANNEL' || pageType === 'MUSIC_PAGE_TYPE_ARTIST')) author = text;
        if (/^\d[\d.,]*\s*(songs?|bài hát|video|tracks?)$/i.test(text) || /playlist/i.test(text)) count = text;
      }
      if (!author) {
        const firstRun = flexColumnRuns(renderer, 1)[0];
        const text = typeof firstRun?.text === 'string' ? firstRun.text.trim() : '';
        if (text && text !== count) author = text;
      }
      hits.push({
        playlistId,
        title,
        author: author || 'YouTube',
        count,
        coverUrl: wrapCoverProxy(thumbFromResponsiveItem(renderer), title),
      });
    }
  } catch {
    // playlist search is optional
  }
  return hits;
}

export async function searchStandardYouTube(
  query: string,
  limit = 12,
  uploadDate?: 'week' | 'month',
  prioritize?: 'popularity'
): Promise<Track[]> {
  try {
    const data = await webPost('search', { query });
    const videos = findAll(data, 'videoRenderer');
    const tracks: Track[] = [];
    const now = Date.now();
    const seen = new Set<string>();

    for (const v of videos) {
      if (tracks.length >= limit) break;
      if (v?.navigationEndpoint?.reelWatchEndpoint) continue;
      const videoId = String(v?.videoId ?? '');
      if (!isValidYouTubeVideoId(videoId) || seen.has(videoId)) continue;
      seen.add(videoId);

      const title = runsText(v?.title?.runs) || String(v?.title?.simpleText ?? 'YouTube Audio');
      const byline = runsText(v?.longBylineText?.runs) || runsText(v?.ownerText?.runs) || String(v?.longBylineText?.simpleText ?? '');
      const artist = (byline || 'YouTube Creator').replace(/\s*-\s*Topic$/i, '');
      const lengthText = String(v?.lengthText?.simpleText ?? '');
      if (uploadDate && !lengthText) continue;
      const duration = parseDurationText(lengthText);
      const publishedText = String(v?.publishedTimeText?.simpleText ?? '');
      const viewText = String(v?.viewCountText?.simpleText ?? v?.shortViewCountText?.simpleText ?? '');
      const thumbs: Array<{ url?: string }> = Array.isArray(v?.thumbnail?.thumbnails) ? v.thumbnail.thumbnails : [];
      const rawThumb = String(thumbs[thumbs.length - 1]?.url ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`);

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
        publishedAt: parsePublishedAt(publishedText, now),
        viewCount: parseYouTubeViews(viewText),
        externalUrl: `https://www.youtube.com/watch?v=${videoId}`,
      });
    }
    void prioritize;
    return tracks;
  } catch {
    return [];
  }
}

export async function searchTikTokMusic(query: string, limit = 12): Promise<Track[]> {
  return searchYouTubeMusic(query, limit);
}

// ---------- Single video / playlist / lyrics ----------

export async function getYouTubeVideoTrack(videoId: string, platform: 'ytm' | 'youtube' = 'ytm'): Promise<Track | null> {
  if (!isValidYouTubeVideoId(videoId)) return null;
  let title = '';
  let artist = '';
  let duration = 0;
  let rawThumb = '';

  for (const client of [IOS_CLIENT, ANDROID_VR_CLIENT]) {
    try {
      const data = await innertubePost('music.youtube.com', 'player', {
        context: { client },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      });
      const details = data?.videoDetails;
      if (details && typeof details.title === 'string') {
        title = details.title;
        artist = String(details.author ?? '').replace(/\s*-\s*Topic$/i, '');
        duration = Number(details.lengthSeconds) || 0;
        const thumbs: Array<{ url?: string }> = Array.isArray(details.thumbnail?.thumbnails) ? details.thumbnail.thumbnails : [];
        rawThumb = String(thumbs[thumbs.length - 1]?.url ?? '');
        break;
      }
    } catch {
      // try next client
    }
  }

  if (!title) {
    try {
      const response = await nativeFetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
        { headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'vi-VN,vi;q=0.9' } }
      );
      if (response.ok) {
        const data = (await response.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
        title = data.title || 'YouTube Track';
        artist = (data.author_name || 'Unknown Artist').replace(/\s*-\s*Topic$/i, '');
        rawThumb = data.thumbnail_url || '';
      }
    } catch {
      // ignore
    }
  }

  if (!title) return null;
  if (!artist) artist = 'Unknown Artist';
  if (!duration) duration = 210;
  if (!rawThumb) rawThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const { bpm, camelotKey } = estimateBpmAndKey(title, artist);

  return {
    id: `${platform}:${videoId}`,
    streamId: videoId,
    source: platform,
    title,
    artist,
    album: platform === 'ytm' ? 'YouTube Music' : 'YouTube',
    duration,
    coverUrl: wrapCoverProxy(rawThumb, title),
    bpm,
    camelotKey,
    addedAt: new Date().toISOString(),
    externalUrl:
      platform === 'ytm'
        ? `https://music.youtube.com/watch?v=${videoId}`
        : `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export async function getYouTubePlaylistTracks(
  playlistId: string,
  platform: 'ytm' | 'youtube' = 'ytm'
): Promise<{ title: string; subtitle: string; coverUrl: string; tracks: Track[]; positions: number[] }> {
  const cleanId = playlistId.replace(/^VL/, '').trim();
  if (!cleanId) throw new Error('Missing playlist id');
  const data = await ytmPost('browse', { browseId: `VL${cleanId}` });

  const header = findFirst(data, 'musicResponsiveHeaderRenderer') ?? findFirst(data, 'musicDetailHeaderRenderer');
  const title = runsText(header?.title?.runs) || String(header?.title?.simpleText ?? 'Imported YouTube Playlist');
  const subtitleRuns = header?.subtitle?.runs;
  const subtitleRunsText = runsText(subtitleRuns);
  const subtitle = subtitleRunsText.split(' • ')[0] || `${cleanId}`;

  const headerThumbs: Array<{ url?: string }> =
    header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ?? header?.thumbnail?.thumbnails ?? [];
  const headerThumb = String(headerThumbs[headerThumbs.length - 1]?.url ?? '');

  const shelfContents = findAll(data, 'musicPlaylistShelfRenderer')[0]?.contents ?? findAll(data, 'musicShelfRenderer')[0]?.contents ?? [];
  const renderers = (Array.isArray(shelfContents) ? shelfContents : [])
    .map((c: any) => c?.musicResponsiveListItemRenderer)
    .filter(Boolean);

  const tracks: Track[] = [];
  const positions: number[] = [];
  const seen = new Set<string>();

  for (const renderer of renderers) {
    const parsed = parseResponsiveMusicItem(renderer);
    if (!parsed) continue;
    if (seen.has(parsed.videoId)) continue;
    seen.add(parsed.videoId);
    const artist = parsed.artists.join(', ') || 'Unknown Artist';
    const rawThumb = parsed.rawThumb || `https://i.ytimg.com/vi/${parsed.videoId}/hqdefault.jpg`;
    const { bpm, camelotKey } = estimateBpmAndKey(parsed.title, artist);
    positions.push(tracks.length + 1);
    tracks.push({
      id: `${platform}:${parsed.videoId}`,
      streamId: parsed.videoId,
      source: platform,
      title: parsed.title,
      artist,
      album: title,
      duration: parsed.duration,
      coverUrl: wrapCoverProxy(rawThumb, parsed.title),
      bpm,
      camelotKey,
      addedAt: new Date().toISOString(),
      externalUrl: `https://${platform === 'ytm' ? 'music' : 'www'}.youtube.com/watch?v=${parsed.videoId}`,
    });
  }

  const coverUrl = wrapCoverProxy(headerThumb || tracks[0]?.coverUrl, title);
  return { title, subtitle, coverUrl, tracks, positions };
}

export async function getYouTubeMusicLyrics(videoId: string): Promise<string | null> {
  if (!isValidYouTubeVideoId(videoId)) return null;
  try {
    const next = await ytmPost('next', { videoId });
    const tabs = findAll(next, 'tabRenderer');
    let lyricsBrowseId = '';
    for (const tab of tabs) {
      const browseId = tab?.endpoint?.browseEndpoint?.browseId;
      if (typeof browseId === 'string' && browseId.startsWith('MPLY')) {
        lyricsBrowseId = browseId;
        break;
      }
    }
    if (!lyricsBrowseId) return null;
    const data = await ytmPost('browse', { browseId: lyricsBrowseId });
    const shelf = findAll(data, 'musicDescriptionShelfRenderer').find(
      (s: any) => typeof s?.description?.runs?.[0]?.text === 'string' && s.description.runs[0].text.trim().length > 0
    );
    const text = shelf ? runsRawText(shelf.description.runs) : '';
    const trimmed = text.trim();
    return trimmed.length >= 10 ? trimmed : null;
  } catch {
    return null;
  }
}

function runsRawText(runs: any): string {
  if (!Array.isArray(runs)) return typeof runs === 'string' ? runs : '';
  return runs.map((r) => (typeof r?.text === 'string' ? r.text : '')).join('');
}

// ---------- Related radio ----------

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
  const baseTitle = seedTitle.split(/[-(]/)[0]?.trim() || '';
  const queries: string[] = [];
  if (seedArtist && seedArtist !== 'Unknown Artist') {
    queries.push(`${seedArtist} ${baseTitle} mix`);
    if (baseTitle) queries.push(`${baseTitle} ${seedArtist} radio`);
  } else if (seedTitle) {
    queries.push(`${baseTitle} mix`);
  }
  if (queries.length === 0) queries.push('nhạc hot remix');

  for (const query of queries) {
    if (results.length >= limit) break;
    const searched = await searchYouTubeMusic(query.trim(), limit + excluded.size + 4);
    for (const tr of searched) {
      if (results.length >= limit) break;
      if (excluded.has(tr.streamId)) continue;
      excluded.add(tr.streamId);
      results.push(tr);
    }
  }
  return results;
}
