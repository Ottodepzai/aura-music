import { findActiveLyricLine, type LyricsPayload } from '@auramix/shared';
import { Heart, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getOfflineLyricsIfSaved } from '../storage/offlineVault';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { formatDuration } from './CamelotPill';

interface DocumentPictureInPictureApi {
  requestWindow: (options: { width: number; height: number }) => Promise<Window>;
  window: Window | null;
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureApi;
  }
}

export const PipMiniPlayer: React.FC<{
  pipWindow: Window | null;
  fallbackFloating: boolean;
  onClose: () => void;
}> = ({ pipWindow, fallbackFloating, onClose }) => {
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    lyricsOffsetSec,
    favoriteKeySet,
    dsp,
    togglePlayPause,
    playNext,
    playPrev,
    seekTo,
    toggleFavorite,
    language,
  } = useAuraStore();

  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const lyricsId = currentTrack?.streamId || currentTrack?.id || '';

  useEffect(() => {
    if (!currentTrack || (!pipWindow && !fallbackFloating)) return;
    const track = currentTrack;
    let cancelled = false;
    setLyrics(null);

    const load = async () => {
      try {
        const query = new URLSearchParams({
          id: lyricsId,
          title: track.title,
          artist: track.artist,
          album: track.album,
          duration: String(track.duration),
        });
        const r = await fetch(`/api/lyrics?${query}`);
        if (r.ok) {
          const data = (await r.json()) as LyricsPayload;
          if (!cancelled) setLyrics(data);
          return;
        }
      } catch {
        // fallback to offline vault lyrics
      }
      if (cancelled) return;
      const offline = await getOfflineLyricsIfSaved(track.id).catch(() => null);
      if (!cancelled && offline) {
        setLyrics({ ...offline, trackId: lyricsId });
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [lyricsId, currentTrack?.id, pipWindow, fallbackFloating]);

  if (!currentTrack) return null;

  const effDuration = Math.max(1, duration || currentTrack.duration || 1);
  const progressPct = Math.max(0, Math.min(100, (currentTime / effDuration) * 100));
  const isLiked =
    favoriteKeySet.has(currentTrack.id) ||
    Boolean(currentTrack.streamId && favoriteKeySet.has(currentTrack.streamId));

  const lines = lyrics?.lines ?? [];
  let activeLine = tx(language, '♪ AuraMix Đang Phối Nhạc ♪', '♪ AuraMix Live Mix ♪');
  let nextLine = '';

  if (lines.length > 0) {
    if (lyrics?.syncType === 'plain') {
      activeLine = lines[0]?.text || activeLine;
      nextLine = lines[1]?.text || '';
    } else {
      const adjTime = currentTime + lyricsOffsetSec;
      const idx = findActiveLyricLine(lines, adjTime);
      if (idx >= 0) {
        activeLine = lines[idx]?.text || '♪ • • • ♪';
        nextLine = lines[idx + 1]?.text || '';
      } else {
        activeLine = '♪ • • • ♪';
        nextLine = lines[0]?.text || '';
      }
    }
  }

  const activeRate = dsp.slowedReverb
    ? 0.85
    : dsp.nightcore
      ? 1.2
      : (dsp.playbackRate ?? 1);
  const fxBadge = dsp.spatial8D
    ? '8D'
    : Math.abs(activeRate - 1) > 0.005
      ? `${activeRate.toFixed(2)}×`
      : null;

  const handleSeekClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(ratio * effDuration);
  };

  const content = (
    <div
      style={{
        fontFamily: 'Inter, system-ui, sans-serif',
        background: 'linear-gradient(145deg, #101814 0%, #09090b 60%, #171326 100%)',
        color: '#ffffff',
        height: '100%',
        width: '100%',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        boxSizing: 'border-box',
        userSelect: 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <img
          src={currentTrack.coverUrl}
          alt={currentTrack.title}
          style={{
            width: 46,
            height: 46,
            borderRadius: 10,
            objectFit: 'cover',
            boxShadow: '0 6px 16px rgba(0,0,0,0.45)',
            flexShrink: 0,
          }}
        />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {currentTrack.title}
          </div>
          <div
            style={{
              fontSize: 10.5,
              color: 'rgba(255,255,255,0.68)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {currentTrack.artist} • {Math.round(currentTrack.bpm || 120)} BPM •{' '}
            {currentTrack.camelotKey}
            {fxBadge ? ` • ${fxBadge}` : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void toggleFavorite(currentTrack)}
          title={tx(language, 'Yêu thích', 'Like')}
          style={{
            background: 'transparent',
            border: 'none',
            color: isLiked ? '#1DB954' : '#a1a1aa',
            cursor: 'pointer',
            padding: 4,
          }}
        >
          <Heart size={15} fill={isLiked ? '#1DB954' : 'none'} />
        </button>
        {fallbackFloating && (
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#a1a1aa',
              cursor: 'pointer',
              padding: 4,
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Live Synced Current + Next Lyric Lines */}
      <div
        style={{
          margin: '6px 0',
          padding: '8px 10px',
          borderRadius: 10,
          background: 'rgba(255,255,255,0.06)',
          border: '1px solid rgba(29, 185, 84, 0.28)',
          textAlign: 'center',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            fontSize: 12.5,
            fontWeight: 700,
            color: '#1DB954',
            lineHeight: 1.32,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {activeLine}
        </div>
        {nextLine && (
          <div
            style={{
              marginTop: 2,
              fontSize: 10.5,
              color: 'rgba(255,255,255,0.5)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {nextLine}
          </div>
        )}
      </div>

      {/* Click-to-Seek Progress Bar + Transport Controls */}
      <div>
        <div
          onClick={handleSeekClick}
          title={tx(language, 'Nhấp để tua nhạc', 'Click to seek')}
          style={{
            width: '100%',
            height: 5,
            borderRadius: 999,
            background: 'rgba(255,255,255,0.14)',
            cursor: 'pointer',
            overflow: 'hidden',
            marginBottom: 6,
          }}
        >
          <div
            style={{
              width: `${progressPct}%`,
              height: '100%',
              borderRadius: 999,
              background: '#1DB954',
              transition: 'width 150ms linear',
            }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', fontVariantNumeric: 'tabular-nums' }}>
            {formatDuration(currentTime)}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <button
              type="button"
              onClick={playPrev}
              style={{ background: 'none', border: 'none', color: '#e4e4e7', cursor: 'pointer' }}
            >
              <SkipBack size={17} />
            </button>
            <button
              type="button"
              onClick={togglePlayPause}
              style={{
                width: 32,
                height: 32,
                borderRadius: '999px',
                background: '#1DB954',
                color: '#000',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {isPlaying ? <Pause size={15} /> : <Play size={15} />}
            </button>
            <button
              type="button"
              onClick={() => playNext()}
              style={{ background: 'none', border: 'none', color: '#e4e4e7', cursor: 'pointer' }}
            >
              <SkipForward size={17} />
            </button>
          </div>
          <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', fontVariantNumeric: 'tabular-nums' }}>
            {formatDuration(effDuration)}
          </span>
        </div>
      </div>
    </div>
  );

  if (pipWindow) {
    return createPortal(content, pipWindow.document.body);
  }

  if (fallbackFloating) {
    return (
      <div
        data-testid="floating-pip-miniplayer"
        className="fixed bottom-24 left-4 z-45 w-80 sm:w-84 h-56 rounded-2xl overflow-hidden shadow-2xl border border-[#1DB954]/45"
      >
        {content}
      </div>
    );
  }

  return null;
};
