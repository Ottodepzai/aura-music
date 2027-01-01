import fs from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPresetTransition,
  getHarmonicCompatibility,
  isSamePlaylistTrack,
  type CamelotKey,
  type LibraryBackupPayload,
  type LyricsPayload,
  type PlayHistoryEntry,
  type Playlist,
  type SponsorSegment,
  type Track,
  type TrackAnalysis,
  type TransitionConfig,
  type WrappedStats,
} from '@auramix/shared';
import { buildDemoTrackObject, DEMO_TRACKS } from '../services/demoAudio.js';
import { openUniversalSqlite, type UniversalSqliteDb } from './sqliteDriver.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const AURAMIX_DATA_DIR = process.env.AURAMIX_DATA_DIR
  ? path.resolve(process.env.AURAMIX_DATA_DIR)
  : path.resolve(__dirname, '../../data');
const dataDir = AURAMIX_DATA_DIR;
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const legacyDb = openUniversalSqlite(path.join(dataDir, 'auramix.db'));
const accountDb = new AsyncLocalStorage<UniversalSqliteDb>();
const profiles = new Map<string, UniversalSqliteDb>();
const currentDb = () => accountDb.getStore() ?? legacyDb;
const db: Omit<UniversalSqliteDb, 'close'> = {
  prepare: (sql) => currentDb().prepare(sql),
  exec: (sql) => currentDb().exec(sql),
  pragma: (sql, opts) => currentDb().pragma(sql, opts),
  transaction: (fn) => (...args) => currentDb().transaction(fn)(...args),
};

export function withAccountDatabase<T>(id: string, fn: () => T): T {
  if (id === 'legacy') return accountDb.run(legacyDb, fn);
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid account id');
  let profile = profiles.get(id);
  if (!profile) {
    const dir = path.join(dataDir, 'profiles', id);
    fs.mkdirSync(dir, { recursive: true });
    profile = openUniversalSqlite(path.join(dir, 'auramix.db'));
    try {
      accountDb.run(profile, () => {
        initializeDatabase();
        seedInitialDataIfNeeded();
      });
    } catch (error) {
      profile.close();
      throw error;
    }
    profiles.set(id, profile);
  }
  return accountDb.run(profile, fn);
}

function initializeDatabase(): void {
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS playlists (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    cover_url TEXT NOT NULL DEFAULT '',
    mix_mode INTEGER NOT NULL DEFAULT 1,
    source_type TEXT NOT NULL DEFAULT 'user',
    source_url TEXT,
    last_synced_at TEXT,
    tracks_json TEXT NOT NULL DEFAULT '[]',
    transitions_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS analysis_cache (
    id TEXT PRIMARY KEY,
    bpm REAL NOT NULL,
    camelot_key TEXT NOT NULL,
    beat_offset REAL NOT NULL,
    duration REAL NOT NULL,
    cue_in REAL NOT NULL DEFAULT 0,
    cue_out REAL NOT NULL DEFAULT 0,
    bpm_confidence REAL NOT NULL DEFAULT 0.5,
    energy REAL NOT NULL DEFAULT 0.55,
    analyzed INTEGER NOT NULL DEFAULT 0,
    peaks_json TEXT NOT NULL,
    outro_peaks_json TEXT NOT NULL,
    intro_peaks_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS lyrics_cache (
    track_id TEXT PRIMARY KEY,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS stream_mappings (
    track_key TEXT PRIMARY KEY,
    stream_id TEXT NOT NULL,
    confidence REAL NOT NULL DEFAULT 100,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS artwork_cache (
    cache_key TEXT PRIMARY KEY,
    square_url TEXT NOT NULL,
    provider TEXT NOT NULL,
    album_name TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS play_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    track_id TEXT NOT NULL,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    album TEXT NOT NULL,
    cover_url TEXT NOT NULL,
    bpm REAL NOT NULL,
    camelot_key TEXT NOT NULL,
    seconds_played REAL NOT NULL,
    played_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS favorites (
    track_id TEXT PRIMARY KEY,
    stream_id TEXT NOT NULL,
    track_json TEXT NOT NULL,
    liked_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sponsorblock_cache (
    video_id TEXT PRIMARY KEY,
    segments_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tiktok_sources (
    tt_id TEXT PRIMARY KEY,
    source_url TEXT NOT NULL,
    title TEXT NOT NULL,
    artist TEXT NOT NULL,
    cover_url TEXT NOT NULL,
    duration REAL NOT NULL DEFAULT 30,
    updated_at TEXT NOT NULL
  );
`);

// Safe non-destructive schema migration for existing auramix.db files
for (const alterSql of [
  'ALTER TABLE analysis_cache ADD COLUMN cue_in REAL NOT NULL DEFAULT 0',
  'ALTER TABLE analysis_cache ADD COLUMN cue_out REAL NOT NULL DEFAULT 0',
  'ALTER TABLE analysis_cache ADD COLUMN real_end REAL NOT NULL DEFAULT 0',
  'ALTER TABLE analysis_cache ADD COLUMN bpm_confidence REAL NOT NULL DEFAULT 0.5',
  'ALTER TABLE analysis_cache ADD COLUMN energy REAL NOT NULL DEFAULT 0.55',
  'ALTER TABLE analysis_cache ADD COLUMN analyzed INTEGER NOT NULL DEFAULT 0',
]) {
  try {
    db.exec(alterSql);
  } catch {
    // column already exists
  }
}

// One-time v2 outro-scanner migration: purge legacy -48 dBFS cue_out cache so tracks re-compute
// exact musical fade sweet spots (never waiting for dead silence / YouTube end-cards!)
const currentDbVer = (db.pragma('user_version', { simple: true }) as number) || 0;
if (currentDbVer < 2) {
  const migrateV2 = db.transaction(() => {
    db.exec('DELETE FROM analysis_cache');
    const rows = db.prepare('SELECT id, tracks_json FROM playlists').all() as Array<{
      id: string;
      tracks_json: string;
    }>;
    const upd = db.prepare('UPDATE playlists SET tracks_json = ? WHERE id = ?');
    for (const r of rows) {
      try {
        const parsed = JSON.parse(r.tracks_json) as Track[];
        const cleaned = parsed.map((t) =>
          t.source === 'demo'
            ? t
            : {
                ...t,
                analyzed: false,
                cueOut: undefined,
                realEnd: undefined,
              }
        );
        upd.run(JSON.stringify(cleaned), r.id);
      } catch {
        // ignore
      }
    }
    db.pragma('user_version = 2');
  });
  migrateV2();
}
}

function seedInitialDataIfNeeded() {
  const countRow = db.prepare('SELECT COUNT(*) as count FROM playlists').get() as { count: number };
  if (countRow.count > 0) return;

  const starterTracks: Track[] = DEMO_TRACKS.map((spec, idx) => buildDemoTrackObject(spec, idx));

  const mainId = 'pl-midnight-melodic';
  const transitions: Record<string, TransitionConfig> = {};
  const presets: Array<'Auto' | 'Blend' | 'Rise' | 'Fade'> = ['Blend', 'Auto', 'Rise', 'Fade'];

  for (let i = 0; i < starterTracks.length - 1; i++) {
    const a = starterTracks[i]!;
    const b = starterTracks[i + 1]!;
    const preset = presets[i % presets.length]!;
    transitions[`${a.id}->${b.id}`] = createPresetTransition(mainId, a, b, preset);
  }

  const starterPlaylists: Playlist[] = [
    {
      id: mainId,
      name: 'Midnight Melodic Club Set',
      description: 'Harmonic Camelot-locked continuous DJ mix • Beatmatched & Bass-Swapped',
      coverUrl: starterTracks[0]!.coverUrl,
      mixMode: true,
      sourceType: 'starter',
      tracks: starterTracks.slice(0, 4),
      transitions,
    },
    {
      id: 'pl-afterhours-focus',
      name: 'Kyoto Rain & Late Night Focus',
      description: 'Lo-fi textures, deep house grooves & ambient synthscapes',
      coverUrl: starterTracks[4]!.coverUrl,
      mixMode: true,
      sourceType: 'starter',
      tracks: [starterTracks[4]!, starterTracks[0]!, starterTracks[1]!],
      transitions: {},
    },
  ];

  for (const pl of starterPlaylists) {
    upsertPlaylist(pl);
  }

}

export function listPlaylists(): Playlist[] {
  const rows = db.prepare('SELECT * FROM playlists ORDER BY updated_at DESC').all() as Array<{
    id: string;
    name: string;
    description: string;
    cover_url: string;
    mix_mode: number;
    source_type: Playlist['sourceType'];
    source_url: string | null;
    last_synced_at: string | null;
    tracks_json: string;
    transitions_json: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    coverUrl: r.cover_url,
    mixMode: Boolean(r.mix_mode),
    sourceType: r.source_type,
    sourceUrl: r.source_url ?? undefined,
    lastSyncedAt: r.last_synced_at ?? undefined,
    tracks: JSON.parse(r.tracks_json) as Track[],
    transitions: JSON.parse(r.transitions_json) as Record<string, TransitionConfig>,
  }));
}

export function getPlaylistById(id: string): Playlist | null {
  const r = db.prepare('SELECT * FROM playlists WHERE id = ?').get(id) as
    | {
        id: string;
        name: string;
        description: string;
        cover_url: string;
        mix_mode: number;
        source_type: Playlist['sourceType'];
        source_url: string | null;
        last_synced_at: string | null;
        tracks_json: string;
        transitions_json: string;
      }
    | undefined;
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    coverUrl: r.cover_url,
    mixMode: Boolean(r.mix_mode),
    sourceType: r.source_type,
    sourceUrl: r.source_url ?? undefined,
    lastSyncedAt: r.last_synced_at ?? undefined,
    tracks: JSON.parse(r.tracks_json) as Track[],
    transitions: JSON.parse(r.transitions_json) as Record<string, TransitionConfig>,
  };
}

export function upsertPlaylist(playlist: Playlist): void {
  db.prepare(`
    INSERT INTO playlists (id, name, description, cover_url, mix_mode, source_type, source_url, last_synced_at, tracks_json, transitions_json, updated_at)
    VALUES (@id, @name, @description, @coverUrl, @mixMode, @sourceType, @sourceUrl, @lastSyncedAt, @tracksJson, @transitionsJson, @updatedAt)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      description = excluded.description,
      cover_url = excluded.cover_url,
      mix_mode = excluded.mix_mode,
      source_type = excluded.source_type,
      source_url = excluded.source_url,
      last_synced_at = excluded.last_synced_at,
      tracks_json = excluded.tracks_json,
      transitions_json = excluded.transitions_json,
      updated_at = excluded.updated_at
  `).run({
    id: playlist.id,
    name: playlist.name,
    description: playlist.description || '',
    coverUrl: playlist.coverUrl || '',
    mixMode: playlist.mixMode ? 1 : 0,
    sourceType: playlist.sourceType || 'user',
    sourceUrl: playlist.sourceUrl ?? null,
    lastSyncedAt: playlist.lastSyncedAt ?? null,
    tracksJson: JSON.stringify(playlist.tracks ?? []),
    transitionsJson: JSON.stringify(playlist.transitions ?? {}),
    updatedAt: new Date().toISOString(),
  });
}

export interface DeletePlaylistResult {
  deleted: boolean;
  deletedId: string;
  name: string;
  trackCount: number;
  /** Tracks of the deleted playlist that do not appear in ANY remaining playlist (safe to purge offline) */
  uniqueTrackIds: string[];
  uniqueStreamIds: string[];
  removedTransitions: number;
}

/**
 * Deletes a playlist, its track links and its transition configs atomically.
 * Computes which tracks were unique to this playlist so the client can purge offline audio.
 */
export const deletePlaylistById = db.transaction((id: string): DeletePlaylistResult => {
  const target = getPlaylistById(id);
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

  const others = listPlaylists().filter((p) => p.id !== id);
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

  const info = db.prepare('DELETE FROM playlists WHERE id = ?').run(id);

  return {
    deleted: info.changes > 0,
    deletedId: id,
    name: target.name,
    trackCount: target.tracks.length,
    uniqueTrackIds: uniqueTracks.map((t) => t.id),
    uniqueStreamIds: [...new Set(uniqueTracks.map((t) => t.streamId).filter(Boolean))],
    removedTransitions: Object.keys(target.transitions ?? {}).length,
  };
});

export const renamePlaylistById = db.transaction(
  (id: string, name?: string, description?: string): Playlist | null => {
    const pl = getPlaylistById(id);
    if (!pl) return null;
    const nextName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 120) : pl.name;
    const nextDesc = typeof description === 'string' ? description.slice(0, 400) : pl.description;
    db.prepare('UPDATE playlists SET name = ?, description = ?, updated_at = ? WHERE id = ?').run(
      nextName,
      nextDesc,
      new Date().toISOString(),
      id
    );
    return getPlaylistById(id);
  }
);

export const saveTrackInPlaylist = db.transaction(
  (id: string, track: Track, newName?: string, duplicateId?: string): { playlist: Playlist; added: boolean } | null => {
    const playlist = getPlaylistById(id) ?? (newName ? {
      id,
      name: newName,
      description: '',
      coverUrl: '',
      mixMode: true,
      sourceType: 'user' as const,
      tracks: [],
      transitions: {},
    } : null);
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
);

/**
 * Removes a single track (by track id, or by numeric index) and prunes every transition
 * config that referenced it, re-deriving an Auto bridge for the newly adjacent pair.
 */
export const removeTrackFromPlaylist = db.transaction(
  (playlistId: string, trackIdOrIndex: string): Playlist | null => {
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

    // Newly adjacent pair gets a fresh Auto Alchemy bridge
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
);

/**
 * Startup hygiene:
 *  1. Purge analysis rows whose cue_out was computed from a truncated 512KB chunk
 *     (cue_out < duration*0.85 on tracks > 90s) -> they caused the 3:40-on-4:43 premature cut.
 *  2. Strip stale cueOut values from playlist track JSON.
 *  3. Re-derive stale 'Auto' transitions (and any Clash Risk pair still carrying center_bass_swap).
 */
export function sanitizeStaleTransitionData(): { purgedAnalysis: number; fixedTracks: number; fixedTransitions: number } {
  // Build expected track duration map from playlists so any analysis_cache entry computed from a
  // truncated 512KB chunk (e.g. duration=32.15s on a 281s song!) is detected & purged immediately!
  const expectedDurationById = new Map<string, number>();
  for (const pl of listPlaylists()) {
    for (const t of pl.tracks) {
      if (t.duration && t.duration > 30) {
        expectedDurationById.set(t.id, Math.max(expectedDurationById.get(t.id) ?? 0, t.duration));
        if (t.streamId) {
          expectedDurationById.set(
            t.streamId,
            Math.max(expectedDurationById.get(t.streamId) ?? 0, t.duration)
          );
        }
      }
    }
  }

  let purgedAnalysis = db
    .prepare('DELETE FROM analysis_cache WHERE duration > 90 AND cue_out > 0 AND cue_out < duration * 0.85')
    .run().changes;

  const allCachedRows = db
    .prepare('SELECT id, duration, cue_out FROM analysis_cache')
    .all() as Array<{ id: string; duration: number; cue_out: number }>;
  const delById = db.prepare('DELETE FROM analysis_cache WHERE id = ?');
  for (const row of allCachedRows) {
    const exp = expectedDurationById.get(row.id);
    if (exp && (row.duration < exp * 0.88 || row.cue_out < exp * 0.85)) {
      purgedAnalysis += delById.run(row.id).changes;
    }
  }

  let fixedTracks = 0;
  let fixedTransitions = 0;

  const tx = db.transaction(() => {
    for (const pl of listPlaylists()) {
      let changed = false;
      const tracks = pl.tracks.map((t) => {
        const dur = t.duration || 0;
        if (dur > 90 && typeof t.cueOut === 'number' && t.cueOut > 0 && t.cueOut < dur * 0.85) {
          changed = true;
          fixedTracks++;
          const { cueOut: _drop, ...rest } = t;
          return { ...rest, analyzed: false } as Track;
        }
        return t;
      });

      const transitions: Record<string, TransitionConfig> = { ...(pl.transitions ?? {}) };
      for (let i = 0; i < tracks.length - 1; i++) {
        const a = tracks[i]!;
        const b = tracks[i + 1]!;
        const key = `${a.id}->${b.id}`;
        const cfg = transitions[key];
        if (!cfg) continue;
        const clash = getHarmonicCompatibility(a.camelotKey, b.camelotKey).label === 'Clash Risk';
        const staleAuto = cfg.preset === 'Auto' && !cfg.recipe;
        const clashSwap = clash && cfg.eqMode === 'center_bass_swap';
        if (staleAuto || clashSwap) {
          transitions[key] = createPresetTransition(pl.id, a, b, clashSwap && cfg.preset !== 'Auto' ? 'Velvet Wash' : 'Auto');
          changed = true;
          fixedTransitions++;
        }
      }

      if (changed) upsertPlaylist({ ...pl, tracks, transitions });
    }
  });
  tx();

  return { purgedAnalysis, fixedTracks, fixedTransitions };
}

export function getCachedAnalysis(id: string): TrackAnalysis | null {
  const r = db.prepare('SELECT * FROM analysis_cache WHERE id = ?').get(id) as
    | {
        id: string;
        bpm: number;
        camelot_key: CamelotKey;
        beat_offset: number;
        duration: number;
        cue_in?: number;
        cue_out?: number;
        real_end?: number;
        bpm_confidence?: number;
        energy?: number;
        analyzed?: number;
        peaks_json: string;
        outro_peaks_json: string;
        intro_peaks_json: string;
      }
    | undefined;
  if (!r) return null;
  return {
    id: r.id,
    bpm: r.bpm,
    camelotKey: r.camelot_key,
    beatOffset: r.beat_offset,
    duration: r.duration,
    cueIn: r.cue_in ?? 0,
    cueOut: r.cue_out && r.cue_out > 0 ? r.cue_out : Math.max(0, r.duration - 6.5),
    realEnd: r.real_end && r.real_end > 0 ? r.real_end : undefined,
    bpmConfidence: r.bpm_confidence ?? 0.5,
    energy: r.energy ?? 0.55,
    analyzed: Boolean(r.analyzed),
    peaks: JSON.parse(r.peaks_json) as number[],
    outroPeaks: JSON.parse(r.outro_peaks_json) as number[],
    introPeaks: JSON.parse(r.intro_peaks_json) as number[],
  };
}

export function saveCachedAnalysis(analysis: TrackAnalysis): void {
  db.prepare(`
    INSERT INTO analysis_cache (
      id, bpm, camelot_key, beat_offset, duration,
      cue_in, cue_out, real_end, bpm_confidence, energy, analyzed,
      peaks_json, outro_peaks_json, intro_peaks_json, updated_at
    )
    VALUES (
      @id, @bpm, @camelotKey, @beatOffset, @duration,
      @cueIn, @cueOut, @realEnd, @bpmConfidence, @energy, @analyzed,
      @peaksJson, @outroPeaksJson, @introPeaksJson, @updatedAt
    )
    ON CONFLICT(id) DO UPDATE SET
      bpm = excluded.bpm,
      camelot_key = excluded.camelot_key,
      beat_offset = excluded.beat_offset,
      duration = excluded.duration,
      cue_in = excluded.cue_in,
      cue_out = excluded.cue_out,
      real_end = excluded.real_end,
      bpm_confidence = excluded.bpm_confidence,
      energy = excluded.energy,
      analyzed = excluded.analyzed,
      peaks_json = excluded.peaks_json,
      outro_peaks_json = excluded.outro_peaks_json,
      intro_peaks_json = excluded.intro_peaks_json,
      updated_at = excluded.updated_at
  `).run({
    id: analysis.id,
    bpm: analysis.bpm,
    camelotKey: analysis.camelotKey,
    beatOffset: analysis.beatOffset,
    duration: analysis.duration,
    cueIn: analysis.cueIn ?? 0,
    cueOut: analysis.cueOut ?? Math.max(0, analysis.duration - 6.5),
    realEnd: analysis.realEnd ?? analysis.duration,
    bpmConfidence: analysis.bpmConfidence ?? 0.5,
    energy: analysis.energy ?? 0.55,
    analyzed: analysis.analyzed ? 1 : 0,
    peaksJson: JSON.stringify(analysis.peaks),
    outroPeaksJson: JSON.stringify(analysis.outroPeaks),
    introPeaksJson: JSON.stringify(analysis.introPeaks),
    updatedAt: new Date().toISOString(),
  });
}

export function propagateRealAnalysisToPlaylists(streamId: string, analysis: TrackAnalysis): void {
  if (!analysis.analyzed) return;
  const all = listPlaylists();
  for (const pl of all) {
    let changed = false;
    const nextTracks = pl.tracks.map((t) => {
      if (t.streamId === streamId || t.id === streamId) {
        changed = true;
        return {
          ...t,
          bpm: analysis.bpm,
          camelotKey: analysis.camelotKey,
          cueIn: analysis.cueIn,
          cueOut: analysis.cueOut,
          realEnd: analysis.realEnd,
          bpmConfidence: analysis.bpmConfidence,
          energy: analysis.energy,
          analyzed: true,
        };
      }
      return t;
    });
    if (changed) {
      upsertPlaylist({ ...pl, tracks: nextTracks });
    }
  }
}

export function getCachedLyrics(trackId: string): LyricsPayload | null {
  const row = db.prepare('SELECT payload_json FROM lyrics_cache WHERE track_id = ?').get(trackId) as
    | { payload_json: string }
    | undefined;
  if (!row) return null;
  return JSON.parse(row.payload_json) as LyricsPayload;
}

export function saveCachedLyrics(payload: LyricsPayload): void {
  db.prepare(`
    INSERT INTO lyrics_cache (track_id, payload_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(track_id) DO UPDATE SET
      payload_json = excluded.payload_json,
      updated_at = excluded.updated_at
  `).run(payload.trackId, JSON.stringify(payload), new Date().toISOString());
}

export function deleteCachedLyrics(trackId: string): void {
  db.prepare('DELETE FROM lyrics_cache WHERE track_id = ?').run(trackId);
}

export function getStreamMapping(trackKey: string): { streamId: string; confidence: number } | null {
  const row = db
    .prepare('SELECT stream_id, confidence FROM stream_mappings WHERE track_key = ?')
    .get(trackKey) as { stream_id: string; confidence: number } | undefined;
  if (!row) return null;
  return { streamId: row.stream_id, confidence: row.confidence };
}

export const saveStreamMapping = db.transaction(
  (trackKey: string, streamId: string, confidence: number = 100): void => {
    const now = new Date().toISOString();
    const baseKey = trackKey.split('#')[0] ?? trackKey;

    db.prepare(`
      INSERT INTO stream_mappings (track_key, stream_id, confidence, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(track_key) DO UPDATE SET
        stream_id = excluded.stream_id,
        confidence = excluded.confidence,
        updated_at = excluded.updated_at
    `).run(baseKey, streamId, confidence, now);

    const matchesKey = (t: Track): boolean =>
      t.id === trackKey ||
      t.id === baseKey ||
      t.originalTrackId === trackKey ||
      t.originalTrackId === baseKey ||
      (t.id.split('#')[0] ?? t.id) === baseKey;

    // Persist swapped stream directly into stored playlists so restarts never revert to broken streams
    for (const pl of listPlaylists()) {
      let changed = false;
      const nextTracks = pl.tracks.map((t) => {
        if (!matchesKey(t)) return t;
        changed = true;
        return { ...t, streamId, matchConfidence: confidence };
      });
      if (changed) {
        upsertPlaylist({ ...pl, tracks: nextTracks });
      }
    }

    // Persist swapped stream into favorites if present
    const favRows = db
      .prepare('SELECT track_id, track_json FROM favorites')
      .all() as Array<{ track_id: string; track_json: string }>;
    const updateFavStmt = db.prepare(
      'UPDATE favorites SET stream_id = ?, track_json = ? WHERE track_id = ?'
    );
    for (const row of favRows) {
      try {
        const parsed = JSON.parse(row.track_json) as Track;
        if (matchesKey(parsed)) {
          const updatedTrack: Track = { ...parsed, streamId, matchConfidence: confidence };
          updateFavStmt.run(streamId, JSON.stringify(updatedTrack), row.track_id);
        }
      } catch {
        // ignore malformed row
      }
    }
  }
);

export interface CachedArtworkRecord {
  cacheKey: string;
  squareUrl: string;
  provider: string;
  albumName?: string;
}

export function getCachedArtwork(cacheKey: string): CachedArtworkRecord | null {
  const row = db
    .prepare('SELECT cache_key, square_url, provider, album_name FROM artwork_cache WHERE cache_key = ?')
    .get(cacheKey) as
    | { cache_key: string; square_url: string; provider: string; album_name: string | null }
    | undefined;
  if (!row) return null;
  return {
    cacheKey: row.cache_key,
    squareUrl: row.square_url,
    provider: row.provider,
    albumName: row.album_name ?? undefined,
  };
}

export function saveCachedArtwork(record: CachedArtworkRecord): void {
  db.prepare(`
    INSERT INTO artwork_cache (cache_key, square_url, provider, album_name, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      square_url = excluded.square_url,
      provider = excluded.provider,
      album_name = COALESCE(excluded.album_name, artwork_cache.album_name),
      updated_at = excluded.updated_at
  `).run(
    record.cacheKey,
    record.squareUrl,
    record.provider,
    record.albumName ?? null,
    new Date().toISOString()
  );
}

export function recordPlayHistory(entry: PlayHistoryEntry): void {
  db.prepare(`
    INSERT INTO play_history (track_id, title, artist, album, cover_url, bpm, camelot_key, seconds_played, played_at)
    VALUES (@trackId, @title, @artist, @album, @coverUrl, @bpm, @camelotKey, @secondsPlayed, @playedAt)
  `).run({
    trackId: entry.trackId,
    title: entry.title,
    artist: entry.artist,
    album: entry.album || 'Single',
    coverUrl: entry.coverUrl || '',
    bpm: entry.bpm || 120,
    camelotKey: entry.camelotKey || '8A',
    secondsPlayed: Math.max(5, entry.secondsPlayed || 30),
    playedAt: entry.playedAt || new Date().toISOString(),
  });
}

export function computeWrappedStats(days?: number): WrappedStats {
  const cutoff = days && days > 0 ? Date.now() - days * 86_400_000 : null;
  const allRows = db.prepare('SELECT * FROM play_history ORDER BY played_at DESC').all() as Array<{
    track_id: string;
    title: string;
    artist: string;
    album: string;
    cover_url: string;
    bpm: number;
    camelot_key: CamelotKey;
    seconds_played: number;
    played_at: string;
  }>;
  const rows = cutoff
    ? allRows.filter((r) => {
        const ms = Date.parse(r.played_at);
        return Number.isFinite(ms) && ms >= cutoff;
      })
    : allRows;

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
  const bpmCounters = {
    '< 100 Chill': 0,
    '100–118 Groove': 0,
    '119–128 House': 0,
    '129–140 Techno/Trance': 0,
    '140+ High Energy': 0,
  };

  for (const r of rows) {
    totalSeconds += r.seconds_played;
    bpmSum += r.bpm || 120;
    artistSet.add(r.artist);

    const tPrev = trackMap.get(r.track_id) ?? {
      trackId: r.track_id,
      title: r.title,
      artist: r.artist,
      coverUrl: r.cover_url,
      plays: 0,
      seconds: 0,
    };
    tPrev.plays += 1;
    tPrev.seconds += r.seconds_played;
    trackMap.set(r.track_id, tPrev);

    const aPrev = artistMap.get(r.artist) ?? {
      artist: r.artist,
      coverUrl: r.cover_url,
      plays: 0,
      seconds: 0,
    };
    aPrev.plays += 1;
    aPrev.seconds += r.seconds_played;
    artistMap.set(r.artist, aPrev);

    const hr = new Date(r.played_at).getHours();
    if (hr >= 0 && hr < 24) {
      hourlyHeatmap[hr] = (hourlyHeatmap[hr] ?? 0) + 1;
    }

    camelotDistribution[r.camelot_key] = (camelotDistribution[r.camelot_key] ?? 0) + 1;

    const b = r.bpm || 120;
    if (b < 100) bpmCounters['< 100 Chill']++;
    else if (b <= 118) bpmCounters['100–118 Groove']++;
    else if (b <= 128) bpmCounters['119–128 House']++;
    else if (b <= 140) bpmCounters['129–140 Techno/Trance']++;
    else bpmCounters['140+ High Energy']++;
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

export function listRecentPlayHistory(limit = 40): PlayHistoryEntry[] {
  const safeLimit = Math.max(1, Math.min(200, limit));
  const rows = db
    .prepare('SELECT * FROM play_history ORDER BY played_at DESC LIMIT ?')
    .all(safeLimit) as Array<{
    id: number;
    track_id: string;
    title: string;
    artist: string;
    album: string;
    cover_url: string;
    bpm: number;
    camelot_key: CamelotKey;
    seconds_played: number;
    played_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    trackId: r.track_id,
    title: r.title,
    artist: r.artist,
    album: r.album,
    coverUrl: r.cover_url,
    bpm: r.bpm,
    camelotKey: r.camelot_key,
    secondsPlayed: r.seconds_played,
    playedAt: r.played_at,
  }));
}

export function listPlayHistorySince(sinceIso: string): PlayHistoryEntry[] {
  const rows = db
    .prepare('SELECT * FROM play_history WHERE played_at >= ? ORDER BY played_at DESC')
    .all(sinceIso) as Array<{
    id: number;
    track_id: string;
    title: string;
    artist: string;
    album: string;
    cover_url: string;
    bpm: number;
    camelot_key: CamelotKey;
    seconds_played: number;
    played_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    trackId: r.track_id,
    title: r.title,
    artist: r.artist,
    album: r.album,
    coverUrl: r.cover_url,
    bpm: r.bpm,
    camelotKey: r.camelot_key,
    secondsPlayed: r.seconds_played,
    playedAt: r.played_at,
  }));
}

export function clearPlayHistory(): number {
  return db.prepare('DELETE FROM play_history').run().changes;
}

export function listFavoriteTracks(): Track[] {
  const rows = db
    .prepare('SELECT track_json, liked_at FROM favorites ORDER BY liked_at DESC')
    .all() as Array<{ track_json: string; liked_at: string }>;
  const tracks: Track[] = [];
  for (const r of rows) {
    try {
      const parsed = JSON.parse(r.track_json) as Track;
      if (parsed?.id) tracks.push(parsed);
    } catch {
      // ignore corrupted row
    }
  }
  return tracks;
}

export const toggleFavoriteTrack = db.transaction(
  (track: Track): { liked: boolean; favorites: Track[] } => {
    const existing = db
      .prepare("SELECT track_id FROM favorites WHERE track_id = ? OR (stream_id != '' AND stream_id = ?)")
      .get(track.id, track.streamId || '') as { track_id: string } | undefined;

    if (existing) {
      db.prepare('DELETE FROM favorites WHERE track_id = ?').run(existing.track_id);
      return { liked: false, favorites: listFavoriteTracks() };
    }

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO favorites (track_id, stream_id, track_json, liked_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(track_id) DO UPDATE SET
         stream_id = excluded.stream_id,
         track_json = excluded.track_json,
         liked_at = excluded.liked_at`
    ).run(track.id, track.streamId || '', JSON.stringify({ ...track, addedAt: now }), now);

    return { liked: true, favorites: listFavoriteTracks() };
  }
);

export function getCachedSponsorSegments(
  videoId: string,
  maxAgeMs = 1000 * 60 * 60 * 24 * 7
): SponsorSegment[] | null {
  const row = db
    .prepare('SELECT segments_json, updated_at FROM sponsorblock_cache WHERE video_id = ?')
    .get(videoId) as { segments_json: string; updated_at: string } | undefined;
  if (!row) return null;
  const age = Date.now() - new Date(row.updated_at).getTime();
  if (Number.isFinite(age) && age > maxAgeMs) return null;
  try {
    return JSON.parse(row.segments_json) as SponsorSegment[];
  } catch {
    return null;
  }
}

export function saveCachedSponsorSegments(videoId: string, segments: SponsorSegment[]): void {
  db.prepare(
    `INSERT INTO sponsorblock_cache (video_id, segments_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(video_id) DO UPDATE SET
       segments_json = excluded.segments_json,
       updated_at = excluded.updated_at`
  ).run(videoId, JSON.stringify(segments), new Date().toISOString());
}

export interface TikTokSourceRecord {
  ttId: string;
  sourceUrl: string;
  title: string;
  artist: string;
  coverUrl: string;
  duration: number;
}

export function saveTikTokSource(rec: TikTokSourceRecord): void {
  db.prepare(
    `INSERT INTO tiktok_sources (tt_id, source_url, title, artist, cover_url, duration, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(tt_id) DO UPDATE SET
       source_url = excluded.source_url,
       title = excluded.title,
       artist = excluded.artist,
       cover_url = excluded.cover_url,
       duration = excluded.duration,
       updated_at = excluded.updated_at`
  ).run(
    rec.ttId,
    rec.sourceUrl,
    rec.title,
    rec.artist,
    rec.coverUrl,
    rec.duration || 30,
    new Date().toISOString()
  );
}

export function getTikTokSource(ttId: string): TikTokSourceRecord | null {
  const clean = ttId.replace(/^(tiktok:|tt:|tt_)/, '').trim();
  const row = db
    .prepare('SELECT tt_id, source_url, title, artist, cover_url, duration FROM tiktok_sources WHERE tt_id = ?')
    .get(clean) as
    | {
        tt_id: string;
        source_url: string;
        title: string;
        artist: string;
        cover_url: string;
        duration: number;
      }
    | undefined;
  if (!row) return null;
  return {
    ttId: row.tt_id,
    sourceUrl: row.source_url,
    title: row.title,
    artist: row.artist,
    coverUrl: row.cover_url,
    duration: row.duration,
  };
}

export function exportFullLibraryBackup(appVersion = '1.0.0'): LibraryBackupPayload {
  const customLyricRows = db
    .prepare("SELECT track_id, payload_json FROM lyrics_cache WHERE track_id LIKE 'custom:%'")
    .all() as Array<{ track_id: string; payload_json: string }>;
  const customLyrics: LyricsPayload[] = [];
  for (const row of customLyricRows) {
    try {
      const parsed = JSON.parse(row.payload_json) as LyricsPayload;
      if (parsed && Array.isArray(parsed.lines)) {
        customLyrics.push({ ...parsed, trackId: row.track_id });
      }
    } catch {
      // ignore malformed row
    }
  }

  const mappingRows = db
    .prepare('SELECT track_key, stream_id, confidence FROM stream_mappings')
    .all() as Array<{ track_key: string; stream_id: string; confidence: number }>;
  const streamMappings = mappingRows.map((r) => ({
    trackKey: r.track_key,
    streamId: r.stream_id,
    confidence: r.confidence,
  }));

  return {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    appVersion,
    playlists: listPlaylists(),
    favorites: listFavoriteTracks(),
    customLyrics,
    streamMappings,
  };
}

export const importFullLibraryBackup = db.transaction(
  (
    payload: LibraryBackupPayload
  ): {
    importedPlaylists: number;
    importedFavorites: number;
    importedLyrics: number;
    importedMappings: number;
  } => {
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
      const stmt = db.prepare(
        `INSERT INTO favorites (track_id, stream_id, track_json, liked_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(track_id) DO UPDATE SET
           stream_id = excluded.stream_id,
           track_json = excluded.track_json`
      );
      for (const tr of payload.favorites) {
        if (tr && typeof tr.id === 'string' && typeof tr.title === 'string') {
          stmt.run(
            tr.id,
            tr.streamId || '',
            JSON.stringify(tr),
            tr.addedAt || new Date().toISOString()
          );
          importedFavorites++;
        }
      }
    }

    if (Array.isArray(payload.customLyrics)) {
      const now = new Date().toISOString();
      const lrcStmt = db.prepare(
        `INSERT INTO lyrics_cache (track_id, payload_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(track_id) DO UPDATE SET
           payload_json = excluded.payload_json,
           updated_at = excluded.updated_at`
      );
      for (const item of payload.customLyrics) {
        if (
          item &&
          typeof item.trackId === 'string' &&
          item.trackId.startsWith('custom:') &&
          item.trackId.length <= 200 &&
          Array.isArray(item.lines)
        ) {
          lrcStmt.run(item.trackId, JSON.stringify(item), now);
          importedLyrics++;
        }
      }
    }

    if (Array.isArray(payload.streamMappings)) {
      const now = new Date().toISOString();
      const mapStmt = db.prepare(
        `INSERT INTO stream_mappings (track_key, stream_id, confidence, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(track_key) DO UPDATE SET
           stream_id = excluded.stream_id,
           confidence = excluded.confidence,
           updated_at = excluded.updated_at`
      );
      for (const m of payload.streamMappings) {
        if (
          m &&
          typeof m.trackKey === 'string' &&
          m.trackKey.trim() &&
          typeof m.streamId === 'string' &&
          m.streamId.trim()
        ) {
          mapStmt.run(
            m.trackKey.trim(),
            m.streamId.trim(),
            Number.isFinite(m.confidence) ? m.confidence : 100,
            now
          );
          importedMappings++;
        }
      }
    }

    return { importedPlaylists, importedFavorites, importedLyrics, importedMappings };
  }
);

initializeDatabase();
seedInitialDataIfNeeded();

try {
  const report = sanitizeStaleTransitionData();
  if (report.purgedAnalysis || report.fixedTracks || report.fixedTransitions) {
    console.log(
      `[sqlite] Sanitized stale data: ${report.purgedAnalysis} truncated analyses purged, ${report.fixedTracks} stale cueOut reset, ${report.fixedTransitions} transitions re-derived`
    );
  }
} catch (err) {
  console.warn('[sqlite] sanitizeStaleTransitionData failed:', err);
}
