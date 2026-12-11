import { isSamePlaylistTrack, type Track } from '@auramix/shared';
import { Check, Disc3, FolderPlus, Loader2, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';

export function SaveTrackButton({ track, className = '' }: { track: Track; className?: string }) {
  const language = useAuraStore((s) => s.language);
  return (
    <button
      type="button"
      title={tx(language, 'Lưu vào playlist', 'Save to playlist')}
      aria-label={tx(language, `Lưu ${track.title} vào playlist`, `Save ${track.title} to playlist`)}
      onClick={(event) => {
        event.stopPropagation();
        useAuraStore.getState().setSavePlaylistTrack(track);
      }}
      className={`inline-flex shrink-0 items-center justify-center rounded-lg p-1.5 text-zinc-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-teal-200 ${className}`}
    >
      <FolderPlus size={16} aria-hidden />
    </button>
  );
}

export function SaveTrackToPlaylist() {
  const track = useAuraStore((s) => s.savePlaylistTrack);
  return track ? <PlaylistPicker key={track.id} track={track} /> : null;
}

function PlaylistPicker({ track }: { track: Track }) {
  const playlists = useAuraStore((s) => s.playlists);
  const language = useAuraStore((s) => s.language);
  const t = (vi: string, en: string) => tx(language, vi, en);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const draft = useRef<{ id: string; name: string } | null>(null);
  const saving = useRef(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [duplicate, setDuplicate] = useState<{ playlistId: string; name: string; requestId: string } | null>(null);
  const candidates = playlists.filter((p) => p.id !== 'pl-local-files');
  const visible = candidates.filter((p) => p.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const close = () => { if (!saving.current) useAuraStore.getState().setSavePlaylistTrack(null); };
  function warnAboutDuplicate(playlistId: string, playlistName: string) {
    setError('');
    setDuplicate({ playlistId, name: playlistName, requestId: crypto.randomUUID() });
  }

  function cancelDuplicate() {
    if (saving.current) return;
    setDuplicate(null);
    setError('');
  }

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);

  async function save(id: string, options?: { newName?: string; duplicateId?: string }) {
    if (saving.current) return;
    saving.current = true;
    setBusyId(id);
    setError('');
    try {
      const { addTrackToPlaylist, showToast, setSavePlaylistTrack } = useAuraStore.getState();
      const result = await addTrackToPlaylist(id, track, options);
      if (!result.added) {
        warnAboutDuplicate(id, result.playlist.name);
        return;
      }
      showToast(t(`Đã lưu vào “${result.playlist.name}”`, `Saved to “${result.playlist.name}”`));
      setSavePlaylistTrack(null);
    } catch {
      setError(track.source === 'local'
        ? t('Chưa lưu được. Kiểm tra tệp nhạc trên thiết bị này rồi thử lại.', 'Could not save. Check the audio file on this device and try again.')
        : t('Chưa lưu được. Thử lại hoặc chọn playlist khác.', 'Could not save. Retry or select another playlist.'));
    } finally {
      saving.current = false;
      setBusyId(null);
    }
  }

  return (
    <dialog ref={dialogRef} aria-labelledby="save-track-heading" aria-describedby={duplicate ? 'duplicate-track-message' : undefined}
      onCancel={(event) => { event.preventDefault(); if (duplicate) cancelDuplicate(); else close(); }}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
      className="m-auto w-[min(92vw,28rem)] max-h-[85dvh] overflow-y-auto rounded-3xl border border-white/15 bg-[#18181e] p-0 text-white shadow-2xl backdrop:bg-black/70">
      <div className="space-y-4 p-4 sm:p-5">
        <header className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-teal-300/10 text-teal-200"><FolderPlus size={19} /></span>
          <div className="min-w-0 flex-1">
            <h2 id="save-track-heading" className="text-base font-bold">{duplicate
              ? t('Bài hát đã có trong playlist', 'Track already in playlist')
              : t('Lưu vào playlist', 'Save to playlist')}</h2>
            <p className="truncate text-xs text-zinc-400">{track.title} · {track.artist}</p>
          </div>
          <button type="button" aria-label={t('Đóng', 'Close')} onClick={close} disabled={busyId !== null}
            className="rounded-lg p-2 text-zinc-300 hover:bg-white/10 disabled:opacity-40"><X size={17} /></button>
        </header>
        {duplicate ? (
          <>
            <p id="duplicate-track-message" className="text-sm leading-relaxed text-zinc-200">
              {t(`Bài này đã có trong “${duplicate.name}”. Bạn có chắc muốn thêm một bản nữa không?`,
                `This track is already in “${duplicate.name}”. Do you want to add another copy?`)}
            </p>
            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" autoFocus onClick={cancelDuplicate} disabled={busyId !== null}
                className="rounded-xl border border-white/15 px-3 py-2 text-sm font-semibold hover:bg-white/10 disabled:opacity-45">
                {t('Hủy', 'Cancel')}
              </button>
              <button type="button" disabled={busyId !== null}
                onClick={() => void save(duplicate.playlistId, { duplicateId: duplicate.requestId })}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-200 px-3 py-2 text-sm font-bold text-[#102223] disabled:opacity-45">
                {busyId && <Loader2 size={14} className="motion-safe:animate-spin" aria-hidden />}
                {t('Vẫn thêm', 'Add another copy')}
              </button>
            </div>
          </>
        ) : (
          <>
            {candidates.length > 0 && (
              <label className="flex items-center gap-2 rounded-xl border border-white/12 bg-black/20 px-3 focus-within:border-teal-300/60">
                <Search size={15} className="shrink-0 text-zinc-400" />
                <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
                  autoFocus aria-label={t('Tìm playlist', 'Find playlist')} placeholder={t('Tìm playlist', 'Find playlist')}
                  className="w-full bg-transparent py-2 text-sm outline-none" />
              </label>
            )}
            {visible.length > 0 ? (
              <ul className="max-h-[min(38dvh,16rem)] space-y-1 overflow-y-auto">
                {visible.map((playlist) => {
                  const contains = playlist.tracks.some((saved) => isSamePlaylistTrack(saved, track));
                  return (
                    <li key={playlist.id}>
                      <button type="button" disabled={busyId !== null}
                        onClick={() => { if (contains) warnAboutDuplicate(playlist.id, playlist.name); else void save(playlist.id); }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left hover:bg-white/8 disabled:cursor-default disabled:hover:bg-transparent">
                        {playlist.coverUrl ? <img src={playlist.coverUrl} alt="" className="size-8 shrink-0 rounded-md object-cover" />
                          : <Disc3 size={24} className="mx-1 shrink-0 text-zinc-500" />}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{playlist.name}</span>
                          <span className="block text-[11px] text-zinc-400">{playlist.tracks.length} {t('bài', 'tracks')}</span>
                        </span>
                        {busyId === playlist.id ? <Loader2 size={15} className="animate-spin text-teal-200" />
                          : contains ? <span className="flex items-center gap-1 text-[11px] text-teal-200"><Check size={14} />{t('Đã có', 'Saved')}</span>
                          : <FolderPlus size={15} className="text-zinc-400" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-sm text-zinc-400">{candidates.length
              ? t('Không tìm thấy playlist phù hợp.', 'No matching playlists.')
              : t('Tạo một playlist để lưu bài này.', 'Create a playlist to save this track.')}</p>}
            {track.source === 'local' && (
              <p className="text-xs text-zinc-400">{t('Tệp nhạc được lưu trên thiết bị này.', 'The audio file stays on this device.')}</p>
            )}
            {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
            <form className="flex flex-wrap gap-2 border-t border-white/10 pt-4" onSubmit={(event) => {
              event.preventDefault();
              const newName = name.trim();
              if (!newName || saving.current) return;
              if (draft.current?.name !== newName) draft.current = { id: `pl-${crypto.randomUUID()}`, name: newName };
              void save(draft.current.id, { newName });
            }}>
              <input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required
                aria-label={t('Tên playlist mới', 'New playlist name')} placeholder={t('Tên playlist mới', 'New playlist name')}
                disabled={busyId !== null} autoFocus={candidates.length === 0}
                className="min-w-32 flex-1 rounded-xl border border-white/12 bg-black/20 px-3 py-2 text-sm outline-none focus:border-teal-300/60" />
              <button type="submit" disabled={!name.trim() || busyId !== null}
                className="rounded-xl bg-teal-200 px-3 py-2 text-sm font-bold text-[#102223] disabled:opacity-45">
                {t('Tạo và lưu', 'Create & save')}
              </button>
            </form>
          </>
        )}
      </div>
    </dialog>
  );
}
