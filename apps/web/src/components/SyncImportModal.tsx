import {
  createPresetTransition,
  deduplicatePlaylistTracks,
  parseTracklistText,
  type Playlist,
  type Track,
  type TransitionConfig,
} from '@auramix/shared';
import {
  ArrowUpDown,
  CheckCircle2,
  ClipboardPaste,
  Import,
  Link2,
  ListPlus,
  Loader2,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { CamelotPill } from './CamelotPill';

function buildPlaylistTransitions(
  playlistId: string,
  tracks: readonly Track[],
  existing: Record<string, TransitionConfig> = {}
): Record<string, TransitionConfig> {
  const next: Record<string, TransitionConfig> = { ...existing };
  for (let i = 0; i < tracks.length - 1; i++) {
    const a = tracks[i];
    const b = tracks[i + 1];
    if (!a || !b) continue;
    const key = `${a.id}->${b.id}`;
    if (!next[key]) {
      next[key] = createPresetTransition(playlistId, a, b, 'Auto');
    }
  }
  return next;
}

function detectTracklistHeaderTitle(rawText: string): string | null {
  for (const rawLine of rawText.split(/\r?\n/)) {
    const trimmed = rawLine.trim().replace(/^\uFEFF/, '');
    if (!trimmed) continue;
    if (trimmed.toUpperCase().startsWith('#PLAYLIST:')) {
      const title = trimmed.slice(10).trim();
      if (title) return title.slice(0, 80);
    }
    const headerMatch = /^🎧\s*(.+?)\s*\(\d+\s*(?:tracks?|songs?|bài(?:\s+hát)?)\)\s*$/iu.exec(trimmed);
    if (headerMatch?.[1]) {
      return headerMatch[1].trim().slice(0, 80);
    }
  }
  return null;
}

export function looksLikeSyncUrl(text: string): boolean {
  return /(?:open\.spotify\.com|spotify\.link|spotify:|music\.youtube\.com|youtube\.com\/(?:playlist|watch)|youtu\.be\/|tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com)/i.test(
    text.trim()
  );
}

export const SyncImportModal: React.FC<{
  resyncPlaylistId: string | null;
  onClearResyncTarget: () => void;
}> = ({ resyncPlaylistId, onClearResyncTarget }) => {
  const {
    syncModalOpen,
    setSyncModalOpen,
    pendingSyncUrl,
    setPendingSyncUrl,
    playlists,
    selectPlaylist,
    setSwapTargetTrack,
    showToast,
    language,
  } = useAuraStore();

  const [mode, setMode] = useState<'url' | 'tracklist'>('url');
  const [urlInput, setUrlInput] = useState('');
  const [tracklistName, setTracklistName] = useState('');
  const [tracklistInput, setTracklistInput] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [metaTitle, setMetaTitle] = useState('');
  const [completed, setCompleted] = useState(0);
  const [total, setTotal] = useState(0);
  const [matchedFeed, setMatchedFeed] = useState<Track[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const eventSourceRef = useRef<EventSource | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cancelActiveJob = () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cancelActiveJob();
    };
  }, []);

  const parsedEntries = useMemo(
    () => parseTracklistText(tracklistInput, 60),
    [tracklistInput]
  );

  useEffect(() => {
    if (!resyncPlaylistId) return;
    const targetPl = playlists.find((p) => p.id === resyncPlaylistId);
    if (targetPl?.sourceUrl) {
      setMode('url');
      setSyncModalOpen(true);
      setUrlInput(targetPl.sourceUrl);
      void startSseSync(targetPl.sourceUrl, targetPl);
    }
  }, [resyncPlaylistId]);

  useEffect(() => {
    if (!pendingSyncUrl) return;
    setPendingSyncUrl(null);
    setMode('url');
    setSyncModalOpen(true);
    setUrlInput(pendingSyncUrl);
    void startSseSync(pendingSyncUrl);
  }, [pendingSyncUrl]);

  const closeModal = () => {
    cancelActiveJob();
    setIsSyncing(false);
    setSyncModalOpen(false);
    setPendingSyncUrl(null);
    onClearResyncTarget();
    setErrorMsg(null);
  };

  const startSseSync = async (rawUrl: string, existingPlaylist?: Playlist) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;

    cancelActiveJob();
    setIsSyncing(true);
    setErrorMsg(null);
    setMatchedFeed([]);
    setCompleted(0);
    setTotal(0);
    setMetaTitle(
      existingPlaylist
        ? tx(language, `Đang đồng bộ lại "${existingPlaylist.name}"...`, `Re-Syncing ${existingPlaylist.name}...`)
        : tx(language, 'Đang kết nối tới playlist nguồn...', 'Connecting to upstream playlist...')
    );

    const existingIds = existingPlaylist
      ? existingPlaylist.tracks.map((t) => t.id).join(',')
      : '';

    const sseUrl = `/api/sync/stream?url=${encodeURIComponent(trimmed)}&existingIds=${encodeURIComponent(existingIds)}`;
    const es = new EventSource(sseUrl);
    eventSourceRef.current = es;

    es.addEventListener('meta', (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as {
        title: string;
        total: number;
      };
      setMetaTitle(data.title);
      setTotal(data.total);
    });

    es.addEventListener('progress', (ev) => {
      const data = JSON.parse((ev as MessageEvent).data) as {
        completed: number;
        total: number;
        skipped: boolean;
        track?: Track;
      };
      setCompleted(data.completed);
      setTotal(data.total);
      if (data.track) {
        setMatchedFeed((prev) => [data.track!, ...prev].slice(0, 30));
      }
    });

    es.addEventListener('done', (ev) => {
      es.close();
      if (eventSourceRef.current === es) {
        eventSourceRef.current = null;
      }
      setIsSyncing(false);
      const data = JSON.parse((ev as MessageEvent).data) as {
        title: string;
        subtitle: string;
        coverUrl: string;
        platform: 'spotify' | 'ytm' | 'youtube' | 'tiktok';
        addedCount: number;
        skippedCount: number;
        tracks: Track[];
      };

      if (existingPlaylist) {
        const dedupedTracks = deduplicatePlaylistTracks([
          ...existingPlaylist.tracks,
          ...data.tracks,
        ]).unique;
        const updated: Playlist = {
          ...existingPlaylist,
          lastSyncedAt: new Date().toISOString(),
          tracks: dedupedTracks,
          transitions: buildPlaylistTransitions(
            existingPlaylist.id,
            dedupedTracks,
            existingPlaylist.transitions
          ),
        };
        useAuraStore.setState((s) => ({
          playlists: s.playlists.map((p) => (p.id === updated.id ? updated : p)),
        }));
        void fetch('/api/playlists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updated),
        });
        showToast(
          tx(
            language,
            `Đồng bộ xong: +${data.addedCount} bài mới (${data.skippedCount} giữ nguyên)`,
            `Re-Sync complete: +${data.addedCount} new tracks (${data.skippedCount} unchanged)`
          )
        );
        onClearResyncTarget();
      } else {
        const createdId = `pl-sync-${Date.now().toString(36)}`;
        const uniqueTracks = deduplicatePlaylistTracks(data.tracks).unique;
        const created: Playlist = {
          id: createdId,
          name: data.title,
          description: `${data.subtitle} • Synced via AuraMix Smart Matcher`,
          coverUrl: data.coverUrl,
          mixMode: true,
          sourceType:
            data.platform === 'spotify'
              ? 'spotify'
              : data.platform === 'tiktok'
                ? 'tiktok'
                : 'ytm',
          sourceUrl: trimmed,
          lastSyncedAt: new Date().toISOString(),
          tracks: uniqueTracks,
          transitions: buildPlaylistTransitions(createdId, uniqueTracks),
        };
        useAuraStore.setState((s) => ({
          playlists: [created, ...s.playlists],
        }));
        void fetch('/api/playlists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(created),
        });
        selectPlaylist(created.id);
        showToast(
          tx(
            language,
            `Đã nhập "${created.name}" (${created.tracks.length} bài kèm chuyển bài DJ)`,
            `Imported "${created.name}" (${created.tracks.length} matched tracks with DJ transitions)`
          )
        );
      }
    });

    es.addEventListener('error', (ev) => {
      es.close();
      if (eventSourceRef.current === es) {
        eventSourceRef.current = null;
      }
      setIsSyncing(false);
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { message?: string };
        setErrorMsg(
          data.message ||
            tx(language, 'Không thể đồng bộ liên kết playlist', 'Failed to sync playlist URL')
        );
      } catch {
        setErrorMsg(
          tx(
            language,
            'Không thể đồng bộ liên kết. Hãy kiểm tra liên kết Spotify, YouTube Music hoặc TikTok ở chế độ công khai.',
            'Could not sync URL. Make sure it is a public Spotify, YouTube Music, or TikTok URL.'
          )
        );
      }
    });
  };

  const handleLoadTracklistFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      setTracklistInput(content);
      const headerName = detectTracklistHeaderTitle(content);
      const fallbackBase = file.name.replace(/\.(?:m3u8|m3u|txt|csv)$/i, '').trim();
      if (!tracklistName.trim()) {
        setTracklistName(headerName || fallbackBase || 'Tracklist Mix');
      }
      setErrorMsg(null);
    } catch {
      setErrorMsg(
        tx(language, 'Không đọc được tệp danh sách nhạc đã chọn.', 'Could not read selected tracklist file.')
      );
    }
  };

  const handlePasteTracklistClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setTracklistInput(text);
        const detected = detectTracklistHeaderTitle(text);
        if (detected && !tracklistName.trim()) {
          setTracklistName(detected);
        }
      }
    } catch {
      showToast(
        tx(
          language,
          'Hãy dán trực tiếp danh sách bài hát vào khung bên dưới',
          'Please paste your tracklist directly into the text box below'
        )
      );
    }
  };

  const startTracklistImport = async () => {
    if (parsedEntries.length === 0) {
      setErrorMsg(
        tx(
          language,
          'Không tìm thấy dòng bài hát hợp lệ. Hãy dán dạng "00:00 Nghệ sĩ - Tên bài" hoặc tải tệp .m3u8.',
          'No valid track entries found. Paste "00:00 Artist - Title" lines or upload an .m3u8 file.'
        )
      );
      return;
    }

    cancelActiveJob();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const resolvedName =
      tracklistName.trim() ||
      detectTracklistHeaderTitle(tracklistInput) ||
      tx(language, 'Bộ Mix Tracklist', 'Tracklist Mix Set');

    setIsSyncing(true);
    setErrorMsg(null);
    setMatchedFeed([]);
    setCompleted(0);
    setTotal(parsedEntries.length);
    setMetaTitle(resolvedName);

    const matchedByIndex: Array<Track | null> = new Array(parsedEntries.length).fill(null);
    let cursor = 0;
    let doneCount = 0;

    const worker = async () => {
      while (!controller.signal.aborted) {
        const idx = cursor++;
        if (idx >= parsedEntries.length) break;
        const entry = parsedEntries[idx];
        if (!entry) continue;

        try {
          const resp = await fetch(
            `/api/search?q=${encodeURIComponent(entry.query)}&source=ytm`,
            { signal: controller.signal }
          );
          if (resp.ok) {
            const payload = (await resp.json()) as { tracks?: Track[] };
            const best = payload.tracks?.find((t) => Boolean(t.streamId));
            if (best) {
              matchedByIndex[idx] = best;
              setMatchedFeed((prev) => [best, ...prev].slice(0, 30));
            }
          }
        } catch {
          if (controller.signal.aborted) return;
        } finally {
          if (!controller.signal.aborted) {
            doneCount += 1;
            setCompleted(doneCount);
          }
        }
      }
    };

    await Promise.all([worker(), worker()]);

    if (controller.signal.aborted) return;
    if (abortControllerRef.current === controller) {
      abortControllerRef.current = null;
    }
    setIsSyncing(false);

    const orderedTracks = matchedByIndex.filter((t): t is Track => t !== null);
    const uniqueTracks = deduplicatePlaylistTracks(orderedTracks).unique;

    if (uniqueTracks.length === 0) {
      setErrorMsg(
        tx(
          language,
          'Không khớp được nguồn âm thanh nào từ danh sách đã nhập. Hãy thử ghi rõ "Nghệ sĩ - Tên bài".',
          'Could not match any playable audio streams from this tracklist. Try clearer "Artist - Title" lines.'
        )
      );
      return;
    }

    const createdId = `pl-m3u-${Date.now().toString(36)}`;
    const firstTrack = uniqueTracks[0];
    const created: Playlist = {
      id: createdId,
      name: resolvedName,
      description: tx(
        language,
        `Nhập từ Tracklist / .M3U8 (${uniqueTracks.length}/${parsedEntries.length} bài khớp tự động)`,
        `Imported from Tracklist / .M3U8 (${uniqueTracks.length}/${parsedEntries.length} matched)`
      ),
      coverUrl: firstTrack?.coverUrl || '',
      mixMode: true,
      sourceType: 'ytm',
      lastSyncedAt: new Date().toISOString(),
      tracks: uniqueTracks,
      transitions: buildPlaylistTransitions(createdId, uniqueTracks),
    };

    useAuraStore.setState((s) => ({
      playlists: [created, ...s.playlists],
    }));
    await fetch('/api/playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(created),
    });
    selectPlaylist(created.id);
    showToast(
      tx(
        language,
        `✓ Đã tạo "${created.name}" (${uniqueTracks.length} bài kèm chuyển bài DJ)`,
        `✓ Created "${created.name}" (${uniqueTracks.length} tracks with DJ transitions)`
      )
    );
  };

  const handlePasteUrlClipboard = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        showToast(tx(language, 'Bộ nhớ tạm đang trống', 'Clipboard is empty'));
        return;
      }
      setUrlInput(text);
      if (looksLikeSyncUrl(text)) {
        void startSseSync(text);
      } else {
        showToast(tx(language, 'Đã dán liên kết vào ô', 'Link pasted into the box'));
      }
    } catch {
      showToast(
        tx(
          language,
          'Hãy dán trực tiếp liên kết vào khung bên dưới',
          'Please paste the link directly into the box below'
        )
      );
    }
  };

  useEffect(() => {
    if (!syncModalOpen || resyncPlaylistId || pendingSyncUrl || isSyncing) return;
    if (urlInput.trim()) return;
    let cancelled = false;
    void (async () => {
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (cancelled || !text || !looksLikeSyncUrl(text)) return;
        setUrlInput(text);
        void startSseSync(text);
      } catch {
        // Clipboard read needs a user gesture on some browsers — the Paste button covers it.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [syncModalOpen]);

  useEffect(() => {
    if (!syncModalOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [syncModalOpen]);

  if (!syncModalOpen) return null;

  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={closeModal}
    >
      <div
        data-testid="sync-import-modal"
        className="w-full max-w-xl bg-[#181818] border border-white/12 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[86vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#1DB954]/20 flex items-center justify-center shrink-0">
              <Import className="w-5 h-5 text-[#1DB954]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">
                {tx(
                  language,
                  'Nhập Playlist, Tracklist DJ & Tệp .M3U8',
                  'Playlist Sync, DJ Tracklist & .M3U8 Import'
                )}
              </h2>
              <p className="text-xs text-zinc-400 truncate">
                {tx(
                  language,
                  'Đồng bộ Spotify / YouTube Music / TikTok hoặc dán tracklist tự ghép chuyển bài DJ',
                  'Sync Spotify / YouTube Music / TikTok URLs or match pasted tracklists & .M3U8 files'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            className="p-1.5 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switch Tabs */}
        <div className="px-5 pt-3.5">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#111114] border border-white/8">
            <button
              type="button"
              data-testid="sync-tab-url"
              disabled={isSyncing}
              onClick={() => {
                setMode('url');
                setErrorMsg(null);
              }}
              className={`h-8 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                mode === 'url'
                  ? 'bg-[#1DB954] text-black shadow'
                  : 'text-zinc-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>{tx(language, 'Liên kết URL', 'URL Live Sync')}</span>
            </button>
            <button
              type="button"
              data-testid="sync-tab-tracklist"
              disabled={isSyncing}
              onClick={() => {
                setMode('tracklist');
                setErrorMsg(null);
              }}
              className={`h-8 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition ${
                mode === 'tracklist'
                  ? 'bg-[#1DB954] text-black shadow'
                  : 'text-zinc-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <ListPlus className="w-3.5 h-3.5" />
              <span>{tx(language, 'Tracklist / Tệp .M3U8', 'Tracklist / .M3U8')}</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {mode === 'url' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void startSseSync(urlInput);
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Link2 className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder={tx(
                    language,
                    'Dán liên kết Spotify, YouTube Music hoặc TikTok...',
                    'Paste Spotify, YouTube Music, or TikTok URL...'
                  )}
                  className="w-full h-10 pl-10 pr-3 rounded-xl bg-[#242424] border border-white/10 text-xs text-white placeholder-zinc-400 outline-none focus:border-[#1DB954]"
                />
              </div>
              <button
                type="button"
                data-testid="sync-paste-url-btn"
                disabled={isSyncing}
                onClick={() => void handlePasteUrlClipboard()}
                title={tx(language, 'Dán liên kết vừa copy và nhập ngay', 'Paste your copied link and import right away')}
                className="px-3 h-10 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-xs font-semibold text-zinc-100 inline-flex items-center gap-1.5 transition shrink-0"
              >
                <ClipboardPaste className="w-3.5 h-3.5 text-[#1DB954]" />
                <span>{tx(language, 'Dán', 'Paste')}</span>
              </button>
              <button
                type="submit"
                disabled={isSyncing || !urlInput.trim()}
                className="px-4 h-10 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] disabled:opacity-45 text-black font-bold text-xs inline-flex items-center gap-1.5 transition shrink-0"
              >
                {isSyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                <span>
                  {isSyncing
                    ? tx(language, 'Đang khớp...', 'Matching...')
                    : tx(language, 'Đồng bộ ngay', 'Sync Now')}
                </span>
              </button>
            </form>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={tracklistName}
                  onChange={(e) => setTracklistName(e.target.value)}
                  placeholder={tx(
                    language,
                    'Tên bộ Mix mới (VD: Vinahouse Night Set)...',
                    'New Mix Set name (e.g. Late Night Rooftop)...'
                  )}
                  className="flex-1 min-w-[180px] h-9 px-3 rounded-xl bg-[#242424] border border-white/10 text-xs text-white placeholder-zinc-400 outline-none focus:border-[#1DB954]"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".m3u,.m3u8,.txt,.csv"
                  onChange={(e) => void handleLoadTracklistFile(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-xs font-semibold text-zinc-100 inline-flex items-center gap-1.5 transition"
                >
                  <UploadCloud className="w-3.5 h-3.5 text-[#1DB954]" />
                  <span>{tx(language, 'Tải tệp .M3U8 / .TXT', 'Upload .M3U8 / .TXT')}</span>
                </button>
                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={() => void handlePasteTracklistClipboard()}
                  className="h-9 px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/12 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 transition"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-zinc-300" />
                  <span>{tx(language, 'Dán', 'Paste')}</span>
                </button>
              </div>

              <textarea
                rows={5}
                value={tracklistInput}
                onChange={(e) => setTracklistInput(e.target.value)}
                placeholder={tx(
                  language,
                  'Dán bình luận tracklist YouTube hoặc nội dung tệp .M3U8:\n00:00 Sơn Tùng M-TP - Chạy Ngay Đi\n03:48 Hoàng Thùy Linh - See Tình\n07:15 HIEUTHUHAI - Ngủ Một Mình',
                  'Paste YouTube timestamped tracklist or .M3U8 contents:\n00:00 Fred again.. - Delilah (pull me out of this)\n04:10 Peggy Gou - (It Goes Like) Nanana\n07:45 Disclosure - Latch'
                )}
                className="w-full p-3 rounded-xl bg-[#202024] border border-white/10 text-xs text-white placeholder-zinc-500 font-mono outline-none focus:border-[#1DB954] resize-y"
              />

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-400">
                  {parsedEntries.length > 0
                    ? tx(
                        language,
                        `Đã nhận diện ${parsedEntries.length} bài hát hợp lệ (tối đa 60 bài/lần)`,
                        `Detected ${parsedEntries.length} valid tracks (up to 60 per batch)`
                      )
                    : tx(
                        language,
                        'Hỗ trợ .M3U8 (Rekordbox/VirtualDJ/VLC) & mốc giờ 00:00 Nghệ sĩ - Bài hát',
                        'Supports .M3U8 (Rekordbox/VirtualDJ/VLC) & 00:00 Artist - Title lines'
                      )}
                </span>
                <button
                  type="button"
                  data-testid="tracklist-import-submit"
                  disabled={isSyncing || parsedEntries.length === 0}
                  onClick={() => void startTracklistImport()}
                  className="px-4 h-9 rounded-xl bg-[#1DB954] hover:bg-[#1ed760] disabled:opacity-45 text-black font-bold text-xs inline-flex items-center gap-1.5 transition shrink-0"
                >
                  {isSyncing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isSyncing
                      ? tx(language, 'Đang ghép nhạc...', 'Matching...')
                      : tx(
                          language,
                          `Ghép ${parsedEntries.length || ''} bài hát`,
                          `Match ${parsedEntries.length || ''} Tracks`
                        )}
                  </span>
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {(isSyncing || total > 0) && (
            <div className="p-3.5 rounded-xl bg-[#212121] border border-white/8 space-y-2">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="font-semibold text-white truncate">{metaTitle}</span>
                <span className="font-mono text-[#1DB954] shrink-0">
                  {completed} / {total || '?'} ({pct}%)
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  style={{ width: `${pct}%` }}
                  className="h-full bg-[#1DB954] transition-all duration-200"
                />
              </div>
            </div>
          )}

          {matchedFeed.length > 0 && (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-2">
                {tx(
                  language,
                  'Nguồn âm thanh đã khớp (Bấm Đổi nguồn nếu muốn chọn bản thu khác)',
                  'Matched Audio Streams (Click Swap to override any match)'
                )}
              </div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {matchedFeed.map((t) => (
                  <div
                    key={t.id}
                    className="p-2 rounded-lg bg-[#222222] flex items-center gap-2.5 text-xs"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#1DB954] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-white truncate">{t.title}</div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        {t.artist} •{' '}
                        <span className="text-[#1DB954]">
                          {t.matchConfidence ?? 95}%{' '}
                          {tx(language, 'độ khớp', 'confidence')}
                        </span>
                      </div>
                    </div>
                    <CamelotPill camelotKey={t.camelotKey} compact />
                    <button
                      type="button"
                      onClick={() => setSwapTargetTrack(t)}
                      className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[11px] text-amber-300 inline-flex items-center gap-1 shrink-0"
                    >
                      <ArrowUpDown className="w-3 h-3" />{' '}
                      {tx(language, 'Đổi nguồn', 'Swap')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
