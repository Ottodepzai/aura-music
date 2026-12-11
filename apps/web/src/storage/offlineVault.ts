import type { LyricsPayload, Track, TrackAnalysis } from '@auramix/shared';
import { openDB, type IDBPDatabase } from 'idb';
import { profileKey } from './profile';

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
  audioMime?: string;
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
    dbPromise = openDB<AuraVaultSchema>(profileKey('auramix-offline-vault-v1'), 1, {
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
  return profileKey(`track_${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.bin`);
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
const saving = new Map<string, Promise<void>>();
export function saveTrackToOfflineVault(track: Track): Promise<void> {
  const pending = saving.get(track.id);
  if (pending) return pending;
  const task = saveTrack(track).finally(() => saving.delete(track.id));
  saving.set(track.id, task);
  return task;
}

async function saveTrack(track: Track): Promise<void> {
  const db = await getVaultDb();

  if (await getSavedAudioBlob(track.id)) return;
  const params = new URLSearchParams({ title: track.title, artist: track.artist, duration: String(track.duration || 0) });
  const copyAudio = track.source === 'local' && track.originalTrackId
    ? await getSavedAudioBlob(track.originalTrackId) : null;
  if (track.source === 'local' && !track.localObjectUrl && !copyAudio) throw new Error('Local audio must be opened on this device');
  const audioUrl = track.source === 'local' ? track.localObjectUrl!
    : `/api/download/${encodeURIComponent(track.streamId || track.id)}?${params}`;
  const audio = copyAudio ? Promise.resolve(copyAudio) : fetch(audioUrl).then(response => {
    if (!response.ok) throw new Error(`Audio download failed (${response.status})`);
    return response.blob();
  });
  const [audioBlob, coverBlob, lyrics, analysis] = await Promise.all([
    audio,
    fetch(track.coverUrl).then(r => r.ok ? r.blob() : undefined).catch(() => undefined),
    track.source === 'local' ? Promise.resolve(undefined) : fetch(`/api/lyrics?id=${encodeURIComponent(track.streamId)}&${params}`)
      .then(r => r.ok ? r.json() as Promise<LyricsPayload> : undefined).catch(() => undefined),
    track.source === 'local' ? Promise.resolve(undefined) : fetch(`/api/analyze/${encodeURIComponent(track.streamId)}?${params}&bpm=${track.bpm}&key=${track.camelotKey}`)
      .then(r => r.ok ? r.json() as Promise<TrackAnalysis> : undefined).catch(() => undefined),
  ]);

  const storedInOpfs = await writeOpfsAudio(track.id, audioBlob);

  const record: VaultTrackRecord = {
    id: track.id,
    track: { ...track, localObjectUrl: undefined, isOffline: true },
    coverBlob,
    lyrics,
    analysis,
    byteSize: audioBlob.size + (coverBlob?.size ?? 0),
    savedAt: new Date().toISOString(),
    storedInOpfs,
    audioMime: audioBlob.type,
    audioBlobFallback: storedInOpfs ? undefined : audioBlob,
  };

  await db.put('tracks', record);
}

export async function markPlaylistSavedOffline(playlistId: string): Promise<void> {
  const db = await getVaultDb();
  await db.put('playlists', { id: playlistId, savedAt: new Date().toISOString() });
}

export async function getSavedAudioBlob(trackId: string): Promise<Blob | null> {
  const rec = await (await getVaultDb()).get('tracks', trackId);
  if (!rec) return null;
  const blob = rec.storedInOpfs ? await readOpfsAudio(trackId) : rec.audioBlobFallback;
  if (!blob) return null;
  if (rec.audioMime && rec.audioMime !== 'application/octet-stream') return blob.slice(0, blob.size, rec.audioMime);
  if (blob.type && blob.type !== 'application/octet-stream') return blob;
  // OPFS may report .bin files as generic bytes. Recognize the container in older vaults.
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const tag = String.fromCharCode(...head.subarray(0, 4));
  const mime = tag === 'RIFF' ? 'audio/wav' : tag === 'OggS' ? 'audio/ogg'
    : head[0] === 0x1a && head[1] === 0x45 ? 'audio/webm'
    : tag.startsWith('ID3') || head[0] === 0xff ? 'audio/mpeg' : 'audio/mp4';
  return blob.slice(0, blob.size, mime);
}

export async function getOfflineAudioObjectUrl(track: Track): Promise<string | null> {
  const existingUrl = activeObjectUrls.get(track.id);
  if (existingUrl) return existingUrl;
  try {
    const blob = await getSavedAudioBlob(track.id) ??
      (track.originalTrackId ? await getSavedAudioBlob(track.originalTrackId) : null);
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
