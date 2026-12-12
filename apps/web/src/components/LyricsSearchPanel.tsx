import { isLyricsSearchQuery, MAX_LYRICS_SEARCH_LENGTH, type LyricSearchHit, type Track } from '@auramix/shared';
import { Loader2, Search } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { SearchTrackList } from './SearchTrackList';

type QueryState = { query: string; matches: LyricSearchHit[]; status: 'pending' | 'done' | 'error' };

export function LyricsSearchPanel({ active, onSaveTrackOffline }: { active: boolean; onSaveTrackOffline: (track: Track) => void }) {
  const language = useAuraStore((s) => s.language);
  const [draft, setDraft] = useState('');
  const [result, setResult] = useState<QueryState | null>(null);
  const request = useRef<AbortController | null>(null);
  const t = (vi: string, en: string) => tx(language, vi, en);
  const pending = result?.status === 'pending';

  useEffect(() => {
    if (!active) setResult((current) => current?.status === 'pending' ? null : current);
    return () => request.current?.abort();
  }, [active]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = draft.trim();
    if (!isLyricsSearchQuery(query)) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setResult({ query, matches: [], status: 'pending' });
    try {
      const params = new URLSearchParams({ q: query });
      const response = await fetch(`/api/search/lyrics?${params}`, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(17_000)]),
      });
      if (!response.ok) throw new Error('Lyrics search unavailable');
      const data = await response.json() as { matches: LyricSearchHit[] };
      if (!controller.signal.aborted) setResult({ query, matches: data.matches, status: 'done' });
    } catch {
      if (!controller.signal.aborted) setResult({ query, matches: [], status: 'error' });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }

  return (
    <section hidden={!active} aria-label={t('Tìm theo lời bài hát', 'Search by lyrics')} className="mt-4">
      <form onSubmit={(event) => void submit(event)} className="max-w-2xl rounded-2xl border border-teal-200/15 bg-teal-200/[0.04] p-3.5 sm:p-4">
        <label htmlFor="lyrics-search-query" className="block text-sm font-bold text-white">
          {t('Đoạn lời bạn nhớ', 'Lyrics you remember')}
        </label>
        <div className="mt-2 flex flex-wrap gap-2">
          <input id="lyrics-search-query" autoComplete="off" value={draft} maxLength={MAX_LYRICS_SEARCH_LENGTH}
            onChange={(event) => setDraft(event.target.value)} aria-describedby="lyrics-search-hint"
            placeholder={t('Nhập một phần câu hát…', 'Enter part of a lyric…')}
            className="h-11 min-w-28 flex-1 rounded-xl border border-white/12 bg-black/25 px-3 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-teal-200/55" />
          <button type="submit" disabled={!isLyricsSearchQuery(draft.trim()) || pending}
            className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-teal-200 px-3 text-xs font-bold text-[#0c2424] hover:bg-teal-100 focus-visible:outline focus-visible:outline-white disabled:opacity-45 sm:px-4">
            {pending ? <Loader2 size={15} className="motion-safe:animate-spin" aria-hidden /> : <Search size={15} aria-hidden />}
            {t('Tìm theo lời', 'Find tracks')}
          </button>
        </div>
        <p id="lyrics-search-hint" className="mt-2 text-xs text-zinc-400">
          {t('Nhập ít nhất hai từ liền nhau. Có thể gõ tiếng Việt có dấu hoặc không dấu.', 'Enter at least two consecutive words. Vietnamese accents are optional.')}
        </p>
      </form>

      {result && (
        <div className="mt-5" aria-busy={pending}>
          {pending ? (
            <p role="status" className="text-sm text-zinc-400">{t('Đang đối chiếu lời bài hát…', 'Checking lyrics against your phrase…')}</p>
          ) : result.status === 'error' ? (
            <p role="status" className="text-sm text-zinc-400">{t('Chưa thể tìm theo lời. Kiểm tra kết nối rồi thử lại.', 'Lyrics search is unavailable. Check your connection and try again.')}</p>
          ) : result.matches.length === 0 ? (
            <p role="status" className="text-sm text-zinc-400">{t('Chưa tìm được bài có đoạn lời này. Thử một câu khác hoặc bỏ bớt phần bạn chưa chắc.', 'No verified match for this phrase. Try a different line or remove words you’re unsure of.')}</p>
          ) : (
            <>
              <h2 className="mb-2 break-words text-sm font-bold text-white">
                {t(`${result.matches.length} bài có lời khớp với “${result.query}”`, `${result.matches.length} tracks with lyrics matching “${result.query}”`)}
              </h2>
              <SearchTrackList
                key={result.query}
                tracks={result.matches.map(({ track }) => track)}
                onSaveTrackOffline={onSaveTrackOffline}
                renderTrackDetail={(track) => {
                  const hit = result.matches.find((item) => item.track === track)!;
                  const { before, match, after } = hit.excerpt;
                  return (
                    <span className="mt-1.5 block space-y-0.5 text-xs text-zinc-400">
                      <span className="block leading-relaxed break-words text-zinc-300">
                        “{before}<mark className="rounded-sm bg-teal-200/15 text-teal-100">{match}</mark>{after}”
                      </span>
                      <span className="block text-[10px]">
                        {hit.lyricSource === 'library' ? t('Lời trong thư viện', 'Library lyrics') : hit.lyricSource === 'lrclib' ? 'LRCLIB' : 'YouTube Music'}
                      </span>
                    </span>
                  );
                }}
              />
            </>
          )}
        </div>
      )}
    </section>
  );
}
