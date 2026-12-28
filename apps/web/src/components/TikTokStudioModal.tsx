import {
  createPresetTransition,
  deduplicatePlaylistTracks,
  type Playlist,
  type ResolvedResource,
  type Track,
  type TransitionConfig,
} from '@auramix/shared';
import {
  ArrowDownToLine,
  ClipboardPaste,
  Film,
  Flame,
  Heart,
  Link2,
  ListPlus,
  Loader2,
  Music2,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAuraStore } from '../store/useAuraStore';
import { SaveTrackButton } from './SaveTrackToPlaylist';
import { tx } from '../utils/i18n';
import { CamelotPill, formatDuration } from './CamelotPill';

const VIRAL_PRESET_QUERIES = [
  { label: '🔥 Trend TikTok VN', q: 'nhạc hot trend tiktok việt nam remix mới nhất' },
  { label: '⚡ Sped Up TikTok', q: 'nhạc tiktok sped up viral remix' },
  { label: '🌙 Slowed TikTok', q: 'nhạc tiktok slowed reverb buồn cực chill' },
  { label: '🎧 Vinahouse Trend', q: 'vinahouse tiktok triệu view mới nhất' },
  { label: '🏮 Douyin Viral', q: 'nhạc trung douyin tiktok gây nghiện' },
] as const;

export const TikTokStudioModal: React.FC = () => {
  const {
    open,
    setOpen,
    playTrack,
    enqueueTrack,
    toggleFavorite,
    favoriteKeySet,
    downloadTrackToComputer,
    downloadTikTokVideoToComputer,
    fetchPlaylists,
    selectPlaylist,
    showToast,
    language,
  } = useAuraStore(
    useShallow((s) => ({
      open: s.tiktokModalOpen,
      setOpen: s.setTiktokModalOpen,
      playTrack: s.playTrack,
      enqueueTrack: s.enqueueTrack,
      toggleFavorite: s.toggleFavorite,
      favoriteKeySet: s.favoriteKeySet,
      downloadTrackToComputer: s.downloadTrackToComputer,
      downloadTikTokVideoToComputer: s.downloadTikTokVideoToComputer,
      fetchPlaylists: s.fetchPlaylists,
      selectPlaylist: s.selectPlaylist,
      showToast: s.showToast,
      language: s.language,
    }))
  );

  const [urlInput, setUrlInput] = useState('');
  const [resolving, setResolving] = useState(false);
  const [resolvedResource, setResolvedResource] = useState<ResolvedResource | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);

  const [keyword, setKeyword] = useState('');
  const [activeChip, setActiveChip] = useState<string>(VIRAL_PRESET_QUERIES[0].q);
  const [viralTracks, setViralTracks] = useState<Track[]>([]);
  const [loadingViral, setLoadingViral] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [open, setOpen]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingViral(true);
    void fetch(`/api/tiktok/trending?q=${encodeURIComponent(activeChip)}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ tracks?: Track[] }>) : null))
      .then((data) => {
        if (!cancelled && data?.tracks) {
          setViralTracks(data.tracks);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingViral(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeChip]);

  if (!open) return null;

  const handleResolveUrl = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;

    // If user typed a keyword instead of a URL in the top box, run keyword search seamlessly!
    if (!/^https?:\/\//i.test(trimmed) && !trimmed.includes('tiktok.com')) {
      setKeyword(trimmed);
      setActiveChip(trimmed);
      return;
    }

    setResolving(true);
    setResolveError(null);
    try {
      const resp = await fetch('/api/tiktok/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        resource?: ResolvedResource;
        error?: string;
      };
      if (!resp.ok || !json.resource) {
        setResolveError(
          json.error ||
            tx(
              language,
              'Không thể trích xuất liên kết TikTok này',
              'Could not extract this TikTok link'
            )
        );
        return;
      }
      setResolvedResource(json.resource);
      showToast(
        tx(
          language,
          `Đã trích xuất "${json.resource.title}" từ TikTok!`,
          `Extracted "${json.resource.title}" from TikTok!`
        )
      );
    } catch {
      setResolveError(
        tx(
          language,
          'Lỗi kết nối khi trích xuất liên kết TikTok',
          'Connection error while extracting TikTok link'
        )
      );
    } finally {
      setResolving(false);
    }
  };

  const handlePasteClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrlInput(text.trim());
        void handleResolveUrl(text.trim());
      }
    } catch {
      showToast(
        tx(
          language,
          'Hãy dán trực tiếp liên kết vào ô nhập',
          'Please paste the link directly into the input box'
        )
      );
    }
  };

  const handleSaveCollectionAsPlaylist = async () => {
    if (!resolvedResource || resolvedResource.tracks.length === 0) return;
    const plId = `pl-tt-${Date.now().toString(36)}`;
    const uniqueTracks = deduplicatePlaylistTracks(resolvedResource.tracks).unique;
    const transitions: Record<string, TransitionConfig> = {};
    for (let i = 0; i < uniqueTracks.length - 1; i++) {
      const a = uniqueTracks[i];
      const b = uniqueTracks[i + 1];
      if (!a || !b) continue;
      transitions[`${a.id}->${b.id}`] = createPresetTransition(plId, a, b, 'Auto');
    }
    const pl: Playlist = {
      id: plId,
      name: resolvedResource.title,
      description: `${resolvedResource.subtitle} • Imported from TikTok`,
      coverUrl: resolvedResource.coverUrl,
      mixMode: true,
      sourceType: 'tiktok',
      sourceUrl: resolvedResource.sourceUrl,
      lastSyncedAt: new Date().toISOString(),
      tracks: uniqueTracks,
      transitions,
    };
    await fetch('/api/playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(pl),
    });
    await fetchPlaylists();
    selectPlaylist(pl.id);
    setOpen(false);
    showToast(
      tx(
        language,
        `✓ Đã lưu "${pl.name}" (${pl.tracks.length} bài kèm chuyển bài DJ) vào Thư viện!`,
        `✓ Saved "${pl.name}" (${pl.tracks.length} tracks with DJ transitions) to Library!`
      )
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-2.5 sm:p-5 select-none"
      onClick={() => setOpen(false)}
    >
      <div
        data-testid="tiktok-studio-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[90dvh] bg-[#0D0D12] border border-white/12 rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header with TikTok Cyan-Pink Studio Accent */}
        <div className="px-4 sm:px-5 py-4 border-b border-white/[0.08] bg-gradient-to-r from-cyan-500/12 via-[#111118] to-pink-500/12 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-cyan-400 via-[#16161F] to-pink-500 p-[1.5px] shadow-lg shrink-0">
              <div className="w-full h-full rounded-[14px] bg-[#0E0E14] flex items-center justify-center">
                <Music2 className="w-5 h-5 text-white" />
              </div>
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-extrabold text-sm sm:text-lg text-white flex flex-wrap items-center gap-2">
                <span>TikTok Music, DJ Mix &amp; Downloader</span>
                <span className="px-2 py-0.5 rounded-full bg-pink-500/20 border border-pink-400/35 text-[10px] font-mono-dsp text-pink-200">
                  AUDIO + HD MP4
                </span>
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                {tx(
                  language,
                  'Dán link TikTok bất kỳ để nghe, Live DJ Mix, bật 8D Audio hoặc tải Nhạc (.m4a) & Video (.mp4)',
                  'Paste any TikTok URL to stream, Live DJ Mix, enable 8D Audio, or download Audio (.m4a) & HD Video (.mp4)'
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close TikTok Studio"
            onClick={() => setOpen(false)}
            className="p-2 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-zinc-300 hover:text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* 1. Direct TikTok Link Extractor & Audio/Video Downloader */}
          <div className="p-4 rounded-2xl bg-[#14141C] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white flex items-center gap-1.5 min-w-0 truncate">
                <Link2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                <span className="truncate">
                  {tx(
                    language,
                    'Dán liên kết TikTok (tiktok.com, vt.tiktok.com, @creator)',
                    'Paste TikTok URL (tiktok.com, vt.tiktok.com, @creator)'
                  )}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void handlePasteClipboard()}
                className="text-[11px] font-semibold text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 shrink-0"
              >
                <ClipboardPaste className="w-3 h-3" />
                <span>{tx(language, 'Dán nhanh', 'Paste')}</span>
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleResolveUrl(urlInput);
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="text"
                data-testid="tiktok-url-input"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={tx(
                  language,
                  'https://vt.tiktok.com/... hoặc https://www.tiktok.com/@user/video/...',
                  'https://vt.tiktok.com/... or https://www.tiktok.com/@user/video/...'
                )}
                className="flex-1 h-10 px-3.5 rounded-xl bg-[#1D1D27] border border-white/10 focus:border-pink-400/60 text-xs text-white placeholder-zinc-500 outline-none"
              />
              <button
                type="submit"
                disabled={resolving || !urlInput.trim()}
                data-testid="tiktok-extract-btn"
                className="h-10 px-5 rounded-xl bg-gradient-to-r from-cyan-400 to-pink-500 hover:opacity-95 disabled:opacity-45 text-black font-extrabold text-xs inline-flex items-center justify-center gap-1.5 shadow-lg transition shrink-0"
              >
                {resolving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{tx(language, 'Đang tách nhạc...', 'Extracting...')}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{tx(language, 'Lấy Nhạc & Video', 'Extract Audio & Video')}</span>
                  </>
                )}
              </button>
            </form>

            {resolveError && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-200">
                {resolveError}
              </div>
            )}

            {/* Resolved TikTok Result Card(s) */}
            {resolvedResource && resolvedResource.tracks.length > 0 && (
              <div className="pt-2 space-y-2.5">
                {resolvedResource.tracks.length > 1 && (
                  <div className="flex items-center justify-between px-1">
                    <span className="text-xs font-bold text-cyan-200">
                      {resolvedResource.title} • {resolvedResource.tracks.length}{' '}
                      {tx(language, 'bản nhạc', 'tracks')}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSaveCollectionAsPlaylist()}
                      className="px-3 py-1.5 rounded-full bg-white text-black font-bold text-[11px] inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      <span>
                        {tx(
                          language,
                          'Nhập tất cả thành DJ Mix Playlist',
                          'Import all as DJ Mix Playlist'
                        )}
                      </span>
                    </button>
                  </div>
                )}

                {resolvedResource.tracks.map((tr) => {
                  const liked =
                    favoriteKeySet.has(tr.id) ||
                    Boolean(tr.streamId && favoriteKeySet.has(tr.streamId));
                  const isNativeTtVideo = /^tt:\d+/i.test(tr.streamId);
                  return (
                    <div
                      key={tr.id}
                      data-testid="tiktok-resolved-card"
                      className="p-3.5 rounded-2xl bg-[#1B1B26] border border-pink-400/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={tr.coverUrl}
                          alt={tr.title}
                          className="w-14 h-14 rounded-xl object-cover border border-white/15 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate">{tr.title}</div>
                          <div className="text-xs text-zinc-300 truncate mt-0.5">
                            {tr.artist} • {formatDuration(tr.duration)}
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[10.5px] font-mono-dsp text-zinc-400">
                              {tr.bpm} BPM
                            </span>
                            <CamelotPill camelotKey={tr.camelotKey} compact />
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            playTrack(tr, resolvedResource.tracks.filter((x) => x.id !== tr.id), null);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-white text-black hover:bg-zinc-200 font-extrabold text-xs inline-flex items-center gap-1.5 transition"
                        >
                          <Play className="w-3.5 h-3.5 fill-black" />
                          <span>{tx(language, 'Nghe & Mix', 'Play & Mix')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => downloadTrackToComputer(tr)}
                          title={tx(language, 'Tải file âm thanh (.m4a)', 'Download Audio (.m4a)')}
                          className="px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 font-bold text-xs inline-flex items-center gap-1.5 transition"
                        >
                          <ArrowDownToLine className="w-3.5 h-3.5" />
                          <span>{tx(language, 'Tải Nhạc', 'Save Audio')}</span>
                        </button>

                        {isNativeTtVideo && (
                          <button
                            type="button"
                            onClick={() => downloadTikTokVideoToComputer(tr)}
                            title={tx(language, 'Tải Video TikTok HD (.mp4)', 'Download TikTok HD Video (.mp4)')}
                            className="px-3 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/35 text-cyan-200 font-bold text-xs inline-flex items-center gap-1.5 transition"
                          >
                            <Film className="w-3.5 h-3.5" />
                            <span>{tx(language, 'Tải Video', 'Save MP4')}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void toggleFavorite(tr)}
                          title={tx(language, 'Lưu vào Yêu thích', 'Save to Favorites')}
                          className={`p-2 rounded-xl border transition ${
                            liked
                              ? 'bg-rose-500/20 border-rose-400/40 text-rose-400'
                              : 'bg-white/[0.06] border-white/10 text-zinc-300 hover:text-rose-300'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${liked ? 'fill-rose-500 text-rose-500' : ''}`} />
                        </button>

                        <SaveTrackButton track={tr} className="border border-white/10 bg-white/[0.06] p-2" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Viral TikTok Music Search & Hot Trends */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-pink-400" />
                <span>
                  {tx(
                    language,
                    'Khám phá & Tìm kiếm Nhạc Hot Trend TikTok',
                    'Discover & Search Viral TikTok Sounds'
                  )}
                </span>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (keyword.trim()) setActiveChip(keyword.trim());
                }}
                className="relative w-full sm:w-64"
              >
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={tx(
                    language,
                    'Tìm tên bài hát TikTok, remix...',
                    'Search TikTok songs, remixes...'
                  )}
                  className="w-full h-8 pl-8.5 pr-3 rounded-xl bg-[#181822] border border-white/10 focus:border-white/25 text-xs text-white placeholder-zinc-500 outline-none"
                />
              </form>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {VIRAL_PRESET_QUERIES.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => setActiveChip(chip.q)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                    activeChip === chip.q
                      ? 'bg-white text-black shadow'
                      : 'bg-[#181822] hover:bg-[#242432] text-zinc-300'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {loadingViral ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
                <Loader2 className="w-4 h-4 animate-spin text-pink-400" />
                <span>
                  {tx(
                    language,
                    'Đang tải danh sách nhạc TikTok thịnh hành...',
                    'Loading trending TikTok sounds...'
                  )}
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {viralTracks.map((tr, idx) => {
                  const liked =
                    favoriteKeySet.has(tr.id) ||
                    Boolean(tr.streamId && favoriteKeySet.has(tr.streamId));
                  return (
                    <div
                      key={`${tr.id}-${idx}`}
                      className="group p-2.5 rounded-2xl bg-[#14141C] hover:bg-[#1C1C27] border border-white/[0.05] flex items-center gap-3 transition min-w-0"
                    >
                      <button
                        type="button"
                        onClick={() => playTrack(tr, viralTracks.slice(idx + 1), null)}
                        className="relative w-12 h-12 rounded-xl overflow-hidden bg-zinc-900 shrink-0 border border-white/10"
                      >
                        <img
                          src={tr.coverUrl}
                          alt={tr.title}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                          <Play className="w-4 h-4 text-white fill-white" />
                        </span>
                      </button>

                      <div
                        onClick={() => playTrack(tr, viralTracks.slice(idx + 1), null)}
                        className="min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="text-xs font-bold text-white truncate">{tr.title}</div>
                        <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {tr.artist} • {formatDuration(tr.duration)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void toggleFavorite(tr)}
                          title={tx(language, 'Thả tim', 'Like track')}
                          className={`p-1.5 rounded-full transition ${
                            liked ? 'text-rose-400' : 'text-zinc-400 hover:text-rose-300'
                          }`}
                        >
                          <Heart
                            className={`w-3.5 h-3.5 ${liked ? 'fill-rose-500 text-rose-500' : ''}`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => enqueueTrack(tr)}
                          title={tx(language, 'Thêm vào hàng chờ', 'Add to Queue')}
                          className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                        </button>
                        <SaveTrackButton track={tr} />
                        <button
                          type="button"
                          onClick={() => downloadTrackToComputer(tr)}
                          title={tx(language, 'Tải file nhạc TikTok về máy', 'Download TikTok Audio')}
                          className="p-1.5 rounded-full text-zinc-300 hover:text-emerald-300 hover:bg-white/10 transition"
                        >
                          <ArrowDownToLine className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
