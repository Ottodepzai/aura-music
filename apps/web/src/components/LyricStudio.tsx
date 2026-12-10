import { formatLrcTimestamp, parseSyncedLyrics, type LyricsPayload, type Track } from '@auramix/shared';
import { Clock3, FileUp, Pause, Play, Save, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';

const button = 'inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-45';
export function LyricStudio({ track, lyrics, onClose, onSave }: {
  track: Track;
  lyrics: LyricsPayload | null;
  onClose: () => void;
  onSave: (payload: LyricsPayload | null) => void;
}) {
  const language = useAuraStore((s) => s.language);
  const playing = useAuraStore((s) => s.isPlaying);
  const len = useAuraStore((s) => s.duration) || track.duration;
  const t = (vi: string, en: string) => tx(language, vi, en);
  const [draft, setDraft] = useState(() => lyrics?.customLrc ??
    (lyrics?.syncType === 'instrumental' ? '' : lyrics?.lines.map((line) =>
      `${lyrics.syncType === 'plain' ? '' : formatLrcTimestamp(line.startTime)}${line.text}`).join('\n') ?? ''));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => parseSyncedLyrics(draft, len), [draft, len]);
  const unstamped = draft.split(/\r?\n/).filter((row) => row.trim() && !/^\s*\[[^\]]+\]/.test(row)).length;

  function markLine() {
    const textarea = input.current;
    if (!textarea) return;
    const time = getGlobalAudioEngine()?.getTrackPlaybackTime(track.id);
    if (time == null) {
      setError(t('Phát bài hát để lấy mốc thời gian.', 'Play the track to capture a timestamp.'));
      return;
    }
    const start = textarea.selectionStart > 0 ? draft.lastIndexOf('\n', textarea.selectionStart - 1) + 1 : 0;
    const end = draft.indexOf('\n', start);
    const row = draft.slice(start, end >= 0 ? end : draft.length);
    const stamp = formatLrcTimestamp(time);
    const text = row.replace(/^\s*(?:\[\d{1,3}:[0-5]\d(?:\.\d{1,3})?\])+/, '')
      .replace(/<\d{1,3}:[0-5]\d(?:\.\d{1,3})?>/g, '').trimStart();
    if (!text.trim()) return;
    const next = start + stamp.length + text.length + Number(end >= 0);
    setDraft(draft.slice(0, start) + stamp + text + (end >= 0 ? draft.slice(end) : ''));
    setError('');
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(next, next);
    });
  }

  async function update(reset = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    const id = track.streamId || track.id;
    try {
      const response = reset ? await fetch(`/api/lyrics/custom?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
        : await fetch('/api/lyrics/custom', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, lrc: draft, duration: len }),
        });
      if (!response.ok) throw new Error('Could not save lyrics');
      onSave(reset ? null : await response.json() as LyricsPayload);
    } catch {
      setError(t('Chưa lưu được lời. Vui lòng thử lại.', 'Could not save lyrics. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/70 p-3 backdrop-blur-sm">
      <section role="dialog" aria-modal="true" aria-labelledby="lyric-studio-title"
        className="flex w-full max-w-2xl max-h-[90dvh] flex-col gap-4 overflow-y-auto rounded-3xl border border-white/15 bg-[#16151c] p-4 shadow-2xl sm:p-6 select-text">
        <header className="flex justify-between gap-4">
          <div className="min-w-0">
            <h2 id="lyric-studio-title" className="text-xl font-bold">{t('Chỉnh lời & canh nhịp', 'Lyric Studio')}</h2>
            <p className="mt-1 truncate text-sm text-zinc-400">{track.title} · {track.artist}</p>
          </div>
          <button type="button" aria-label={t('Đóng', 'Close')} className="self-start rounded-full p-2 hover:bg-white/10" onClick={onClose} disabled={busy}><X size={18} /></button>
        </header>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => useAuraStore.getState().togglePlayPause()}>
            {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? t('Tạm dừng', 'Pause') : t('Phát', 'Play')}
          </button>
          <button type="button" className={button} onClick={markLine} disabled={busy}><Clock3 size={15} /> {t('Đặt mốc dòng · Ctrl+Enter', 'Stamp line · Ctrl+Enter')}</button>
          <button type="button" className={button} onClick={() => fileInput.current?.click()} disabled={busy}><FileUp size={14} /> {t('Nhập LRC', 'Import LRC')}</button>
          <input ref={fileInput} type="file" accept=".lrc,.txt,text/plain" hidden onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            if (file.size > 120_000) { setError(t('Tệp lời quá lớn.', 'The lyrics file is too large.')); return; }
            try {
              setDraft(await file.text());
              setError('');
            } catch {
              setError(t('Không đọc được tệp lời.', 'Could not read the lyrics file.'));
            }
          }} />
        </div>
        <label className="text-xs text-zinc-300">
          {t('Dán lời, đặt con trỏ vào một dòng rồi bấm Đặt mốc khi nghe đến câu đó.', 'Paste lyrics, select a line, then stamp it when you hear it.')}
          <textarea ref={input} rows={10} spellCheck={false} value={draft} disabled={busy} maxLength={120_000}
            onChange={(event) => setDraft(event.target.value)} placeholder="[00:12.50] …"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); markLine(); }
            }}
            className="mt-2 block w-full resize-y rounded-xl border border-white/15 bg-[#0d0d12] p-3 font-mono text-sm text-white outline-none focus:border-amber-200/70" />
        </label>
        <p role="status" className="text-xs text-zinc-300">
          {t(`${parsed.lines.length} dòng có mốc · ${unstamped} dòng chưa đặt mốc`, `${parsed.lines.length} synced · ${unstamped} unstamped`)}
        </p>
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        <footer className="flex flex-wrap justify-end gap-2">
          {lyrics?.customLrc && <button type="button" className={button} onClick={() => void update(true)} disabled={busy}>{t('Dùng lại lời gốc', 'Restore original')}</button>}
          <button type="button" onClick={() => void update()} disabled={busy || !parsed.lines.length || unstamped > 0}
            className={button + ' bg-amber-200 font-bold text-black hover:bg-amber-100'}>
            <Save size={15} /> {t('Lưu lời đã đồng bộ', 'Save synced lyrics')}
          </button>
        </footer>
      </section>
    </div>
  );
}
