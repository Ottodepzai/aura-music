import { craftSignatureMixSet, type Playlist, type Track, type WrappedStats } from '@auramix/shared';
import { Activity, Award, Clock, Disc, FastForward, Flame, Play, Save, Sparkles, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { buildKnownTrackMap, findHistoryTrack } from '../utils/historyTracks';
import { tx } from '../utils/i18n';
import { CamelotPill } from './CamelotPill';

const WRAPPED_PERIODS: { days: number | null; vi: string; en: string }[] = [
  { days: 7, vi: '7 ngày', en: '7 days' },
  { days: 30, vi: '30 ngày', en: '30 days' },
  { days: 365, vi: '1 năm', en: '1 year' },
  { days: null, vi: 'Tất cả', en: 'All time' },
];

export const WrappedModal: React.FC = () => {
  const {
    wrappedModalOpen,
    setWrappedModalOpen,
    language,
    playlists,
    favorites,
    currentTrack,
    queue,
    playTrack,
    playTrackNext,
    selectPlaylist,
    showToast,
  } = useAuraStore();
  const [stats, setStats] = useState<WrappedStats | null>(null);
  const [savingMix, setSavingMix] = useState(false);
  const [days, setDays] = useState<number | null>(null);

  useEffect(() => {
    if (!wrappedModalOpen) return;
    let cancelled = false;
    setStats(null);
    const url = days ? `/api/stats/wrapped?days=${days}` : '/api/stats/wrapped';
    void fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<WrappedStats>) : null))
      .then((data) => {
        if (!cancelled && data) setStats(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [wrappedModalOpen, days]);

  useEffect(() => {
    if (!wrappedModalOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWrappedModalOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [wrappedModalOpen, setWrappedModalOpen]);

  const knownTracks = useMemo(
    () => buildKnownTrackMap(playlists, favorites, [currentTrack, ...queue]),
    [playlists, favorites, currentTrack, queue]
  );

  const resolvedTopTracks = useMemo(() => {
    if (!stats) return [];
    return stats.topTracks.map((item) => {
      const resolved = findHistoryTrack(
        {
          trackId: item.trackId,
          title: item.title,
          artist: item.artist,
          album: 'AuraMix Wrapped',
          coverUrl: item.coverUrl,
          bpm: stats.averageBpm || 120,
          camelotKey: stats.signatureKey || '8A',
          secondsPlayed: item.minutes * 60,
          playedAt: new Date().toISOString(),
        },
        knownTracks
      );
      return { item, track: resolved };
    });
  }, [stats, knownTracks]);

  const playableTopTracks = useMemo(
    () => resolvedTopTracks.map((r) => r.track).filter((tr): tr is Track => Boolean(tr)),
    [resolvedTopTracks]
  );

  if (!wrappedModalOpen) return null;

  const maxHour = Math.max(1, ...(stats?.hourlyHeatmap ?? [1]));
  const maxBpmBucket = Math.max(1, ...(stats?.bpmBuckets.map((b) => b.count) ?? [1]));

  const handleSaveTopMix = async () => {
    if (playableTopTracks.length < 2 || savingMix) return;
    setSavingMix(true);
    try {
      const plId = `pl-wrapped-${Date.now().toString(36)}`;
      const clonedTracks: Track[] = playableTopTracks.map((tr, idx) => ({
        ...tr,
        id: `${tr.id}#wrap${idx + 1}`,
        originalTrackId: tr.originalTrackId ?? tr.id,
      }));
      const crafted = craftSignatureMixSet(plId, clonedTracks, 'harmonic_silk_flow');
      const cover = crafted.tracks[0]?.coverUrl ?? playableTopTracks[0]!.coverUrl;
      const playlist: Playlist = {
        id: plId,
        name: tx(language, 'Top AuraMix Wrapped Mix', 'AuraMix Wrapped Top Mix'),
        description: tx(
          language,
          'Tuyển tập các bài nghe nhiều nhất từ thống kê Wrapped với chuyển bài DJ tự động',
          'Your most-played tracks from AuraMix Wrapped crafted into a harmonic DJ Mix Set'
        ),
        coverUrl: cover,
        mixMode: true,
        sourceType: 'user',
        tracks: crafted.tracks,
        transitions: crafted.transitions,
      };
      const res = await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(playlist),
      });
      if (!res.ok) throw new Error('Save failed');
      useAuraStore.setState((s) => ({
        playlists: [playlist, ...s.playlists],
      }));
      setWrappedModalOpen(false);
      selectPlaylist(playlist.id);
      showToast(
        tx(
          language,
          `Đã tạo playlist "${playlist.name}" (${playlist.tracks.length} bài)`,
          `Created "${playlist.name}" (${playlist.tracks.length} tracks)`
        )
      );
    } catch {
      showToast(
        tx(
          language,
          'Không thể lưu playlist Wrapped lúc này',
          'Could not save Wrapped mix playlist right now'
        )
      );
    } finally {
      setSavingMix(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
      onClick={() => setWrappedModalOpen(false)}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] bg-[#121214] border border-white/12 rounded-3xl shadow-2xl overflow-hidden flex flex-col select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Wrapped Hero Banner */}
        <div className="px-6 py-5 bg-gradient-to-r from-[#1DB954]/30 via-emerald-900/30 to-violet-900/40 border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#1DB954]">
              <Sparkles className="w-3.5 h-3.5" />{' '}
              {tx(language, 'Thống Kê Nghe Nhạc Trên Thiết Bị', 'Local SQLite Listening Intelligence')}
            </div>
            <h2 className="text-2xl font-black text-white mt-0.5">
              {tx(language, 'Thống Kê AuraMix Wrapped', 'Your AuraMix Wrapped')}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
              {WRAPPED_PERIODS.map((p) => (
                <button
                  key={String(p.days)}
                  type="button"
                  data-testid={`wrapped-period-${p.days ?? 'all'}`}
                  onClick={() => setDays(p.days)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                    days === p.days
                      ? 'bg-[#1DB954] text-black border-transparent'
                      : 'bg-black/30 hover:bg-black/50 text-zinc-200 border-white/15'
                  }`}
                >
                  {tx(language, p.vi, p.en)}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {playableTopTracks.length >= 2 && (
              <button
                type="button"
                disabled={savingMix}
                onClick={() => void handleSaveTopMix()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-[#1DB954] hover:brightness-110 text-black text-xs font-extrabold transition disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {tx(language, 'Lưu Top Wrapped thành Mix Set', 'Save Top Mix Set')}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setWrappedModalOpen(false)}
              className="p-2 rounded-full bg-black/40 hover:bg-black/70 text-zinc-300 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {!stats ? (
          <div className="p-12 text-center text-sm text-zinc-400">
            {tx(language, 'Đang tải dữ liệu thống kê nghe nhạc…', 'Loading listening analytics…')}
          </div>
        ) : stats.totalPlays === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Disc className="w-10 h-10 text-zinc-500 mx-auto" />
            <div className="text-base font-bold text-white">
              {tx(language, 'Chưa có lịch sử nghe nhạc', 'No listening history recorded yet')}
            </div>
            <p className="text-xs text-zinc-400 max-w-md mx-auto">
              {tx(
                language,
                'Hãy thưởng thức vài bản nhạc trên AuraMix — biểu đồ khung giờ nghe, BPM ưa thích và Top bài hát sẽ tự động tổng hợp ngay trên máy.',
                'Play a few tracks in AuraMix and your local listening heatmap, signature BPM, and top tracks will appear here automatically.'
              )}
            </p>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              <div className="p-4 rounded-2xl bg-[#1b1b1f] border border-white/8">
                <Clock className="w-4 h-4 text-[#1DB954] mb-1.5" />
                <div className="text-2xl font-black text-white">{stats.totalMinutes}</div>
                <div className="text-xs text-zinc-400">
                  {tx(language, 'Phút thưởng thức', 'Minutes Mixed')}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#1b1b1f] border border-white/8">
                <Flame className="w-4 h-4 text-amber-400 mb-1.5" />
                <div className="text-2xl font-black text-white">{stats.totalPlays}</div>
                <div className="text-xs text-zinc-400">
                  {tx(language, 'Tổng lượt phát', 'Total Track Spins')}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#1b1b1f] border border-white/8">
                <Activity className="w-4 h-4 text-sky-400 mb-1.5" />
                <div className="text-2xl font-black text-white">{stats.averageBpm} BPM</div>
                <div className="text-xs text-zinc-400">
                  {tx(language, 'Nhịp độ đặc trưng', 'Signature Tempo')}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#1b1b1f] border border-white/8">
                <Award className="w-4 h-4 text-violet-400 mb-1.5" />
                <div className="mt-0.5">
                  <CamelotPill camelotKey={stats.signatureKey} />
                </div>
                <div className="text-xs text-zinc-400 mt-1.5">
                  {tx(language, 'Khóa hòa âm chủ đạo', 'Signature Harmonic Key')}
                </div>
              </div>
            </div>

            {/* Top Tracks & Top Artists */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-4 rounded-2xl bg-[#18181b] border border-white/8">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">
                  {tx(language, 'Top Bài Hát Nghe Nhiều Nhất', 'Top Tracks')}
                </h3>
                <div className="space-y-2">
                  {resolvedTopTracks.slice(0, 5).map(({ item: t, track }, i) => (
                    <div
                      key={t.trackId}
                      className="flex items-center gap-2.5 p-1.5 -mx-1.5 rounded-xl hover:bg-white/[0.05] group transition"
                    >
                      <span className="w-5 text-xs font-black text-[#1DB954]">#{i + 1}</span>
                      <button
                        type="button"
                        disabled={!track}
                        onClick={() => {
                          if (!track) return;
                          const rest = playableTopTracks.filter((cand) => cand.id !== track.id);
                          playTrack(track, rest, null);
                          setWrappedModalOpen(false);
                        }}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left disabled:cursor-default"
                      >
                        <div className="relative w-9 h-9 shrink-0">
                          <img
                            src={t.coverUrl}
                            alt={t.title}
                            className="w-9 h-9 rounded object-cover bg-zinc-800"
                          />
                          {track && (
                            <span className="absolute inset-0 rounded bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                              <Play className="w-3.5 h-3.5 text-white fill-current" />
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white truncate group-hover:text-[#1DB954] transition">
                            {t.title}
                          </div>
                          <div className="text-[11px] text-zinc-400 truncate">{t.artist}</div>
                        </div>
                      </button>
                      {track && (
                        <button
                          type="button"
                          onClick={() => playTrackNext(track)}
                          title={tx(language, 'Phát tiếp theo', 'Play next')}
                          className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white transition"
                        >
                          <FastForward className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <span className="text-[11px] font-mono text-zinc-300 shrink-0">
                        {t.plays}{' '}
                        {tx(language, 'lượt', t.plays === 1 ? 'play' : 'plays')} • {t.minutes}m
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#18181b] border border-white/8">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">
                  {tx(language, 'Top Nghệ Sĩ Yêu Thích', 'Top Artists')}
                  <span className="ml-2 normal-case font-mono text-[10px] text-zinc-500">
                    {stats.uniqueArtists} {tx(language, 'nghệ sĩ', 'artists')}
                  </span>
                </h3>
                <div className="space-y-2.5">
                  {stats.topArtists.slice(0, 5).map((a, i) => (
                    <div key={a.artist} className="flex items-center gap-3">
                      <span className="w-5 text-xs font-black text-violet-400">#{i + 1}</span>
                      {a.coverUrl ? (
                        <img
                          src={a.coverUrl}
                          alt={a.artist}
                          className="w-9 h-9 rounded-full object-cover bg-zinc-800"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-full bg-zinc-800 flex items-center justify-center">
                          <Disc className="w-4 h-4 text-zinc-500" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">{a.artist}</div>
                        <div className="text-[11px] text-zinc-400">
                          {a.plays} {tx(language, 'lượt', a.plays === 1 ? 'spin' : 'spins')}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-emerald-400">
                        {a.minutes} {tx(language, 'phút', 'min')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 24-Hour Listening Heatmap & BPM Distribution */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-4 rounded-2xl bg-[#18181b] border border-white/8">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">
                  {tx(language, 'Biểu Đồ Khung Giờ Nghe Nhạc (24h)', '24-Hour Listening Heatmap')}
                </h3>
                <div className="h-32 flex items-stretch gap-1 pt-3">
                  {stats.hourlyHeatmap.map((count, hr) => {
                    const hPct = count > 0 ? Math.max(12, Math.round((count / maxHour) * 100)) : 6;
                    return (
                      <div key={hr} className="flex-1 h-full flex flex-col items-center justify-end gap-1">
                        <div className="w-full flex-1 flex items-end">
                          <div
                            style={{ height: `${hPct}%` }}
                            title={tx(
                              language,
                              `${hr}:00 — ${count} lượt nghe`,
                              `${hr}:00 — ${count} plays`
                            )}
                            className={`w-full rounded-t transition-all ${
                              count > 0
                                ? 'bg-[#1DB954] shadow-[0_0_8px_rgba(29,185,84,0.35)]'
                                : 'bg-white/10'
                            }`}
                          />
                        </div>
                        <span className="h-3 text-[9px] leading-3 font-mono text-zinc-500">
                          {hr % 6 === 0 ? `${hr}h` : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#18181b] border border-white/8">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">
                  {tx(language, 'Phân Bổ Vùng Nhịp Độ BPM', 'Preferred BPM Energy Zones')}
                </h3>
                <div className="space-y-2">
                  {stats.bpmBuckets.map((b) => (
                    <div key={b.label} className="space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-zinc-300">{b.label}</span>
                        <span className="font-mono text-zinc-400">{b.count}</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-white/8 overflow-hidden">
                        <div
                          style={{ width: `${(b.count / maxBpmBucket) * 100}%` }}
                          className="h-full bg-gradient-to-r from-[#1DB954] to-sky-400 rounded-full"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
