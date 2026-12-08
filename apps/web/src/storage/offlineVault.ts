import type { LyricsPayload, Track, TrackAnalysis } from '@auramix/shared';
import { openDB, type IDBPDatabase } from 'idb';

interface VaultTrackRecord {
  id: string;
  track: Track;
  coverBlob?: Blob;
  lyrics?: LyricsPayload;
  analysis?: TrackAnalysis;
  byteSize: number;
  savedAt: string;
  storedInOpfs: boolean;
  audioBlobFallback?: Blob;
}

interface AuraVaultSchema {
  tracks: {
    key: string;
    value: VaultTrackRecord;
  };
  playlists: {
    key: string;
    value: { id: string; savedAt: string };
  };
}

let dbPromise: Promise<IDBPDatabase<AuraVaultSchema>> | null = null;
const activeObjectUrls = new Map<string, string>();

function getVaultDb(): Promise<IDBPDatabase<AuraVaultSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<AuraVaultSchema>('auramix-offline-vault-v1', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('tracks')) {
          db.createObjectStore('tracks', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('playlists')) {
          db.createObjectStore('playlists', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

function opfsFileName(id: string): string {
  return `track_${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.bin`;
}

async function writeOpfsAudio(id: string, blob: Blob): Promise<boolean> {
  try {
    if (!navigator.storage?.getDirectory) return false;
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(opfsFileName(id), { create: true });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

async function readOpfsAudio(id: string): Promise<Blob | null> {
  try {
    if (!navigator.storage?.getDirectory) return null;
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(opfsFileName(id));
    return await handle.getFile();
  } catch {
    return null;
  }
}

async function deleteOpfsAudio(id: string): Promise<void> {
  try {
    if (!navigator.storage?.getDirectory) return;
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(opfsFileName(id));
  } catch {
    // ignore
  }
}

/**
 * Saves a track's complete offline bundle (audio stream + proxied cover + lyrics + waveform/BPM analysis)
 * into OPFS + IndexedDB for zero-network offline playback.
 */
export async function saveTrackToOfflineVault(track: Track): Promise<void> {
  const db = await getVaultDb();

  const [audioResp, coverResp, lyricsResp, analysisResp] = await Promise.all([
    fetch(
      `/api/stream/${encodeURIComponent(track.streamId || track.id)}?full=1&trackId=${encodeURIComponent(track.id)}&title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}&duration=${track.duration || 0}`
    ),
    fetch(track.coverUrl).catch(() => null),
    fetch(
      `/api/lyrics?id=${encodeURIComponent(track.streamId)}&title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}&duration=${track.duration}`
    ).catch(() => null),
    fetch(
      `/api/analyze/${encodeURIComponent(track.streamId)}?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}&bpm=${track.bpm}&key=${track.camelotKey}&duration=${track.duration}`
    ).catch(() => null),
  ]);

  if (!audioResp.ok && audioResp.status !== 206) {
    throw new Error(`Stream fetch failed (${audioResp.status})`);
  }

  const audioBlob = await audioResp.blob();
  const coverBlob = coverResp?.ok ? await coverResp.blob() : undefined;
  const lyrics = lyricsResp?.ok ? ((await lyricsResp.json()) as LyricsPayload) : undefined;
  const analysis = analysisResp?.ok ? ((await analysisResp.json()) as TrackAnalysis) : undefined;

  const storedInOpfs = await writeOpfsAudio(track.id, audioBlob);

  const record: VaultTrackRecord = {
    id: track.id,
    track: { ...track, isOffline: true },
    coverBlob,
    lyrics,
    analysis,
    byteSize: audioBlob.size + (coverBlob?.size ?? 0),
    savedAt: new Date().toISOString(),
    storedInOpfs,
    audioBlobFallback: storedInOpfs ? undefined : audioBlob,
  };

  await db.put('tracks', record);
}

export async function markPlaylistSavedOffline(playlistId: string): Promise<void> {
  const db = await getVaultDb();
  await db.put('playlists', { id: playlistId, savedAt: new Date().toISOString() });
}

export async function getOfflineAudioObjectUrl(track: Track): Promise<string | null> {
  const existingUrl = activeObjectUrls.get(track.id);
  if (existingUrl) return existingUrl;

  try {
    const db = await getVaultDb();
    const rec = await db.get('tracks', track.id);
    if (!rec) return null;

    const blob = rec.storedInOpfs
      ? await readOpfsAudio(track.id)
      : (rec.audioBlobFallback ?? null);
    if (!blob) return null;

    const url = URL.createObjectURL(blob);
    activeObjectUrls.set(track.id, url);
    return url;
  } catch {
    return null;
  }
}

export async function getOfflineLyricsIfSaved(trackId: string): Promise<LyricsPayload | null> {
  try {
    const db = await getVaultDb();
    const rec = await db.get('tracks', trackId);
    return rec?.lyrics ?? null;
  } catch {
    return null;
  }
}

export async function listOfflineVaultSummary(): Promise<{
  trackRecords: Array<{ id: string; track: Track; byteSize: number; savedAt: string; storedInOpfs: boolean }>;
  playlistIds: string[];
  quotaUsageBytes: number;
  quotaTotalBytes: number;
}> {
  const db = await getVaultDb();
  const allTracks = await db.getAll('tracks');
  const allPlaylists = await db.getAll('playlists');

  let quotaUsageBytes = allTracks.reduce((s, r) => s + (r.byteSize || 0), 0);
  let quotaTotalBytes = 1024 * 1024 * 1024 * 10;
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (est.usage) quotaUsageBytes = Math.max(quotaUsageBytes, est.usage);
      if (est.quota) quotaTotalBytes = est.quota;
    }
  } catch {
    // ignore
  }

  return {
    trackRecords: allTracks.map((r) => ({
      id: r.id,
      track: r.track,
      byteSize: r.byteSize,
      savedAt: r.savedAt,
      storedInOpfs: r.storedInOpfs,
    })),
    playlistIds: allPlaylists.map((p) => p.id),
    quotaUsageBytes,
    quotaTotalBytes,
  };
}

export async function removeTrackFromOfflineVault(trackId: string): Promise<void> {
  const url = activeObjectUrls.get(trackId);
  if (url) {
    URL.revokeObjectURL(url);
    activeObjectUrls.delete(trackId);
  }
  await deleteOpfsAudio(trackId);
  const db = await getVaultDb();
  await db.delete('tracks', trackId);
}

export async function clearEntireOfflineVault(): Promise<void> {
  const db = await getVaultDb();
  const all = await db.getAllKeys('tracks');
  for (const rawKey of all) {
    const id = String(rawKey);
    const url = activeObjectUrls.get(id);
    if (url) URL.revokeObjectURL(url);
    await deleteOpfsAudio(id);
  }
  activeObjectUrls.clear();
  await db.clear('tracks');
  await db.clear('playlists');
}
