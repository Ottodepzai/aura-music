import {
  camelotWheelDistance,
  cueOutGuardFloor,
  isLyricsSearchQuery,
  parseSyncedLyrics,
  type AppUpdateStatus,
  type CamelotKey,
  type LibraryBackupPayload,
  type LyricsPayload,
  type MachineEnvSummary,
  type MusicReleasePeriod,
  type MusicReleaseRegion,
  type PlayHistoryEntry,
  type Playlist,
  type ReplayMixResponse,
  type ReplayMixTrack,
  type ResolvedResource,
  type SponsorSegment,
  type SystemStorageStatus,
  type Track,
  type TrackAnalysis,
  type TrendingCategory,
  type TrendingFeedResponse,
} from '@auramix/shared';
import { resolveOfficialSquareArtwork } from './artwork';
import { nativeFetch } from './bridge';
import {
  TRENDING_CATEGORIES,
  ensureSquareCover,
  isMoodChip,
  loadMoodTracks,
  loadMusicReleases,
  loadTrending,
  within,
} from './feeds';
import {
  estimateBpmAndKey,
  getRelatedRadioTracks,
  getYouTubePlaylistTracks,
  getYouTubeVideoTrack,
  hashString,
  isValidYouTubeVideoId,
  searchStandardYouTube,
  searchTikTokMusic,
  searchYouTubeMusic,
} from './innertube';
import {
  customLyricsKey,
  resolveLyricsForTrack,
  searchLyricsStandalone,
  translateLyrics,
} from './lyrics';
import {
  findAlternativeStreams,
  lazyResolveVideoIdForTrack,
  matchSpotifyTrackToStream,
} from './matcher';
import { parseSpotifyUrl, resolveSpotifyResource, searchSpotifyCatalog } from './spotify';
import {
  clearPlayHistory,
  computeWrappedStats,
  deleteCachedLyrics,
  deletePlaylistById,
  exportFullLibraryBackup,
  getCachedAnalysis,
  getCachedLyrics,
  getPlaylistById,
  importFullLibraryBackup,
  listFavoriteTracks,
  listPlayHistorySince,
  listPlaylists,
  listRecentPlayHistory,
  propagateRealAnalysisToPlaylists,
  recordPlayHistory,
  removeTrackFromPlaylist,
  renamePlaylistById,
  saveCachedAnalysis,
  saveCachedLyrics,
  saveStreamMapping,
  saveTrackInPlaylist,
  toggleFavoriteTrack,
  upsertPlaylist,
} from './storage';
import { checkForUpdate, configureUpdater, getUpdateStatus } from './updater';
import { APP_VERSION } from './version';

type Body = Record<string, unknown>;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
    },
  });
}

async function readJson(init: RequestInit): Promise<Body | null> {
  const body = init.body;
  if (typeof body !== 'string' || !body.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Body) : null;
  } catch {
    return null;
  }
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function parseYouTubeUrl(
  rawUrl: string
): { kind: 'video' | 'playlist'; id: string; platform: 'youtube' | 'ytm' } | null {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();
    const isYtm = host.includes('music.youtube.com');

    if (host === 'youtu.be') {
      const vid = url.pathname.slice(1).split('/')[0];
      if (vid) return { kind: 'video', id: vid, platform: 'youtube' };
    }

    if (host.includes('youtube.com')) {
      const listId = url.searchParams.get('list');
      const vId = url.searchParams.get('v');
      if (url.pathname.includes('/playlist') && listId) {
        return { kind: 'playlist', id: listId, platform: isYtm ? 'ytm' : 'youtube' };
      }
      if (vId) return { kind: 'video', id: vId, platform: isYtm ? 'ytm' : 'youtube' };
      const shortsMatch = url.pathname.match(/\/shorts\/([A-Za-z0-9_-]{6,})/);
      if (shortsMatch?.[1]) return { kind: 'video', id: shortsMatch[1], platform: 'youtube' };
    }
    return null;
  } catch {
    return null;
  }
}

const TIKTOK_URL_RE = /tiktok\.com|vm\.tiktok|vt\.tiktok/i;
const TIKTOK_UNSUPPORTED =
  'TikTok chưa hỗ trợ trong chế độ độc lập trên iPhone. Hãy dùng link Spotify, YouTube hoặc YouTube Music.';

function standaloneMachineEnv(): MachineEnvSummary {
  return {
    hostname: 'AuraMix iOS',
    envFilePath: '—',
    httpPort: 0,
    httpsPort: null,
    publicOrigin: null,
    originSource: 'auto-tunnel',
    primaryIp: null,
    spotifyConfigured: false,
    discordClientId: '',
    tlsCertReady: false,
    endpoints: [],
    syncedAt: new Date().toISOString(),
  };
}

function pseudoPeaks(seed: string, length: number): number[] {
  const base = hashString(seed) || 1;
  return Array.from({ length }, (_, i) => {
    const h = hashString(`${base}:${i}`);
    return Number((0.15 + ((h % 1000) / 1000) * 0.85).toFixed(3));
  });
}

// ---------- Analyze ----------

async function getAnalysis(id: string, params: URLSearchParams): Promise<TrackAnalysis> {
  const expectedDur = Number.parseFloat(params.get('duration') || '0') || 0;
  let cached = getCachedAnalysis(id);
  if (cached && expectedDur > 30 && (cached.duration < expectedDur * 0.88 || cached.cueOut < expectedDur * 0.78)) {
    cached = null;
  }
  if (cached && cached.analyzed) return cached;
  if (cached) return cached;

  const videoId = id.replace(/^(ytm:|yt:|sp:)/, '');
  let title = params.get('title') || '';
  let artist = params.get('artist') || '';
  let duration = Number.parseFloat(params.get('duration') || '0') || 0;

  if (!title || !duration) {
    for (const pl of listPlaylists()) {
      const found = pl.tracks.find((t) => t.streamId === videoId || t.id === id || t.id === `ytm:${videoId}`);
      if (found) {
        title = title || found.title;
        artist = artist || found.artist;
        duration = duration || found.duration;
        break;
      }
    }
  }
  if ((!title || !duration) && isValidYouTubeVideoId(videoId)) {
    const ytTrack = await getYouTubeVideoTrack(videoId).catch(() => null);
    if (ytTrack) {
      title = title || ytTrack.title;
      artist = artist || ytTrack.artist;
      duration = duration || ytTrack.duration;
    }
  }
  duration = duration || 210;
  const estimated = estimateBpmAndKey(title || videoId, artist);
  const bpmHint = Number.parseFloat(params.get('bpm') || '');
  const keyHint = params.get('key') || '';
  const bpm = Number.isFinite(bpmHint) && bpmHint > 0 ? bpmHint : estimated.bpm;
  const camelotKey = (/^(?:[1-9]|1[0-2])[AB]$/.test(keyHint) ? keyHint : estimated.camelotKey) as CamelotKey;
  const exitFloor = cueOutGuardFloor(duration);

  return {
    id,
    bpm: Math.round(bpm),
    camelotKey,
    beatOffset: 0,
    duration,
    cueIn: 0,
    cueOut: Number(Math.min(duration, Math.max(exitFloor, Math.max(0, duration - 2))).toFixed(2)),
    bpmConfidence: 0.35,
    energy: 0.55,
    analyzed: false,
    peaks: pseudoPeaks(id, 240),
    introPeaks: pseudoPeaks(`${id}:in`, 160),
    outroPeaks: pseudoPeaks(`${id}:out`, 160),
  };
}

function saveAnalysis(id: string, body: Body, params: URLSearchParams): Response {
  const bpm = typeof body.bpm === 'number' ? body.bpm : Number(body.bpm);
  const camelotKey = str(body.camelotKey);
  if (!bpm || !Number.isFinite(bpm) || !/^(?:[1-9]|1[0-2])[AB]$/.test(camelotKey)) {
    return json({ error: 'Invalid analysis payload' }, 400);
  }
  const cleanStreamId = id.replace(/^(ytm:|yt:|sp:)/, '');
  const duration = Number(body.duration) || 210;
  const expectedDuration = Number.parseFloat(params.get('expectedDuration') || '0') || 0;
  if (expectedDuration > 0 && duration < expectedDuration * 0.88) {
    return json({ error: `Analysis covers ${duration}s of ${expectedDuration}s - partial audio rejected` }, 422);
  }
  const exitFloor = cueOutGuardFloor(duration);
  const rawCueOut = typeof body.cueOut === 'number' ? body.cueOut : Math.max(0, duration - 2);
  const safeCueOut = Number(Math.min(duration, Math.max(exitFloor, rawCueOut)).toFixed(2));
  const peaks = Array.isArray(body.peaks) && body.peaks.length > 0 ? (body.peaks as number[]) : Array.from({ length: 240 }, () => 0.5);
  const introPeaks =
    Array.isArray(body.introPeaks) && body.introPeaks.length > 0
      ? (body.introPeaks as number[])
      : Array.from({ length: 160 }, () => 0.5);
  const outroPeaks =
    Array.isArray(body.outroPeaks) && body.outroPeaks.length > 0
      ? (body.outroPeaks as number[])
      : Array.from({ length: 160 }, () => 0.5);

  const saved: TrackAnalysis = {
    id: cleanStreamId,
    bpm: Math.round(bpm),
    camelotKey: camelotKey as CamelotKey,
    beatOffset: typeof body.beatOffset === 'number' ? body.beatOffset : typeof body.cueIn === 'number' ? body.cueIn : 0,
    duration,
    cueIn: typeof body.cueIn === 'number' ? body.cueIn : 0,
    cueOut: safeCueOut,
    realEnd: typeof body.realEnd === 'number' ? body.realEnd : undefined,
    bpmConfidence: typeof body.bpmConfidence === 'number' ? body.bpmConfidence : 0.8,
    energy: typeof body.energy === 'number' ? body.energy : 0.55,
    analyzed: true,
    peaks,
    introPeaks,
    outroPeaks,
  };
  saveCachedAnalysis(saved);
  propagateRealAnalysisToPlaylists(cleanStreamId, saved);
  return json({ ok: true, analysis: saved });
}

// ---------- Stats ----------

function buildReplayMix(daysParam: string | null): ReplayMixResponse {
  const parsed = Number.parseInt(daysParam || '30', 10);
  const days = Number.isFinite(parsed) ? Math.min(90, Math.max(1, parsed)) : 30;
  const now = Date.now();
  const since = new Date(now - days * 86_400_000).toISOString();
  const entries = listPlayHistorySince(since);

  const byTrack = new Map<string, ReplayMixTrack & { score: number }>();
  for (const entry of entries) {
    const playedMs = Date.parse(entry.playedAt);
    const ageDays = Number.isFinite(playedMs) ? Math.max(0, (now - playedMs) / 86_400_000) : days;
    const weight = 1 + Math.max(0, 1 - ageDays / days);
    const existing = byTrack.get(entry.trackId);
    if (existing) {
      existing.playCount += 1;
      existing.totalSeconds += entry.secondsPlayed || 0;
      existing.score += weight;
    } else {
      const { id: _id, ...rest } = entry;
      void _id;
      byTrack.set(entry.trackId, {
        ...rest,
        playCount: 1,
        totalSeconds: entry.secondsPlayed || 0,
        lastPlayedAt: entry.playedAt,
        score: weight,
      });
    }
  }

  const tracks = [...byTrack.values()]
    .sort((a, b) => b.score - a.score || b.playCount - a.playCount)
    .slice(0, 30)
    .map(({ score: _score, ...track }) => {
      void _score;
      return track;
    });

  return {
    days,
    generatedAt: new Date(now).toISOString(),
    totalPlays: entries.length,
    tracks,
  };
}

// ---------- SponsorBlock ----------

const SPONSOR_CATEGORIES = JSON.stringify(['music_offtopic', 'sponsor', 'selfpromo', 'interaction']);

function mergeSponsorSegments(raw: SponsorSegment[]): SponsorSegment[] {
  if (raw.length <= 1) return raw;
  const sorted = [...raw].sort((a, b) => a.start - b.start);
  const merged: SponsorSegment[] = [];
  for (const seg of sorted) {
    const last = merged[merged.length - 1];
    if (last && seg.start <= last.end + 0.5) {
      last.end = Math.max(last.end, seg.end);
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

async function loadSponsorSegments(rawId: string): Promise<{ videoId: string; segments: SponsorSegment[] }> {
  const videoId = rawId.replace(/^(ytm:|yt:|sp:)/, '').trim();
  if (!isValidYouTubeVideoId(videoId)) return { videoId, segments: [] };
  const fetchSegments = async (): Promise<SponsorSegment[]> => {
    const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${encodeURIComponent(SPONSOR_CATEGORIES)}`;
    const resp = await nativeFetch(url, { headers: { 'User-Agent': 'AuraMixUltimate/1.0' } });
    if (!resp.ok) return [];
    const data = (await resp.json()) as Array<{
      category?: string;
      segment?: [number, number];
      segments?: [number, number] | Array<[number, number]>;
      UUID?: string;
      actionType?: string;
    }>;
    const extracted: SponsorSegment[] = [];
    for (const item of Array.isArray(data) ? data : []) {
      if (item.actionType && item.actionType !== 'skip') continue;
      const cat = item.category || 'music_offtopic';
      const pair = Array.isArray(item.segment)
        ? item.segment
        : Array.isArray(item.segments) && typeof item.segments[0] === 'number'
          ? (item.segments as [number, number])
          : null;
      if (pair && pair.length >= 2) {
        const start = Number(pair[0]);
        const end = Number(pair[1]);
        if (Number.isFinite(start) && Number.isFinite(end) && end - start >= 1.5 && start >= 0) {
          extracted.push({ start: Number(start.toFixed(2)), end: Number(end.toFixed(2)), category: cat, uuid: item.UUID });
        }
      }
    }
    return mergeSponsorSegments(extracted);
  };
  const segments = await within(fetchSegments(), [], 3500);
  return { videoId, segments };
}

// ---------- Scrobble ----------

const LISTENBRAINZ_API = 'https://api.listenbrainz.org/1';

function listenBrainzHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Token ${token}`,
    'User-Agent': `AuraMix/${APP_VERSION} (https://github.com/Ottodepzai/aura-music)`,
    ...(extra ?? {}),
  };
}

async function handleScrobbleSubmit(init: RequestInit): Promise<Response> {
  const body = await readJson(init);
  if (!body) return json({ error: 'Invalid JSON body' }, 400);
  const token = str(body.token).trim();
  const track = (body.track && typeof body.track === 'object' ? body.track : {}) as Body;
  if (!token) return json({ error: 'missing_token' }, 400);
  if (!str(track.title) || !str(track.artist)) return json({ error: 'missing_track' }, 400);

  const listenType = body.listenType === 'playing_now' ? 'playing_now' : 'single';
  const additionalInfo: Record<string, string | number> = {
    media_player: 'AuraMix',
    submission_client: 'AuraMix',
    submission_client_version: APP_VERSION,
  };
  const trackDuration = Number(track.duration);
  if (Number.isFinite(trackDuration) && trackDuration > 0) additionalInfo.duration_ms = Math.round(trackDuration * 1000);
  if (str(track.externalUrl)) additionalInfo.submission_client_note = str(track.externalUrl);

  const listen: Body = {
    track_metadata: {
      artist_name: str(track.artist),
      track_name: str(track.title),
      ...(str(track.album) ? { release_name: str(track.album) } : {}),
      additional_info: additionalInfo,
    },
  };
  if (listenType === 'single') {
    const ts = typeof track.timestamp === 'number' && Number.isFinite(track.timestamp)
      ? Math.floor(track.timestamp)
      : Math.floor(Date.now() / 1000);
    listen.listened_at = ts;
  }

  try {
    const response = await nativeFetch(`${LISTENBRAINZ_API}/submit-listens`, {
      method: 'POST',
      headers: listenBrainzHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ listen_type: listenType, payload: [listen] }),
    });
    const text = await response.text();
    if (!response.ok) {
      return json(
        { ok: false, status: response.status, error: text.slice(0, 300) || `HTTP ${response.status}` },
        response.status === 401 ? 401 : 502
      );
    }
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // plain text response is fine
    }
    return json({ ok: true, status: response.status, result: parsed });
  } catch (err) {
    return json({ ok: false, status: 0, error: err instanceof Error ? err.message : 'Network error' }, 502);
  }
}

async function handleScrobbleValidate(token: string): Promise<Response> {
  if (!token) return json({ valid: false, error: 'missing_token' }, 400);
  try {
    const response = await nativeFetch(`${LISTENBRAINZ_API}/validate-token/${encodeURIComponent(token)}`, {
      method: 'GET',
      headers: listenBrainzHeaders(token),
    });
    const data = (await response.json().catch(() => ({}))) as { valid?: boolean; user_name?: string; message?: string };
    return json({
      valid: Boolean(data.valid) && response.ok,
      userName: data.user_name ?? null,
      message: data.message ?? null,
    });
  } catch (err) {
    return json({ valid: false, error: err instanceof Error ? err.message : 'Network error' }, 502);
  }
}

// ---------- Search / Resolve ----------

async function searchTracks(query: string, sourceRaw: string, params: URLSearchParams): Promise<Response> {
  const q = query.trim().normalize('NFC');
  if (!q) return json({ query: '', tracks: [] });
  const source = (sourceRaw || 'all').toLowerCase();
  try {
    if (TIKTOK_URL_RE.test(q)) {
      return json({ query: q, tracks: [], error: TIKTOK_UNSUPPORTED });
    }
    if (source === 'tiktok') {
      return json({ query: q, tracks: await searchTikTokMusic(q, 18) });
    }
    if (source === 'ytm') {
      return json({ query: q, tracks: await searchYouTubeMusic(q, 18) });
    }
    if (source === 'youtube') {
      return json({ query: q, tracks: await searchStandardYouTube(q, 18) });
    }
    if (source === 'spotify') {
      const catalog = await searchSpotifyCatalog(q, 8);
      const mapped: Track[] = [];
      for (const meta of catalog.slice(0, 6)) {
        const res = await matchSpotifyTrackToStream(meta);
        if (res.track.streamId) mapped.push(res.track);
      }
      return json({ query: q, tracks: mapped });
    }
    void params;
    const [ytm, spotify] = await Promise.all([searchYouTubeMusic(q, 12), searchSpotifyCatalog(q, 4)]);
    const spotifyMapped: Track[] = [];
    for (const meta of spotify) {
      const res = await matchSpotifyTrackToStream(meta);
      if (res.track.streamId) spotifyMapped.push(res.track);
    }
    const merged: Track[] = [];
    const seenIds = new Set<string>();
    const seenStreams = new Set<string>();
    const maxLen = Math.max(spotifyMapped.length, ytm.length);
    for (let i = 0; i < maxLen; i++) {
      const sp = spotifyMapped[i];
      if (sp && !seenIds.has(sp.id) && !seenStreams.has(sp.streamId)) {
        seenIds.add(sp.id);
        seenStreams.add(sp.streamId);
        merged.push(sp);
      }
      const y = ytm[i];
      if (y && !seenIds.has(y.id) && !seenStreams.has(y.streamId)) {
        seenIds.add(y.id);
        seenStreams.add(y.streamId);
        merged.push(y);
      }
    }
    return json({ query: q, tracks: merged });
  } catch (err) {
    return json({ query: q, tracks: [], error: err instanceof Error ? err.message : 'Search failed' }, 500);
  }
}

async function handleResolve(rawUrl: string): Promise<Response> {
  if (!rawUrl) return json({ error: 'Missing url query parameter' }, 400);

  const spParsed = parseSpotifyUrl(rawUrl);
  if (spParsed) {
    const spEntity = await resolveSpotifyResource(spParsed.type, spParsed.id);
    if (!spEntity || spEntity.tracks.length === 0) {
      return json({ error: 'Could not extract public metadata from Spotify URL' }, 404);
    }
    const slice = spEntity.tracks.slice(0, 25);
    const mappedTracks: Track[] = [];
    for (let i = 0; i < slice.length; i += 4) {
      const batch = slice.slice(i, i + 4);
      const res = await Promise.all(batch.map((m) => matchSpotifyTrackToStream(m)));
      for (const item of res) {
        if (item.track.streamId) mappedTracks.push(item.track);
      }
    }
    const resource: ResolvedResource = {
      kind: spParsed.type,
      platform: 'spotify',
      title: spEntity.title,
      subtitle: spEntity.subtitle,
      coverUrl: spEntity.coverUrl,
      sourceUrl: rawUrl,
      tracks: mappedTracks,
    };
    return json(resource);
  }

  const ytParsed = parseYouTubeUrl(rawUrl);
  if (ytParsed) {
    if (ytParsed.kind === 'video') {
      const track = await getYouTubeVideoTrack(ytParsed.id, ytParsed.platform);
      if (!track) return json({ error: 'Could not resolve YouTube video' }, 404);
      const resource: ResolvedResource = {
        kind: 'track',
        platform: ytParsed.platform,
        title: track.title,
        subtitle: track.artist,
        coverUrl: track.coverUrl,
        sourceUrl: rawUrl,
        tracks: [track],
      };
      return json(resource);
    }
    try {
      const pl = await getYouTubePlaylistTracks(ytParsed.id, ytParsed.platform);
      const resource: ResolvedResource = {
        kind: 'playlist',
        platform: ytParsed.platform,
        title: pl.title,
        subtitle: pl.subtitle,
        coverUrl: pl.coverUrl,
        sourceUrl: rawUrl,
        tracks: pl.tracks,
      };
      return json(resource);
    } catch (err) {
      return json({ error: err instanceof Error ? err.message : 'Could not resolve YouTube playlist' }, 502);
    }
  }

  if (TIKTOK_URL_RE.test(rawUrl)) {
    return json({ error: TIKTOK_UNSUPPORTED }, 502);
  }

  return json({ error: 'Unsupported URL. Paste any Spotify, YouTube or YouTube Music link.' }, 400);
}

// ---------- Sync helpers ----------

async function handleSyncAlternatives(params: URLSearchParams): Promise<Response> {
  const title = (params.get('title') || '').trim();
  const artist = (params.get('artist') || '').trim();
  const duration = Number.parseFloat(params.get('duration') || '') || 200;
  if (!title) return json({ tracks: [] });
  const tracks = await findAlternativeStreams(title, artist, duration).catch(() => []);
  return json({ tracks });
}

async function handleSyncRadio(params: URLSearchParams): Promise<Response> {
  const title = (params.get('title') || '').trim();
  const artist = (params.get('artist') || '').trim();
  const bpm = Number.parseFloat(params.get('bpm') || '') || 122;
  const key = (params.get('key') || '8A').trim() as CamelotKey;
  const primaryArtist = artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]?.trim() || artist;
  const query = primaryArtist ? `${primaryArtist} mix` : `${title || 'nhạc hot'} mix`;
  const candidates = await searchYouTubeMusic(query, 12).catch(() => []);
  const tracks = candidates
    .filter((t) => t.title.trim().toLowerCase() !== title.toLowerCase())
    .sort((a, b) => {
      const sa = camelotWheelDistance(key, a.camelotKey) * 12 + Math.abs(bpm - a.bpm);
      const sb = camelotWheelDistance(key, b.camelotKey) * 12 + Math.abs(bpm - b.bpm);
      return sa - sb;
    })
    .slice(0, 5);
  return json({ tracks });
}

// ---------- Trending ----------

async function handleImportCommunityPlaylist(init: RequestInit): Promise<Response> {
  try {
    const body = (await readJson(init)) ?? {};
    const rawId = str(body.playlistId).trim().replace(/^VL/, '');
    if (!/^[\w-]{10,80}$/.test(rawId)) return json({ error: 'Missing playlistId' }, 400);
    const sourceUrl = `https://www.youtube.com/playlist?list=${rawId}`;
    const id = `pl-comm-${rawId}`;
    const legacy = getPlaylistById(`pl-comm-${rawId.slice(0, 14)}`);
    const existing = getPlaylistById(id) ?? (legacy?.sourceUrl === sourceUrl ? legacy : null);
    if (existing) return json({ ok: true, playlist: existing });

    const fetched = await getYouTubePlaylistTracks(rawId, 'ytm');
    const squareTracks = fetched.tracks.slice(0, 60).map((t) => ({ ...t, coverUrl: ensureSquareCover(t.coverUrl) }));
    if (!squareTracks.length) return json({ error: 'Playlist has no playable tracks' }, 502);
    const concurrent = getPlaylistById(id);
    if (concurrent) return json({ ok: true, playlist: concurrent });

    const saved: Playlist = {
      id,
      name: str(body.title) || fetched.title,
      description: `Trending Community Set • ${str(body.author) || fetched.subtitle}`,
      coverUrl: ensureSquareCover(squareTracks[0]?.coverUrl || fetched.coverUrl),
      mixMode: true,
      sourceType: 'ytm',
      sourceUrl,
      lastSyncedAt: new Date().toISOString(),
      tracks: squareTracks,
      transitions: {},
    };
    upsertPlaylist(saved);
    return json({ ok: true, playlist: saved });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Failed to load community playlist' }, 502);
  }
}

async function handleRadioBuild(init: RequestInit): Promise<Response> {
  const body = await readJson(init);
  const seeds: unknown = body?.seeds;
  if (!Array.isArray(seeds) || seeds.length === 0 || seeds.length > 6) {
    return json({ error: 'Choose between 1 and 6 seeds.' }, 400);
  }
  type Seed = { kind: 'artist' | 'genre'; label: string } | { kind: 'song'; label: string; streamId: string; artist: string };
  const inputs = seeds.map((seed: unknown): Seed | null => {
    if (!seed || typeof seed !== 'object') return null;
    const s = seed as Body;
    if (typeof s.kind !== 'string' || typeof s.label !== 'string' || !s.label.trim() || s.label.length > 160) return null;
    const label = s.label.trim();
    if (s.kind === 'artist' || s.kind === 'genre') return { kind: s.kind, label };
    if (s.kind !== 'song') return null;
    if (typeof s.streamId !== 'string' || !isValidYouTubeVideoId(s.streamId) || typeof s.artist !== 'string' || s.artist.length > 160) {
      return null;
    }
    return { kind: 'song', label, streamId: s.streamId, artist: s.artist };
  });
  if (inputs.some((seed) => !seed)) return json({ error: 'Invalid radio seed.' }, 400);
  const chosen = inputs.filter((seed): seed is Seed => seed !== null);
  const seedIds = chosen.flatMap((seed) => ('streamId' in seed ? [seed.streamId] : []));
  const pools = await Promise.allSettled(
    chosen.map((seed) =>
      'streamId' in seed
        ? getRelatedRadioTracks(seed.streamId, seed.label, seed.artist, seedIds, 16)
        : searchYouTubeMusic(seed.kind === 'genre' ? `${seed.label} music` : seed.label, 16)
    )
  );
  const seen = new Set(seedIds);
  const tracks: Track[] = [];
  for (let rank = 0; rank < 16 && tracks.length < 24; rank++) {
    for (const pool of pools) {
      const track = pool.status === 'fulfilled' ? pool.value[rank] : undefined;
      if (!track || seen.has(track.streamId) || !isValidYouTubeVideoId(track.streamId)) continue;
      seen.add(track.streamId);
      tracks.push({ ...track, coverUrl: ensureSquareCover(track.coverUrl) });
      if (tracks.length === 24) break;
    }
  }
  return json({ tracks });
}

// ---------- Lyrics ----------

async function handleLyricsGet(params: URLSearchParams): Promise<Response> {
  const trackId = (params.get('id') || '').trim();
  const title = (params.get('title') || '').trim();
  const artist = (params.get('artist') || '').trim();
  const album = (params.get('album') || '').trim();
  const duration = Math.max(0, Number(params.get('duration')) || 0);
  const id = trackId || (title ? `${artist}:${title}` : '');
  if (!id) return json({ error: 'Missing id or title' }, 400);

  const custom = getCachedLyrics(customLyricsKey(id));
  if (custom) return json({ ...custom, trackId: id });

  try {
    const payload = await resolveLyricsForTrack({ trackId: id, title, artist, album, duration });
    return json(payload);
  } catch (err) {
    if (err instanceof Error && err.message === 'Missing id or title') {
      return json({ error: 'Missing id or title' }, 400);
    }
    const fallback: LyricsPayload = { trackId: id, syncType: 'instrumental', source: 'AuraMix', lines: [] };
    return json(fallback);
  }
}

function handleLyricsCustomSave(body: Body): Response {
  const id = body.id;
  const lrc = body.lrc;
  const duration = Number(body.duration) || 0;
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    id.length > 160 ||
    typeof lrc !== 'string' ||
    !lrc.trim() ||
    lrc.length > 120_000
  ) {
    return json({ error: 'Invalid LRC' }, 400);
  }
  const parsed = parseSyncedLyrics(lrc, duration);
  if (!parsed.lines.length) return json({ error: 'No valid timestamps' }, 400);
  const payload: LyricsPayload = { ...parsed, trackId: id, customLrc: lrc, source: 'AuraMix Lyric Studio' };
  saveCachedLyrics({ ...payload, trackId: customLyricsKey(id) });
  return json(payload);
}

async function handleLyricsTranslate(init: RequestInit): Promise<Response> {
  try {
    const body = (await readJson(init)) ?? {};
    const targetLang = (str(body.targetLang) || 'vi').trim().toLowerCase() || 'vi';
    const trackId = (str(body.trackId) || str((body.payload as Body | undefined)?.trackId) || '').trim();
    const basePayload =
      (body.payload && typeof body.payload === 'object' ? (body.payload as LyricsPayload) : null) ??
      (trackId ? getCachedLyrics(trackId) : null);
    if (!basePayload || !Array.isArray(basePayload.lines) || basePayload.lines.length === 0) {
      return json({ error: 'No lyrics lines to translate' }, 400);
    }
    const translated = await translateLyrics(basePayload, targetLang);
    return json(translated);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Lyrics translation failed' }, 500);
  }
}

// ---------- Stream helpers ----------

async function handleResolvePlay(params: URLSearchParams): Promise<Response> {
  const rawId = (params.get('id') || '').trim();
  const title = (params.get('title') || '').trim() || undefined;
  const artist = (params.get('artist') || '').trim() || undefined;
  const duration = Number.parseFloat(params.get('duration') || '') || undefined;
  if (!rawId) return json({ ok: false, error: 'Missing track id' }, 400);

  if (rawId.startsWith('demo:')) {
    return json({
      ok: true,
      videoId: rawId,
      extractor: 'demo-wav',
      mimeType: 'audio/wav',
      streamUrl: `/api/stream/${encodeURIComponent(rawId)}`,
    });
  }
  if (rawId.startsWith('tt:')) {
    return json({ ok: false, error: 'Could not extract TikTok audio stream' }, 502);
  }
  try {
    const videoId = await lazyResolveVideoIdForTrack({ rawId, title, artist, duration });
    if (!videoId) return json({ ok: false, error: 'Could not find a matching playable YouTube audio track' }, 404);
    return json({
      ok: true,
      videoId,
      extractor: 'youtubei',
      mimeType: 'audio/mp4',
      streamUrl: `/api/stream/${encodeURIComponent(videoId)}`,
    });
  } catch (err) {
    return json(
      { ok: false, error: err instanceof Error ? err.message : 'Could not resolve audio stream' },
      502
    );
  }
}

// ---------- Studio demo synth (WAV in pure JS so demo tracks play without a server) ----------

const DEMO_SAMPLE_RATE = 16000;
const DEMO_SECONDS = 48;
const demoWavCache = new Map<string, Uint8Array<ArrayBuffer>>();

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

function renderDemoWav(rawId: string): Uint8Array<ArrayBuffer> {
  const cached = demoWavCache.get(rawId);
  if (cached) return cached;
  const songs: Record<string, { root: number; bpm: number; major: boolean }> = {
    'demo:velvet-horizon': { root: 220, bpm: 122, major: false },
    'demo:solar-cascade': { root: 261.63, bpm: 124, major: true },
    'demo:emerald-pulse': { root: 164.81, bpm: 126, major: false },
    'demo:obsidian-drift': { root: 196, bpm: 118, major: false },
  };
  const spec = songs[rawId] ?? { root: 196 + (hashString(rawId) % 12) * 8, bpm: 120, major: false };
  const total = DEMO_SAMPLE_RATE * DEMO_SECONDS;
  const bytes = new Uint8Array(new ArrayBuffer(44 + total * 2));
  const view = new DataView(bytes.buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + total * 2, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, DEMO_SAMPLE_RATE, true);
  view.setUint32(28, DEMO_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, total * 2, true);
  const third = spec.major ? 1.25 : 1.1892;
  const beatSec = 60 / spec.bpm;
  let noise = hashString(rawId) || 1;
  for (let i = 0; i < total; i++) {
    const t = i / DEMO_SAMPLE_RATE;
    const beatPhase = t % (beatSec * 2);
    const kick = Math.exp(-beatPhase * 9) * Math.sin(2 * Math.PI * 55 * beatPhase) * 0.5;
    const pad =
      Math.sin(2 * Math.PI * spec.root * t) * 0.26 +
      Math.sin(2 * Math.PI * spec.root * third * t) * 0.16 +
      Math.sin(2 * Math.PI * spec.root * 2 * t + Math.sin(t * 0.7) * 0.4) * 0.1;
    noise = (noise * 1103515245 + 12345) & 0x7fffffff;
    const hat = (beatPhase % beatSec) > beatSec * 0.5 ? ((noise / 0x7fffffff) - 0.5) * 0.05 : 0;
    const fade = Math.min(1, t / 1.5, (DEMO_SECONDS - t) / 2.5);
    const sample = Math.max(-1, Math.min(1, (pad + kick + hat) * fade * 0.8));
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  demoWavCache.set(rawId, bytes);
  return bytes;
}

function sanitizeFilename(input: string): string {
  return input
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function handleDemoStream(rawId: string, params: URLSearchParams, init: RequestInit): Response {
  const wav = renderDemoWav(rawId);
  const total = wav.byteLength;
  const headers = new Headers(init.headers);
  const rangeHeader = headers.get('range') || '';
  const match = /^bytes=(\d*)-(\d*)/.exec(rangeHeader);
  let start = 0;
  let end = total - 1;
  if (match) {
    if (match[1]) start = Number.parseInt(match[1], 10) || 0;
    if (match[2]) end = Math.min(end, Number.parseInt(match[2], 10) || end);
    if (start >= total) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
  }
  const chunk = wav.subarray(start, end + 1);
  const status = match ? 206 : 200;
  return new Response(chunk, {
    status,
    headers: {
      'Content-Type': 'audio/wav',
      'Content-Length': String(chunk.byteLength),
      'Accept-Ranges': 'bytes',
      ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${total}` } : {}),
      'X-Resolved-Video-Id': rawId,
      'X-Audio-Extractor': 'demo-wav',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}

function handleDemoDownload(rawId: string, params: URLSearchParams): Response {
  const wav = renderDemoWav(rawId);
  const title = (params.get('title') || rawId.replace(/^demo:/, '')).trim();
  const artist = (params.get('artist') || 'AuraMix').trim();
  const filename = sanitizeFilename(`${artist} - ${title}.wav`) || 'AuraMix-Audio.wav';
  const ascii = filename.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '');
  return new Response(wav, {
    status: 200,
    headers: {
      'Content-Type': 'audio/wav',
      'Content-Length': String(wav.byteLength),
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}

// ---------- Main dispatcher ----------

export async function handleStandaloneApi(input: string, init: RequestInit = {}): Promise<Response> {
  if (init.signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
  const base = typeof location !== 'undefined' ? location.href : 'http://127.0.0.1/';
  const url = new URL(input, base);
  const method = (init.method || 'GET').toUpperCase();
  const params = url.searchParams;
  const segments = url.pathname
    .replace(/^\/api\/?/, '')
    .split('/')
    .filter(Boolean)
    .map(decodeSegment);
  const [s0, s1, s2, s3] = segments;

  if (!s0) return json({ error: 'Not found' }, 404);

  switch (s0) {
    case 'health':
      return json({ ok: true, service: 'AuraMix Standalone', version: APP_VERSION, isDesktop: false, timestamp: Date.now() });

    case 'account': {
      if (s1 === 'session' && method === 'GET') return json({ account: null, canAuthenticate: false });
      if (s1 === 'logout' && method === 'POST') return json({ ok: true });
      if ((s1 === 'login' || s1 === 'register') && method === 'POST') {
        return json({ error: 'Tài khoản đám mây chưa hỗ trợ trong chế độ độc lập trên iPhone.' }, 400);
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'playlists': {
      if (segments.length === 1) {
        if (method === 'GET') return json({ playlists: listPlaylists() });
        if (method === 'POST') {
          const body = await readJson(init);
          if (!body || !str(body.id).trim() || !str(body.name).trim()) {
            return json({ error: 'Playlist id and name are required' }, 400);
          }
          const playlist = body as unknown as Playlist;
          upsertPlaylist(playlist);
          return json({ ok: true, playlist });
        }
      }
      if (segments.length === 2 && s1) {
        const id = s1;
        if (method === 'GET') {
          const pl = getPlaylistById(id);
          return pl ? json({ playlist: pl }) : json({ error: 'Not found' }, 404);
        }
        if (method === 'PATCH') {
          const body = await readJson(init);
          if (!body) return json({ error: 'Invalid JSON body' }, 400);
          if (body.name !== undefined && !str(body.name).trim()) {
            return json({ error: 'Playlist name cannot be empty' }, 400);
          }
          const updated = renamePlaylistById(
            id,
            typeof body.name === 'string' ? body.name : undefined,
            typeof body.description === 'string' ? body.description : undefined
          );
          return updated ? json({ ok: true, playlist: updated }) : json({ error: 'Not found' }, 404);
        }
        if (method === 'DELETE') {
          const result = deletePlaylistById(id);
          if (!result.deleted) return json({ error: 'Not found', deletedId: id }, 404);
          return json({
            ok: true,
            deletedId: result.deletedId,
            name: result.name,
            trackCount: result.trackCount,
            uniqueTrackIds: result.uniqueTrackIds,
            uniqueStreamIds: result.uniqueStreamIds,
            removedTransitions: result.removedTransitions,
            playlists: listPlaylists(),
          });
        }
      }
      if (segments.length === 3 && s2 === 'tracks' && s1 && method === 'POST') {
        const id = s1;
        const body = await readJson(init);
        const track = body?.track as Track | undefined;
        if (
          !track ||
          typeof track.id !== 'string' ||
          !track.id.trim() ||
          typeof track.title !== 'string' ||
          !track.title.trim() ||
          typeof track.streamId !== 'string' ||
          !track.streamId.trim() ||
          typeof track.artist !== 'string' ||
          typeof track.album !== 'string' ||
          (track.originalTrackId !== undefined && (typeof track.originalTrackId !== 'string' || !track.originalTrackId.trim())) ||
          typeof track.coverUrl !== 'string' ||
          !Number.isFinite(track.duration) ||
          track.duration < 0 ||
          !Number.isFinite(track.bpm) ||
          !/^(?:[1-9]|1[0-2])[AB]$/.test(track.camelotKey) ||
          !['ytm', 'youtube', 'spotify', 'tiktok', 'demo', 'local'].includes(track.source)
        ) {
          return json({ error: 'Valid track object is required' }, 400);
        }
        const newName = body?.newName;
        if (newName !== undefined && (typeof newName !== 'string' || !newName.trim() || newName.trim().length > 120)) {
          return json({ error: 'Playlist name must contain 1–120 characters' }, 400);
        }
        const duplicateId = body?.duplicateId;
        if (
          duplicateId !== undefined &&
          (typeof duplicateId !== 'string' ||
            !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(duplicateId))
        ) {
          return json({ error: 'Invalid duplicate confirmation ID' }, 400);
        }
        if (id === 'pl-local-files') return json({ error: 'Playlist is not editable through this route' }, 404);
        const result = saveTrackInPlaylist(
          id,
          track,
          typeof newName === 'string' ? newName.trim() : undefined,
          typeof duplicateId === 'string' ? duplicateId : undefined
        );
        if (!result) return json({ error: 'Playlist not found' }, 404);
        return json(result);
      }
      if (segments.length === 4 && s2 === 'tracks' && s1 && s3 && method === 'DELETE') {
        const updated = removeTrackFromPlaylist(s1, s3);
        return updated ? json({ ok: true, playlist: updated }) : json({ error: 'Not found' }, 404);
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'mappings': {
      if (method === 'POST') {
        const body = await readJson(init);
        if (!body || !str(body.trackKey) || !str(body.streamId)) {
          return json({ error: 'trackKey and streamId required' }, 400);
        }
        const confidence = typeof body.confidence === 'number' && Number.isFinite(body.confidence) ? body.confidence : 100;
        saveStreamMapping(str(body.trackKey), str(body.streamId), confidence);
        return json({ ok: true });
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'favorites': {
      if (segments.length === 1 && method === 'GET') return json({ favorites: listFavoriteTracks() });
      if (s1 === 'toggle' && method === 'POST') {
        const body = await readJson(init);
        const track = body?.track as Track | undefined;
        if (!track || typeof track.id !== 'string' || !track.id.trim() || typeof track.title !== 'string' || !track.title.trim()) {
          return json({ error: 'Valid track object is required' }, 400);
        }
        const result = toggleFavoriteTrack(track);
        return json({ ok: true, liked: result.liked, favorites: result.favorites });
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'stats': {
      if (s1 === 'play' && method === 'POST') {
        const body = await readJson(init);
        if (!body || !str(body.trackId) || !str(body.title)) return json({ error: 'Invalid play entry' }, 400);
        recordPlayHistory(body as unknown as PlayHistoryEntry);
        return json({ ok: true });
      }
      if (s1 === 'wrapped' && method === 'GET') {
        const rawDays = params.get('days');
        const parsed = rawDays ? Number.parseInt(rawDays, 10) : NaN;
        const days = Number.isFinite(parsed) && parsed > 0 ? Math.min(3650, parsed) : undefined;
        return json(computeWrappedStats(days));
      }
      if (s1 === 'replay' && method === 'GET') return json(buildReplayMix(params.get('days')));
      if (s1 === 'recent') {
        if (method === 'GET') {
          const limit = Number.parseInt(params.get('limit') || '40', 10) || 40;
          return json({ history: listRecentPlayHistory(limit) });
        }
        if (method === 'DELETE') return json({ ok: true, deleted: clearPlayHistory() });
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'search': {
      if (segments.length === 1 && method === 'GET') {
        return searchTracks(params.get('q') || '', params.get('source') || 'all', params);
      }
      if (s1 === 'suggestions' && method === 'GET') {
        const q = (params.get('q') || '').trim().normalize('NFC');
        if (q.length < 2 || q.length > 160) return json({ tracks: [] });
        const source = (params.get('source') || '').toLowerCase();
        const fetched =
          source === 'tiktok'
            ? await searchTikTokMusic(q, 6)
            : source === 'youtube'
              ? await searchStandardYouTube(q, 6)
              : await searchYouTubeMusic(q, 6);
        const seen = new Set<string>();
        const tracks = fetched.filter((t) => {
          if (!t.streamId || seen.has(t.streamId)) return false;
          seen.add(t.streamId);
          return true;
        });
        return json({ tracks });
      }
      if (s1 === 'lyrics' && method === 'GET') {
        const q = (params.get('q') || '').trim().normalize('NFC');
        if (!isLyricsSearchQuery(q)) return json({ error: 'invalid_lyrics_query' }, 400);
        const matches = await searchLyricsStandalone(q).catch(() => []);
        return json({ query: q, matches });
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'resolve':
      if (method === 'GET') return handleResolve((params.get('url') || '').trim());
      return json({ error: 'Not found' }, 404);

    case 'lyrics': {
      if (segments.length === 1 && method === 'GET') return handleLyricsGet(params);
      if (s1 === 'custom') {
        if (method === 'PUT') {
          const body = await readJson(init);
          if (!body) return json({ error: 'Invalid LRC' }, 400);
          return handleLyricsCustomSave(body);
        }
        if (method === 'DELETE') {
          const id = (params.get('id') || '').trim();
          if (!id || id.length > 160) return json({ error: 'Invalid track id' }, 400);
          deleteCachedLyrics(customLyricsKey(id));
          return json({ ok: true });
        }
      }
      if (s1 === 'translate' && method === 'POST') return handleLyricsTranslate(init);
      return json({ error: 'Not found' }, 404);
    }

    case 'analyze': {
      const id = segments.slice(1).join('/');
      if (!id) return json({ error: 'Not found' }, 404);
      if (method === 'GET') return json(await getAnalysis(id, params));
      if (method === 'POST') {
        const body = await readJson(init);
        if (!body) return json({ error: 'Invalid analysis payload' }, 400);
        return saveAnalysis(id, body, params);
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'stream': {
      if (s1 === 'prefetch' && method === 'POST') {
        const body = await readJson(init);
        const ids = Array.isArray(body?.videoIds)
          ? (body.videoIds as unknown[]).filter((v): v is string => typeof v === 'string' && isValidYouTubeVideoId(v))
          : [];
        return json({ ok: true, queued: ids });
      }
      if (s1 === 'resolve-play' && method === 'GET') return handleResolvePlay(params);
      const streamId = segments.slice(1).join('/');
      if (streamId.startsWith('demo:') && method === 'GET') return handleDemoStream(streamId, params, init);
      return json({ error: 'Not found' }, 404);
    }

    case 'download': {
      const downloadId = segments.slice(1).join('/');
      if (downloadId.startsWith('demo:') && method === 'GET') return handleDemoDownload(downloadId, params);
      return json({ error: 'Not found' }, 404);
    }

    case 'cover': {
      if (s1 === 'resolve' && method === 'GET') {
        const id = (params.get('id') || '').trim();
        const title = (params.get('title') || '').trim();
        const artist = (params.get('artist') || '').trim();
        const spotifyId = (params.get('spotifyId') || '').trim();
        const streamId = (params.get('streamId') || '').trim();
        const draft: Track = {
          id: id || `tmp:${title}`,
          streamId,
          spotifyId: spotifyId || undefined,
          source: spotifyId ? 'spotify' : 'ytm',
          title,
          artist,
          album: '',
          duration: 210,
          coverUrl: '',
          bpm: 120,
          camelotKey: '8A',
          addedAt: '',
        };
        return json(await resolveOfficialSquareArtwork(draft));
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'trending': {
      if (segments.length === 1 && method === 'GET') {
        const input = (params.get('category') || 'vn').toLowerCase();
        const category = (TRENDING_CATEGORIES as string[]).includes(input) ? (input as TrendingCategory) : 'vn';
        const feed: TrendingFeedResponse = await loadTrending(category, params.get('refresh') === '1');
        return json(feed);
      }
      if (s1 === 'releases' && method === 'GET') {
        const region = params.get('region') ?? 'vn';
        const period = params.get('period') ?? 'week';
        if ((region !== 'vn' && region !== 'global') || (period !== 'week' && period !== 'month')) {
          return json({ error: 'Unsupported release region or period' }, 400);
        }
        try {
          return json(await loadMusicReleases(region as MusicReleaseRegion, period as MusicReleasePeriod, params.get('refresh') === '1'));
        } catch {
          return json({ error: 'Could not load popularity data from YouTube' }, 503);
        }
      }
      if (s1 === 'mood' && method === 'GET') {
        const mood = params.get('mood') || '';
        if (!isMoodChip(mood)) return json({ error: 'Unknown mood' }, 400);
        return json({ tracks: await loadMoodTracks(mood) });
      }
      if (s1 === 'import-playlist' && method === 'POST') return handleImportCommunityPlaylist(init);
      if (s1 === 'radio' && method === 'GET') {
        const videoId = (params.get('videoId') || '').trim();
        const title = (params.get('title') || '').trim().slice(0, 160);
        const artist = (params.get('artist') || '').trim().slice(0, 160);
        const excludeRaw = (params.get('exclude') || '').trim();
        const exclude = excludeRaw ? excludeRaw.split(',').filter(Boolean).slice(0, 48) : [];
        const tracks = await getRelatedRadioTracks(videoId, title, artist, exclude, 10).catch(() => []);
        return json({ tracks: tracks.map((t) => ({ ...t, coverUrl: ensureSquareCover(t.coverUrl) })) });
      }
      if (s1 === 'radio' && s2 === 'build' && method === 'POST') return handleRadioBuild(init);
      return json({ error: 'Not found' }, 404);
    }

    case 'sync': {
      if (s1 === 'alternatives' && method === 'GET') return handleSyncAlternatives(params);
      if (s1 === 'radio' && method === 'GET') return handleSyncRadio(params);
      return json({ error: 'Not found' }, 404);
    }

    case 'sponsorblock': {
      const rawId = segments.slice(1).join('/');
      if (method === 'GET' && rawId) return json(await loadSponsorSegments(rawId));
      return json({ error: 'Not found' }, 404);
    }

    case 'scrobble': {
      if (s1 === 'listenbrainz' && segments.length === 2 && method === 'POST') return handleScrobbleSubmit(init);
      if (s1 === 'listenbrainz' && s2 === 'validate' && method === 'GET') {
        return handleScrobbleValidate((params.get('token') ?? '').trim());
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'tiktok': {
      if (s1 === 'resolve' && method === 'POST') {
        const body = await readJson(init);
        const raw = str(body?.url).trim();
        if (!raw || !/tiktok\.com|vt\.tiktok\.com|vm\.tiktok\.com/i.test(raw)) {
          return json({ error: 'Vui lòng dán đường dẫn TikTok hợp lệ (tiktok.com, vt.tiktok.com, vm.tiktok.com)' }, 400);
        }
        return json({ error: TIKTOK_UNSUPPORTED }, 502);
      }
      if (s1 === 'trending' && method === 'GET') {
        const q = (params.get('q') || '').trim() || 'nhạc tiktok remix hot';
        const tracks = await searchTikTokMusic(q, 16).catch(() => []);
        return json({ tracks: tracks.map((t) => ({ ...t, coverUrl: ensureSquareCover(t.coverUrl) })) });
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'system': {
      if (s1 === 'status' && method === 'GET') {
        const status: SystemStorageStatus = {
          appVersion: APP_VERSION,
          isDesktop: false,
          dataDir: 'Bộ nhớ thiết bị (AuraMix iOS)',
          audioCacheDir: 'Bộ nhớ đệm trên thiết bị',
          audioCacheFiles: 0,
          audioCacheBytes: 0,
          ytDlpRunner: null,
          ytDlpVersion: 'InnerTube (tích hợp sẵn)',
        };
        return json(status);
      }
      if (s1 === 'mobile-connect' && method === 'GET') {
        return json({ primaryUrl: null, machineEnv: standaloneMachineEnv() });
      }
      if (s1 === 'auto-env' && method === 'POST') {
        return json({ ok: true, machineEnv: standaloneMachineEnv() });
      }
      if (s1 === 'clear-cache' && method === 'POST') {
        return json({ ok: true, deletedFiles: 0, freedBytes: 0 });
      }
      if (s1 === 'update-extractor' && method === 'POST') {
        return json({
          ok: true,
          version: 'InnerTube',
          message: 'AuraMix iOS dùng InnerTube tích hợp sẵn, không cần cập nhật trình trích xuất.',
        });
      }
      if (s1 === 'backup' && method === 'GET') {
        return json(exportFullLibraryBackup(APP_VERSION));
      }
      if (s1 === 'restore' && method === 'POST') {
        try {
          const body = await readJson(init);
          const backup = body as unknown as LibraryBackupPayload | null;
          if (
            !backup ||
            (!Array.isArray(backup.playlists) &&
              !Array.isArray(backup.favorites) &&
              !Array.isArray(backup.customLyrics) &&
              !Array.isArray(backup.streamMappings))
          ) {
            return json({ error: 'Invalid backup JSON file' }, 400);
          }
          const report = importFullLibraryBackup(backup);
          return json({
            ok: true,
            ...report,
            playlists: listPlaylists(),
            favorites: listFavoriteTracks(),
          });
        } catch (err) {
          return json({ error: err instanceof Error ? err.message : 'Failed to restore backup' }, 500);
        }
      }
      if (s1 === 'tls-ca.crt' && method === 'GET') {
        return json({ error: 'Not found' }, 404);
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'updater': {
      if (s1 === 'status' && method === 'GET') return json(getUpdateStatus());
      if (s1 && method === 'POST' && ['config', 'check', 'install', 'download'].includes(s1)) {
        try {
          if (s1 === 'config') {
            const body = (await readJson(init)) ?? {};
            configureUpdater(body);
          } else if (s1 === 'check') {
            await checkForUpdate();
          }
          const status: AppUpdateStatus = getUpdateStatus();
          return json(status);
        } catch (err) {
          return json({ error: err instanceof Error ? err.message : 'Yêu cầu cập nhật không hợp lệ.' }, 400);
        }
      }
      return json({ error: 'Not found' }, 404);
    }

    case 'discord': {
      const status = {
        enabled: false,
        connected: false,
        clientId: '',
        discordUser: null,
        statusMessage: 'Discord Rich Presence chỉ hoạt động trên bản máy tính AuraMix.',
      };
      if ((s1 === 'status' && method === 'GET') || ((s1 === 'presence' || s1 === 'reconnect') && method === 'POST')) {
        return json(status);
      }
      return json({ error: 'Not found' }, 404);
    }

    default:
      return json({ error: 'Not found' }, 404);
  }
}
