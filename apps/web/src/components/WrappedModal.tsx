import type { WrappedStats } from '@auramix/shared';
import { Activity, Award, Clock, Disc, Flame, Sparkles, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { CamelotPill } from './CamelotPill';

export const WrappedModal: React.FC = () => {
  const { wrappedModalOpen, setWrappedModalOpen, language } = useAuraStore();
  const [stats, setStats] = useState<WrappedStats | null>(null);

  useEffect(() => {
    if (!wrappedModalOpen) return;
    void fetch('/api/stats/wrapped')
      .then((r) => (r.ok ? (r.json() as Promise<WrappedStats>) : null))
      .then((data) => {
        if (data) setStats(data);
      })
      .catch(() => {});
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWrappedModalOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [wrappedModalOpen, setWrappedModalOpen]);

  if (!wrappedModalOpen) return null;

  const maxHour = Math.max(1, ...(stats?.hourlyHeatmap ?? [1]));
  const maxBpmBucket = Math.max(1, ...(stats?.bpmBuckets.map((b) => b.count) ?? [1]));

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
        <div className="px-6 py-5 bg-gradient-to-r from-[#1DB954]/30 via-emerald-900/30 to-violet-900/40 border-b border-white/10 flex items-center justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#1DB954]">
              <Sparkles className="w-3.5 h-3.5" />{' '}
              {tx(language, 'Thống Kê Nghe Nhạc Trên Thiết Bị', 'Local SQLite Listening Intelligence')}
            </div>
            <h2 className="text-2xl font-black text-white mt-0.5">
              {tx(language, 'Thống Kê AuraMix Wrapped', 'Your AuraMix Wrapped')}
            </h2>
          </div>
          <button
            onClick={() => setWrappedModalOpen(false)}
            className="p-2 rounded-full bg-black/40 hover:bg-black/70 text-zinc-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!stats ? (
          <div className="p-12 text-center text-sm text-zinc-400">Loading analytics...</div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              <div className="p-4 rounded-2xl bg-[#1b1b1f] border border-white/8">
                <Clock className="w-4 h-4 text-[#1DB954] mb-1.5" />
                <div className="text-2xl font-black text-white">{stats.totalMinutes}</div>
                <div className="text-xs text-zinc-400">Minutes Mixed</div>
              </div>

              <div className="p-4 rounded-2xl bg-[#1b1b1f] border border-white/8">
                <Flame className="w-4 h-4 text-amber-400 mb-1.5" />
                <div className="text-2xl font-black text-white">{stats.totalPlays}</div>
                <div className="text-xs text-zinc-400">Total Track Spins</div>
              </div>

              <div className="p-4 rounded-2xl bg-[#1b1b1f] border border-white/8">
                <Activity className="w-4 h-4 text-sky-400 mb-1.5" />
                <div className="text-2xl font-black text-white">{stats.averageBpm} BPM</div>
                <div className="text-xs text-zinc-400">Signature Tempo</div>
              </div>

              <div className="p-4 rounded-2xl bg-[#1b1b1f] border border-white/8">
                <Award className="w-4 h-4 text-violet-400 mb-1.5" />
                <div className="mt-0.5">
                  <CamelotPill camelotKey={stats.signatureKey} />
                </div>
                <div className="text-xs text-zinc-400 mt-1.5">Signature Harmonic Key</div>
              </div>
            </div>

            {/* Top Tracks & Top Artists */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-4 rounded-2xl bg-[#18181b] border border-white/8">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">
                  Top Tracks
                </h3>
                <div className="space-y-2.5">
                  {stats.topTracks.slice(0, 5).map((t, i) => (
                    <div key={t.trackId} className="flex items-center gap-3">
                      <span className="w-5 text-xs font-black text-[#1DB954]">#{i + 1}</span>
                      <img
                        src={t.coverUrl}
                        alt={t.title}
                        className="w-9 h-9 rounded object-cover bg-zinc-800"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">{t.title}</div>
                        <div className="text-[11px] text-zinc-400 truncate">{t.artist}</div>
                      </div>
                      <span className="text-[11px] font-mono text-zinc-300">
                        {t.plays}{' '}
                        {tx(language, 'lượt', t.plays === 1 ? 'play' : 'plays')} • {t.minutes}m
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#18181b] border border-white/8">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">
                  Top Artists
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
                      <span className="text-[11px] font-mono text-emerald-400">{a.minutes} min</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 24-Hour Listening Heatmap & BPM Distribution */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-4 rounded-2xl bg-[#18181b] border border-white/8">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">
                  24-Hour Listening Heatmap
                </h3>
                <div className="h-28 flex items-end gap-1 pt-4">
                  {stats.hourlyHeatmap.map((count, hr) => {
                    const hPct = Math.max(8, (count / maxHour) * 100);
                    return (
                      <div key={hr} className="flex-1 flex flex-col items-center gap-1">
                        <div
                          style={{ height: `${hPct}%` }}
                          title={`${hr}:00 — ${count} plays`}
                          className={`w-full rounded-t transition ${
                            count > 0 ? 'bg-[#1DB954]' : 'bg-white/8'
                          }`}
                        />
                        {hr % 6 === 0 && (
                          <span className="text-[9px] font-mono text-zinc-500">{hr}h</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#18181b] border border-white/8">
                <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">
                  Preferred BPM Energy Zones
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
