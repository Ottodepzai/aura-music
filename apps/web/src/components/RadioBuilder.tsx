import { craftSignatureMixSet, type Playlist, type Track } from '@auramix/shared';
import { AudioLines, Disc3, FastForward, ListPlus, Play, Radio, Save, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { useTrackSuggestions } from '../utils/useTrackSuggestions';
import { CamelotPill } from './CamelotPill';
import { SaveTrackButton } from './SaveTrackToPlaylist';

type Seed = { kind: 'artist' | 'genre'; label: string } | { kind: 'song'; label: string; artist: string; streamId: string };
const genres = ['V-Pop', 'Lo-fi', 'Deep House', 'R&B', 'K-Pop', 'Indie', 'Drum & Bass'];
const isYouTube = (track: Track) => /^[A-Za-z0-9_-]{11}$/.test(track.streamId) && track.source !== 'local';
const control = 'rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white hover:bg-white/10 disabled:opacity-45';

function makeRadioDraftId(): string {
  const uuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return `pl-radio-${uuid}`;
}

export function RadioBuilder() {
  const language = useAuraStore((s) => s.language);
  const current = useAuraStore((s) => s.currentTrack);
  const favorites = useAuraStore((s) => s.favorites);
  const t = (vi: string, en: string) => tx(language, vi, en);
  const [kind, setKind] = useState<Seed['kind']>('song');
  const [query, setQuery] = useState('');
  const [seeds, setSeeds] = useState<Seed[]>([]);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [resultName, setResultName] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'empty' | 'error'>('idle');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const draftId = useRef('');
  const suggestions = useTrackSuggestions(kind === 'song' && seeds.length < 6 ? query : '', 'ytm');
  const trackMatches = suggestions.tracks.filter(isYouTube);

  const favoriteSeedSuggestions = useMemo(
    () =>
      favorites
        .filter(
          (fav) =>
            isYouTube(fav) &&
            fav.streamId !== current?.streamId &&
            !seeds.some((s) => s.kind === 'song' && s.streamId === fav.streamId)
        )
        .slice(0, 3),
    [favorites, current?.streamId, seeds]
  );

  function addSeed(seed: Seed) {
    setSeeds((all) => all.length < 6 && !all.some((entry) => entry.kind === seed.kind &&
      (entry.kind === 'song' && seed.kind === 'song' ? entry.streamId === seed.streamId
        : entry.label.toLowerCase() === seed.label.toLowerCase())) ? [...all, seed] : all);
    setQuery('');
  }

  function addSong(track: Track) {
    addSeed({ kind: 'song', label: track.title.slice(0, 160), streamId: track.streamId, artist: track.artist.slice(0, 160) });
  }

  async function build() {
    if (!seeds.length || status === 'loading') return;
    setStatus('loading');
    try {
      const response = await fetch('/api/trending/radio/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seeds }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!response.ok) throw new Error('Could not build a radio');
      const data = await response.json() as { tracks: Track[] };
      setTracks(data.tracks);
      setResultName(seeds.map((seed) => seed.label).slice(0, 3).join(' · '));
      draftId.current = makeRadioDraftId();
      setSaved(false);
      setStatus(data.tracks.length ? 'idle' : 'empty');
    } catch {
      setTracks([]);
      setStatus('error');
    }
  }

  async function save() {
    if (!tracks[0] || saving || saved) return;
    const id = draftId.current || makeRadioDraftId();
    draftId.current = id;
    const crafted = craftSignatureMixSet(id, tracks, 'harmonic_silk_flow');
    const coverTrack = crafted.tracks[0] ?? tracks[0];
    const playlist: Playlist = {
      id,
      name: `Radio · ${resultName}`,
      description: t(
        'Được tạo bằng Tạo Radio và sắp xếp hòa âm DJ tự động',
        'Created with Radio Builder & auto-crafted with DJ harmonic transitions'
      ),
      coverUrl: coverTrack.coverUrl,
      mixMode: true,
      sourceType: 'user',
      tracks: crafted.tracks,
      transitions: crafted.transitions,
    };
    setSaving(true);
    try {
      const result = await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(playlist),
      });
      if (!result.ok) throw new Error('Could not save playlist');
      useAuraStore.setState((s) => ({
        playlists: [playlist, ...s.playlists.filter((p) => p.id !== playlist.id)],
      }));
      setSaved(true);
      useAuraStore.getState().showToast(
        t(
          `Đã lưu "${playlist.name}" kèm chuyển bài DJ hòa âm`,
          `Saved "${playlist.name}" with harmonic DJ transitions`
        )
      );
    } catch {
      useAuraStore.getState().showToast(t('Chưa lưu được playlist. Vui lòng thử lại.', 'Could not save the playlist. Try again.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="h-full overflow-auto rounded-2xl border border-white/[0.06] bg-[#0e0e12] px-4 pb-40 pt-4 text-white sm:px-7 sm:pt-7">
      <section className="mx-auto max-w-5xl">
        <header className="mb-6 flex items-center gap-3 rounded-3xl border border-teal-300/15 bg-gradient-to-r from-[#153031] to-[#171923] px-5 py-7 sm:px-7">
          <Radio className="size-10 shrink-0 text-teal-200" />
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{t('Tạo Radio', 'Radio Builder')}</h1>
            <p className="mt-1 text-sm text-zinc-300">{t('Kết hợp bài hát, nghệ sĩ và thể loại để tìm một set nhạc mới.', 'Combine tracks, artists and genres to discover a new set.')}</p>
          </div>
        </header>
        <fieldset disabled={status === 'loading' || saving} className="space-y-4 rounded-2xl border border-white/10 p-4 sm:p-5">
          <legend className="px-2 text-sm font-bold">{t('Chọn tối đa 6 nguồn gợi ý', 'Choose up to 6 seeds')}</legend>
          <form className="flex flex-wrap gap-2" onSubmit={(event) => {
            event.preventDefault();
            if (kind === 'song') {
              if (trackMatches[0]) addSong(trackMatches[0]);
            } else if (query.trim()) addSeed({ kind, label: query.trim() });
          }}>
            <select aria-label={t('Loại nguồn gợi ý', 'Seed type')} value={kind}
              onChange={(event) => { setKind(event.target.value as Seed['kind']); setQuery(''); }} className={control + ' bg-[#17171c]'}>
              <option value="song">{t('Bài hát', 'Song')}</option>
              <option value="artist">{t('Nghệ sĩ', 'Artist')}</option>
              <option value="genre">{t('Thể loại', 'Genre')}</option>
            </select>
            <input aria-label={t('Tên bài hát, nghệ sĩ hoặc thể loại', 'Track, artist or genre name')} value={query}
              onChange={(event) => setQuery(event.target.value)} maxLength={160}
              placeholder={kind === 'song' ? t('Tìm bài hát…', 'Find a song…') : t('Nhập tên…', 'Enter a name…')}
              className={control + ' min-w-32 flex-1 text-left'} />
            <button type="submit" className={control} disabled={seeds.length >= 6 || !query.trim() || (kind === 'song' && !trackMatches.length)}>
              {t('Thêm', 'Add')}
            </button>
          </form>
          {kind === 'song' && trackMatches.length > 0 && (
            <ul className="grid gap-1 sm:grid-cols-2">
              {trackMatches.map((track) => (
                <li key={track.streamId}>
                  <button type="button" onClick={() => addSong(track)} className="block w-full truncate rounded-lg px-3 py-2 text-left text-sm text-zinc-200 hover:bg-white/10">
                    {track.title} <span className="text-zinc-400">· {track.artist}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {current && isYouTube(current) && (
              <button type="button" onClick={() => addSong(current)} disabled={seeds.length >= 6} className={control}>
                {t('+ Bài đang phát', '+ Now playing')}
              </button>
            )}
            {favoriteSeedSuggestions.map((fav) => (
              <button
                type="button"
                key={fav.id}
                onClick={() => addSong(fav)}
                disabled={seeds.length >= 6}
                title={`${fav.title} · ${fav.artist}`}
                className="max-w-52 truncate rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-xs text-emerald-200 hover:bg-emerald-400/20 disabled:opacity-45"
              >
                ♥ {fav.title}
              </button>
            ))}
            {genres.map((genre) => (
              <button type="button" key={genre} onClick={() => addSeed({ kind: 'genre', label: genre })} disabled={seeds.length >= 6}
                className="rounded-full border border-white/12 bg-white/5 px-2.5 py-1 text-xs text-zinc-300 hover:bg-white/10 disabled:opacity-45">+ {genre}</button>
            ))}
          </div>
          {seeds.length > 0 && <div className="flex flex-wrap gap-2">
            {seeds.map((seed, index) => (
              <button type="button" key={index} onClick={() => setSeeds((all) => all.filter((_, i) => i !== index))}
                title={t('Bỏ nguồn này', 'Remove seed')} className="flex max-w-full items-center gap-1.5 rounded-full bg-teal-300/10 px-3 py-1.5 text-xs text-teal-100 hover:bg-teal-300/20">
                <span className="truncate">{seed.label}</span><X size={12} className="shrink-0" />
              </button>
            ))}
          </div>}
          <button type="button" onClick={() => void build()} disabled={!seeds.length}
            className="inline-flex items-center gap-2 rounded-xl bg-teal-200 px-4 py-2.5 text-sm font-bold text-[#102223] disabled:opacity-50">
            <AudioLines size={16} /> {t('Tạo danh sách radio', 'Build radio')}
          </button>
        </fieldset>
        {status !== 'idle' && <p role="status" className="my-6 text-sm text-zinc-300">
          {status === 'loading' ? t('Đang tìm và kết hợp bài hát…', 'Finding and combining tracks…')
            : status === 'empty' ? t('Chưa tìm được bài phù hợp. Thử đổi nguồn gợi ý.', 'No tracks found. Try different seeds.')
            : t('Chưa tạo được radio. Vui lòng thử lại.', 'Could not build the radio. Try again.')}
        </p>}
        {tracks[0] && status === 'idle' && (
          <section className="mt-7">
            <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="min-w-0 break-words font-bold">{resultName} <span className="text-zinc-400">· {tracks.length}</span></h2>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={control} onClick={() => useAuraStore.getState().playTrack(tracks[0]!, tracks.slice(1), null)}>
                  <Play className="mr-1 inline" size={14} /> {t('Phát radio', 'Play radio')}
                </button>
                <button type="button" className={control} onClick={() => void save()} disabled={saving || saved}>
                  <Save className="mr-1 inline" size={14} /> {saved ? t('Đã lưu Mix Set', 'Saved Mix Set') : t('Lưu Playlist Mix', 'Save Mix Playlist')}
                </button>
              </div>
            </header>
            <ol className="divide-y divide-white/[0.06]">
              {tracks.map((track, index) => (
                <li key={track.streamId} className="flex items-center gap-1.5 py-1">
                  <button type="button" onClick={() => useAuraStore.getState().playTrack(track, tracks.slice(index + 1), null)}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-left hover:bg-white/8">
                    {track.coverUrl ? <img src={track.coverUrl} alt="" loading="lazy" className="size-9 rounded-lg object-cover" /> : <Disc3 size={30} />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{track.title}</span>
                      <span className="block truncate text-xs text-zinc-400">{track.artist}</span>
                    </span>
                    <span className="hidden sm:inline-flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-mono-dsp text-zinc-400">{Math.round(track.bpm || 120)} BPM</span>
                      <CamelotPill camelotKey={track.camelotKey} />
                    </span>
                  </button>
                  <button
                    type="button"
                    title={t('Phát tiếp theo', 'Play next')}
                    aria-label={t(`Phát ${track.title} tiếp theo`, `Play ${track.title} next`)}
                    className="rounded-lg p-2 text-zinc-300 hover:bg-white/10 hover:text-teal-200"
                    onClick={() => useAuraStore.getState().playTrackNext(track)}
                  >
                    <FastForward size={16} />
                  </button>
                  <button type="button" title={t('Thêm vào hàng chờ', 'Add to queue')} aria-label={t(`Thêm ${track.title} vào hàng chờ`, `Queue ${track.title}`)}
                    className="rounded-lg p-2 text-zinc-300 hover:bg-white/10" onClick={() => useAuraStore.getState().enqueueTrack(track)}>
                    <ListPlus size={17} />
                  </button>
                  <SaveTrackButton track={track} />
                </li>
              ))}
            </ol>
          </section>
        )}
      </section>
    </main>
  );
}
