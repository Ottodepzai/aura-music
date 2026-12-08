import { CAMELOT_WHEEL, type CamelotKey, type TrackSource } from '@auramix/shared';
import React from 'react';

export const CamelotPill: React.FC<{ camelotKey: CamelotKey; compact?: boolean }> = ({
  camelotKey,
  compact = false,
}) => {
  const meta = CAMELOT_WHEEL[camelotKey] ?? CAMELOT_WHEEL['8A'];
  return (
    <span
      title={`${meta.key} • ${meta.musicalName}`}
      style={{
        backgroundColor: meta.bg,
        color: meta.text,
        borderColor: meta.border,
      }}
      className={`inline-flex items-center justify-center font-semibold tracking-tight rounded-full border select-none ${
        compact ? 'text-[10px] px-1.5 py-0.5 leading-none' : 'text-[11px] px-2.5 py-0.5 leading-tight'
      }`}
    >
      {meta.key}
    </span>
  );
};

export const SourceBadge: React.FC<{ source: TrackSource }> = ({ source }) => {
  const config: Record<TrackSource, { label: string; cls: string }> = {
    ytm: { label: 'YTM', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
    youtube: { label: 'YT', cls: 'bg-red-500/15 text-red-300 border-red-500/30' },
    spotify: { label: 'SPOTIFY', cls: 'bg-[#1DB954]/15 text-[#1DB954] border-[#1DB954]/35' },
    tiktok: {
      label: 'TIKTOK',
      cls: 'bg-gradient-to-r from-cyan-500/20 to-pink-500/20 text-pink-200 border-pink-400/35',
    },
    local: { label: 'LOCAL', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
    demo: { label: 'STUDIO', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  };
  const item = config[source] ?? config.ytm;
  return (
    <span
      className={`inline-flex items-center px-1.5 py-[1px] rounded text-[9px] font-bold tracking-wider border ${item.cls}`}
    >
      {item.label}
    </span>
  );
};

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
