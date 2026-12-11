import { buildMoodMix, type MoodChip, type Playlist, type Track } from '@auramix/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { saveTrackToOfflineVault } from '../storage/offlineVault';
import { MOOD_CHIP_LABELS, tx, type AppLanguage } from './i18n';

export function useMoodMix(mood: MoodChip | null, library: Track[], variation: number, language: AppLanguage) {
  const [catalog, setCatalog] = useState<Partial<Record<MoodChip, Track[]>>>({});
  const [saving, setSaving] = useState(false);
  const [savedKey, setSavedKey] = useState('');
  const draft = useRef<{ key: string; id: string } | undefined>(undefined);
  const savingRef = useRef(false);
  const catalogTracks = mood ? catalog[mood] : undefined;

  useEffect(() => {
    if (!mood || catalogTracks) return;
    const request = new AbortController();
    void fetch(`/api/trending/mood?mood=${encodeURIComponent(mood)}`, {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]),
    }).then(async (response) => {
      if (!response.ok) throw new Error('Mood catalog unavailable');
      const data = await response.json() as { tracks: Track[] };
      if (!request.signal.aborted) setCatalog((prev) => ({ ...prev, [mood]: data.tracks }));
    }).catch(() => {
      if (!request.signal.aborted) setCatalog((prev) => ({ ...prev, [mood]: [] }));
    });
    return () => request.abort();
  }, [mood, catalogTracks]);

  const mix = useMemo(() => mood
    ? buildMoodMix([...library, ...(catalogTracks ?? [])], mood, variation)
    : null, [mood, library, catalogTracks, variation]);
  const label = mood ? MOOD_CHIP_LABELS[mood]?.[language] ?? mood : '';
  const key = mix ? `${mood}:${mix.tracks.map((track) => track.id).join('|')}` : '';
  const saved = Boolean(key && savedKey === key);

  async function saveMix() {
    if (!mix || mix.tracks.length < 2 || saved || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    if (draft.current?.key !== key) draft.current = { key, id: `pl-mood-${crypto.randomUUID()}` };
    const playlist: Playlist = {
      id: draft.current.id,
      name: `${label} · ${mix.style}`,
      description: tx(language, `Playlist ${label} theo phong cách ${mix.style}`, `${label} playlist in the ${mix.style} style`),
      coverUrl: mix.tracks[0]?.coverUrl ?? '',
      mixMode: mix.harmonic,
      sourceType: 'user',
      tracks: mix.tracks.map(({ localObjectUrl: _localObjectUrl, ...track }) => track),
      transitions: {},
    };
    try {
      const localIds: string[] = [];
      for (const track of mix.tracks) {
        if (track.source !== 'local') continue;
        const id = track.originalTrackId || track.id;
        await saveTrackToOfflineVault({ ...track, id, originalTrackId: undefined });
        localIds.push(id);
      }
      const response = await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(playlist),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) throw new Error('Could not save mood playlist');
      useAuraStore.setState((state) => ({
        playlists: [playlist, ...state.playlists.filter((item) => item.id !== playlist.id)],
        offlineTrackIds: new Set([...state.offlineTrackIds, ...localIds]),
      }));
      setSavedKey(key);
      useAuraStore.getState().showToast(tx(language, `Đã lưu “${playlist.name}”`, `Saved “${playlist.name}”`));
    } catch {
      useAuraStore.getState().showToast(tx(language, 'Chưa lưu được playlist. Vui lòng thử lại.', 'Could not save the playlist. Try again.'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return { mix, label, loading: Boolean(mood && !catalogTracks), saveMix, saving, saved };
}
