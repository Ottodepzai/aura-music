import type { LyricsPayload } from '@auramix/shared';
import { Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuraStore } from '../store/useAuraStore';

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
    togglePlayPause,
    playNext,
    playPrev,
  } = useAuraStore();

  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);

  useEffect(() => {
    if (!currentTrack || (!pipWindow && !fallbackFloating)) return;
    let cancelled = false;
    void fetch(
      `/api/lyrics?id=${encodeURIComponent(currentTrack.streamId)}&title=${encodeURIComponent(currentTrack.title)}&artist=${encodeURIComponent(currentTrack.artist)}&duration=${currentTrack.duration}`
    )
      .then((r) => (r.ok ? (r.json() as Promise<LyricsPayload>) : null))
      .then((data) => {
        if (!cancelled && data) setLyrics(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, pipWindow, fallbackFloating]);

  if (!currentTrack) return null;

  const activeLine =
    lyrics?.lines.find((l) => currentTime >= l.startTime && currentTime < l.endTime)?.text ||
    lyrics?.lines[0]?.text ||
    '♪ AuraMix Live Mix ♪';

  const content = (
    <div
      style={{
        fontFamily: 'Inter, system-ui, sans-serif',
        background: 'linear-gradient(145deg, #101814 0%, #09090b 60%, #171326 100%)',
        color: '#ffffff',
        height: '100%',
        width: '100%',
        padding: '14px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        boxSizing: 'border-box',
        userSelect: 'none',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <img
          src={currentTrack.coverUrl}
          alt={currentTrack.title}
          style={{
            width: 52,
            height: 52,
            borderRadius: 10,
            objectFit: 'cover',
            boxShadow: '0 6px 16px rgba(0,0,0,0.45)',
          }}
        />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              fontSize: 13,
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
              fontSize: 11,
              color: 'rgba(255,255,255,0.68)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {currentTrack.artist} • {currentTrack.bpm} BPM • {currentTrack.camelotKey}
          </div>
        </div>
        {fallbackFloating && (
          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#a1a1aa',
              cursor: 'pointer',
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>

      {/* Live Current Lyric Line */}
      <div
        style={{
          margin: '10px 0',
          padding: '10px 12px',
          borderRadius: 10,
          background: 'rgba(255,255,255,0.06)',
          border: '1px solid rgba(29, 185, 84, 0.28)',
          fontSize: 13,
          fontWeight: 700,
          color: '#1DB954',
          lineHeight: 1.35,
          textAlign: 'center',
          overflow: 'hidden',
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
        }}
      >
        {activeLine}
      </div>

      {/* Transport Controls */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 18 }}>
        <button
          onClick={playPrev}
          style={{ background: 'none', border: 'none', color: '#e4e4e7', cursor: 'pointer' }}
        >
          <SkipBack size={18} />
        </button>
        <button
          onClick={togglePlayPause}
          style={{
            width: 36,
            height: 36,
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
          {isPlaying ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button
          onClick={playNext}
          style={{ background: 'none', border: 'none', color: '#e4e4e7', cursor: 'pointer' }}
        >
          <SkipForward size={18} />
        </button>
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
        className="fixed bottom-24 left-4 z-45 w-80 sm:w-84 h-52 rounded-2xl overflow-hidden shadow-2xl border border-[#1DB954]/45"
      >
        {content}
      </div>
    );
  }

  return null;
};
