import {
  createPresetTransition,
  isSamePlaylistTrack,
  type CamelotKey,
  type LibraryBackupPayload,
  type LyricsPayload,
  type PlayHistoryEntry,
  type Playlist,
  type Track,
  type TrackAnalysis,
  type TransitionConfig,
  type WrappedStats,
} from '@auramix/shared';

const PREFIX = 'auramix.standalone.v1.';
const HISTORY_LIMIT = 5000;

function readJson<T>(name: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + name);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(name: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + name, JSON.stringify(value));
  } catch {
    // storage full / private mode — keep in-memory state usable for this call
  }
}

// ---------- Playlists ----------

export function listPlaylists(): Playlist[] {
  return readJson<Playlist[]>('playlists', []);
}

export function getPlaylistById(id: string): Playlist | null {
  return listPlaylists().find((p) => p.id === id) ?? null;
}

function persistPlaylists(playlists: Playlist[]): void {
  writeJson('playlists', playlists);
}

export function upsertPlaylist(playlist: Playlist): void {
  const others = listPlaylists().filter((p) => p.id !== playlist.id);
  const next: Playlist = {
    ...playlist,
    description: playlist.description || '',
    coverUrl: playlist.coverUrl || '',
    mixMode: Boolean(playlist.mixMode),
    tracks: playlist.tracks ?? [],
    transitions: playlist.transitions ?? {},
  };
  persistPlaylists([next, ...others]);
}

export interface DeletePlaylistResult {
  deleted: boolean;
  deletedId: string;
  name: string;
  trackCount: number;
  uniqueTrackIds: string[];
  uniqueStreamIds: string[];
  removedTransitions: number;
}

export function deletePlaylistById(id: string): DeletePlaylistResult {
  const all = listPlaylists();
  const target = all.find((p) => p.id === id);
  if (!target) {
    return {
      deleted: false,
      deletedId: id,
      name: '',
      trackCount: 0,
      uniqueTrackIds: [],
      uniqueStreamIds: [],
      removedTransitions: 0,
    };
  }
  const others = all.filter((p) => p.id !== id);
  const stillUsedIds = new Set<string>();
  const stillUsedStreams = new Set<string>();
  for (const p of others) {
    for (const t of p.tracks) {
      stillUsedIds.add(t.id);
      if (t.streamId) stillUsedStreams.add(t.streamId);
    }
  }
  const uniqueTracks = target.tracks.filter(
    (t) => !stillUsedIds.has(t.id) && !(t.streamId && stillUsedStreams.has(t.streamId))
  );
  persistPlaylists(others);
  return {
    deleted: true,
    deletedId: id,
    name: target.name,
    trackCount: target.tracks.length,
    uniqueTrackIds: uniqueTracks.map((t) => t.id),
    uniqueStreamIds: [...new Set(uniqueTracks.map((t) => t.streamId).filter(Boolean))],
    removedTransitions: Object.keys(target.transitions ?? {}).length,
  };
}

export function renamePlaylistById(id: string, name?: string, description?: string): Playlist | null {
  const pl = getPlaylistById(id);
  if (!pl) return null;
  const nextName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : pl.name;
  const nextDesc = typeof description === 'string' ? description.slice(0, 400) : pl.description;
  upsertPlaylist({ ...pl, name: nextName, description: nextDesc });
  return getPlaylistById(id);
}

export function saveTrackInPlaylist(
  id: string,
  track: Track,
  newName?: string,
  duplicateId?: string
): { playlist: Playlist; added: boolean } | null {
  const playlist =
    getPlaylistById(id) ??
    (newName
      ? {
          id,
          name: newName,
          description: '',
          coverUrl: '',
          mixMode: true,
          sourceType: 'user' as const,
          tracks: [],
          transitions: {},
        }
      : null);
  if (!playlist) return null;
  const copyId = duplicateId && `playlist-copy:${duplicateId}`;
  if (copyId) {
    const existing = playlist.tracks.find((saved) => saved.id === copyId);
    if (existing) return { playlist, added: isSamePlaylistTrack(existing, track) };
  } else if (playlist.tracks.some((saved) => isSamePlaylistTrack(saved, track))) {
    return { playlist, added: false };
  }
  const added: Track = { ...track, addedAt: new Date().toISOString() };
  if (copyId) {
    added.originalTrackId = track.originalTrackId || track.id;
    added.id = copyId;
  }
  delete added.localObjectUrl;
  const updated: Playlist = {
    ...playlist,
    coverUrl: playlist.tracks.length ? playlist.coverUrl : track.coverUrl || playlist.coverUrl,
    tracks: [...playlist.tracks, added],
  };
  upsertPlaylist(updated);
  return { playlist: updated, added: true };
}

export function removeTrackFromPlaylist(playlistId: string, trackIdOrIndex: string): Playlist | null {
  const pl = getPlaylistById(playlistId);
  if (!pl) return null;
  let idx = pl.tracks.findIndex((t) => t.id === trackIdOrIndex);
  if (idx < 0 && /^\d+$/.test(trackIdOrIndex)) {
    const n = Number(trackIdOrIndex);
    if (n >= 0 && n < pl.tracks.length) idx = n;
  }
  if (idx < 0) return pl;

  const removed = pl.tracks[idx]!;
  const nextTracks = pl.tracks.filter((_, i) => i !== idx);
  const stillPresent = nextTracks.some((t) => t.id === removed.id);

  const nextTransitions: Record<string, TransitionConfig> = {};
  for (const [key, cfg] of Object.entries(pl.transitions ?? {})) {
    if (!stillPresent && (key.startsWith(`${removed.id}->`) || key.endsWith(`->${removed.id}`))) continue;
    nextTransitions[key] = cfg;
  }
  const prev = nextTracks[idx - 1];
  const next = nextTracks[idx];
  if (prev && next && !nextTransitions[`${prev.id}->${next.id}`]) {
    nextTransitions[`${prev.id}->${next.id}`] = createPresetTransition(playlistId, prev, next, 'Auto');
  }
  const nextCover =
    pl.coverUrl && pl.coverUrl === removed.coverUrl && nextTracks[0]?.coverUrl
      ? nextTracks[0].coverUrl
      : pl.coverUrl;
  upsertPlaylist({ ...pl, coverUrl: nextCover, tracks: nextTracks, transitions: nextTransitions });
  return getPlaylistById(playlistId);
}

// ---------- Favorites ----------

export function listFavoriteTracks(): Track[] {
  return readJson<Track[]>('favorites', []);
}

export function toggleFavoriteTrack(track: Track): { liked: boolean; favorites: Track[] } {
  const favorites = listFavoriteTracks();
  const existing = favorites.find(
    (t) => t.id === track.id || (track.streamId && t.streamId === track.streamId)
  );
  if (existing) {
    const next = favorites.filter((t) => t.id !== existing.id);
    writeJson('favorites', next);
    return { liked: false, favorites: next };
  }
  const next = [{ ...track, addedAt: new Date().toISOString() }, ...favorites.filter((t) => t.id !== track.id)];
  writeJson('favorites', next);
  return { liked: true, favorites: next };
}

// ---------- Play history ----------

function readHistory(): PlayHistoryEntry[] {
  return readJson<PlayHistoryEntry[]>('history', []);
}

export function recordPlayHistory(entry: PlayHistoryEntry): void {
  const history = readHistory();
  const id = history.reduce((max, h) => Math.max(max, h.id ?? 0), 0) + 1;
  history.push({
    ...entry,
    id,
    album: entry.album || 'Single',
    coverUrl: entry.coverUrl || '',
    bpm: entry.bpm || 120,
    camelotKey: entry.camelotKey || '8A',
    secondsPlayed: Math.max(5, entry.secondsPlayed || 30),
    playedAt: entry.playedAt || new Date().toISOString(),
  });
  writeJson('history', history.slice(-HISTORY_LIMIT));
}

export function listRecentPlayHistory(limit = 40): PlayHistoryEntry[] {
  const safeLimit = Math.max(1, Math.min(200, limit));
  return [...readHistory()]
    .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
    .slice(0, safeLimit);
}

export function listPlayHistorySince(sinceIso: string): PlayHistoryEntry[] {
  return readHistory()
    .filter((h) => h.playedAt >= sinceIso)
    .sort((a, b) => b.playedAt.localeCompare(a.playedAt));
}

export function clearPlayHistory(): number {
  const count = readHistory().length;
  writeJson('history', []);
  return count;
}

export function computeWrappedStats(days?: number): WrappedStats {
  const cutoff = days && days > 0 ? Date.now() - days * 86_400_000 : null;
  const rows = [...readHistory()]
    .filter((r) => {
      if (!cutoff) return true;
      const ms = Date.parse(r.playedAt);
      return Number.isFinite(ms) && ms >= cutoff;
    })
    .sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  let totalSeconds = 0;
  let bpmSum = 0;
  const artistSet = new Set<string>();
  const trackMap = new Map<
    string,
    { trackId: string; title: string; artist: string; coverUrl: string; plays: number; seconds: number }
  >();
  const artistMap = new Map<string, { artist: string; coverUrl: string; plays: number; seconds: number }>();
  const hourlyHeatmap = Array.from({ length: 24 }, () => 0);
  const camelotDistribution: Record<string, number> = {};
  const bpmCounters: Record<string, number> = {
    '< 100 Chill': 0,
    '100–118 Groove': 0,
    '119–128 House': 0,
    '129–140 Techno/Trance': 0,
    '140+ High Energy': 0,
  };

  for (const r of rows) {
    totalSeconds += r.secondsPlayed;
    bpmSum += r.bpm || 120;
    artistSet.add(r.artist);

    const tPrev = trackMap.get(r.trackId) ?? {
      trackId: r.trackId,
      title: r.title,
      artist: r.artist,
      coverUrl: r.coverUrl,
      plays: 0,
      seconds: 0,
    };
    tPrev.plays += 1;
    tPrev.seconds += r.secondsPlayed;
    trackMap.set(r.trackId, tPrev);

    const aPrev = artistMap.get(r.artist) ?? {
      artist: r.artist,
      coverUrl: r.coverUrl,
      plays: 0,
      seconds: 0,
    };
    aPrev.plays += 1;
    aPrev.seconds += r.secondsPlayed;
    artistMap.set(r.artist, aPrev);

    const hr = new Date(r.playedAt).getHours();
    if (hr >= 0 && hr < 24) hourlyHeatmap[hr] = (hourlyHeatmap[hr] ?? 0) + 1;
    camelotDistribution[r.camelotKey] = (camelotDistribution[r.camelotKey] ?? 0) + 1;

    const b = r.bpm || 120;
    if (b < 100) bpmCounters['< 100 Chill']!++;
    else if (b <= 118) bpmCounters['100–118 Groove']!++;
    else if (b <= 128) bpmCounters['119–128 House']!++;
    else if (b <= 140) bpmCounters['129–140 Techno/Trance']!++;
    else bpmCounters['140+ High Energy']!++;
  }

  let signatureKey: CamelotKey = '8A';
  let maxKeyCount = -1;
  for (const [k, v] of Object.entries(camelotDistribution)) {
    if (v > maxKeyCount) {
      maxKeyCount = v;
      signatureKey = k as CamelotKey;
    }
  }

  return {
    totalMinutes: Math.round((totalSeconds / 60) * 10) / 10,
    totalPlays: rows.length,
    uniqueArtists: artistSet.size,
    topTracks: [...trackMap.values()]
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 8)
      .map((t) => ({
        trackId: t.trackId,
        title: t.title,
        artist: t.artist,
        coverUrl: t.coverUrl,
        plays: t.plays,
        minutes: Math.round((t.seconds / 60) * 10) / 10,
      })),
    topArtists: [...artistMap.values()]
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, 6)
      .map((a) => ({
        artist: a.artist,
        coverUrl: a.coverUrl,
        plays: a.plays,
        minutes: Math.round((a.seconds / 60) * 10) / 10,
      })),
    hourlyHeatmap,
    camelotDistribution,
    bpmBuckets: Object.entries(bpmCounters).map(([label, count]) => ({ label, count })),
    averageBpm: rows.length > 0 ? Math.round(bpmSum / rows.length) : 124,
    signatureKey,
  };
}

// ---------- Analyses ----------

type AnalysisMap = Record<string, TrackAnalysis>;

export function getCachedAnalysis(id: string): TrackAnalysis | null {
  return readJson<AnalysisMap>('analyses', {})[id] ?? null;
}

export function saveCachedAnalysis(analysis: TrackAnalysis): void {
  const map = readJson<AnalysisMap>('analyses', {});
  map[analysis.id] = analysis;
  writeJson('analyses', map);
}

export function propagateRealAnalysisToPlaylists(streamId: string, analysis: TrackAnalysis): void {
  const playlists = listPlaylists();
  let changed = false;
  const next = playlists.map((pl) => {
    let plChanged = false;
    const tracks = pl.tracks.map((t) => {
      const stripped = t.streamId.replace(/^(ytm:|yt:|sp:)/, '');
      if (t.streamId !== streamId && stripped !== streamId) return t;
      plChanged = true;
      return {
        ...t,
        bpm: analysis.bpm,
        camelotKey: analysis.camelotKey,
        beatOffset: analysis.beatOffset,
        cueIn: analysis.cueIn,
        cueOut: analysis.cueOut,
        realEnd: analysis.realEnd,
        bpmConfidence: analysis.bpmConfidence,
        energy: analysis.energy,
        analyzed: true,
      };
    });
    if (!plChanged) return pl;
    changed = true;
    return { ...pl, tracks };
  });
  if (changed) persistPlaylists(next);
}

// ---------- Lyrics cache & custom lyrics ----------

type LyricsMap = Record<string, LyricsPayload>;

export function getCachedLyrics(trackId: string): LyricsPayload | null {
  return readJson<LyricsMap>('lyrics', {})[trackId] ?? null;
}

export function saveCachedLyrics(payload: LyricsPayload): void {
  const map = readJson<LyricsMap>('lyrics', {});
  map[payload.trackId] = payload;
  writeJson('lyrics', map);
}

export function deleteCachedLyrics(trackId: string): void {
  const map = readJson<LyricsMap>('lyrics', {});
  delete map[trackId];
  writeJson('lyrics', map);
}

// ---------- Stream mappings ----------

type MappingMap = Record<string, { streamId: string; confidence: number }>;

export function getStreamMapping(trackKey: string): { streamId: string; confidence: number } | null {
  return readJson<MappingMap>('mappings', {})[trackKey] ?? null;
}

export function saveStreamMapping(trackKey: string, streamId: string, confidence = 100): void {
  const map = readJson<MappingMap>('mappings', {});
  map[trackKey] = { streamId, confidence };
  writeJson('mappings', map);
}

// ---------- Backup / restore ----------

export function exportFullLibraryBackup(appVersion: string): LibraryBackupPayload {
  const lyrics = readJson<LyricsMap>('lyrics', {});
  const customLyrics: LyricsPayload[] = [];
  for (const [trackId, payload] of Object.entries(lyrics)) {
    if (trackId.startsWith('custom-lrc:') && payload && Array.isArray(payload.lines)) {
      customLyrics.push({ ...payload, trackId: trackId.replace(/^custom-lrc:/, 'custom:') });
    }
  }
  const mappings = readJson<MappingMap>('mappings', {});
  return {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    appVersion,
    playlists: listPlaylists(),
    favorites: listFavoriteTracks(),
    customLyrics,
    streamMappings: Object.entries(mappings).map(([trackKey, m]) => ({
      trackKey,
      streamId: m.streamId,
      confidence: m.confidence,
    })),
  };
}

export function importFullLibraryBackup(payload: LibraryBackupPayload): {
  importedPlaylists: number;
  importedFavorites: number;
  importedLyrics: number;
  importedMappings: number;
} {
  let importedPlaylists = 0;
  let importedFavorites = 0;
  let importedLyrics = 0;
  let importedMappings = 0;

  if (Array.isArray(payload.playlists)) {
    for (const pl of payload.playlists) {
      if (pl && typeof pl.id === 'string' && typeof pl.name === 'string') {
        upsertPlaylist(pl);
        importedPlaylists++;
      }
    }
  }
  if (Array.isArray(payload.favorites)) {
    const current = listFavoriteTracks();
    for (const tr of payload.favorites) {
      if (tr && typeof tr.id === 'string' && typeof tr.title === 'string') {
        const idx = current.findIndex((f) => f.id === tr.id);
        if (idx >= 0) current[idx] = tr;
        else current.push(tr);
        importedFavorites++;
      }
    }
    writeJson('favorites', current);
  }
  if (Array.isArray(payload.customLyrics)) {
    for (const item of payload.customLyrics) {
      if (
        item &&
        typeof item.trackId === 'string' &&
        item.trackId.startsWith('custom:') &&
        Array.isArray(item.lines)
      ) {
        const key = `custom-lrc:${item.trackId.slice('custom:'.length)}`;
        saveCachedLyrics({ ...item, trackId: key });
        importedLyrics++;
      }
    }
  }
  if (Array.isArray(payload.streamMappings)) {
    for (const m of payload.streamMappings) {
      if (m && typeof m.trackKey === 'string' && m.trackKey.trim() && typeof m.streamId === 'string' && m.streamId.trim()) {
        saveStreamMapping(m.trackKey.trim(), m.streamId.trim(), Number.isFinite(m.confidence) ? m.confidence : 100);
        importedMappings++;
      }
    }
  }
  return { importedPlaylists, importedFavorites, importedLyrics, importedMappings };
}
