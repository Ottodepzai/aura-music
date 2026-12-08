import {
  BarChart3,
  Command,
  Disc3,
  Download,
  Heart,
  ListMusic,
  Link2,
  Music2,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useAuraStore } from '../store/useAuraStore';

interface PaletteAction {
  id: string;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    playlists,
    activePlaylistId,
    selectPlaylist,
    performSearch,
    resolveUrlAndAct,
    dsp,
    updateDsp,
    applySmartDjSort,
    setLyricsOpen,
    setWrappedModalOpen,
    setSyncModalOpen,
    setVaultModalOpen,
    setRightPanel,
    openFavoritesView,
    sponsorBlockEnabled,
    setSponsorBlockEnabled,
    setSettingsModalOpen,
    setTiktokModalOpen,
  } = useAuraStore();

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      } else if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  const actions = useMemo<PaletteAction[]>(() => {
    const base: PaletteAction[] = [
      {
        id: 'cmd-camelot-sort',
        label: 'Craft Signature Mix Set (Harmonic Silk Flow)',
        subtitle: 'Weave AuraMix Alchemy transitions & Camelot Wheel journey',
        icon: <Wand2 className="w-4 h-4 text-[var(--aura-accent)]" />,
        run: () => {
          if (activePlaylistId) void applySmartDjSort(activePlaylistId);
        },
      },
      {
        id: 'cmd-slowed',
        label: `Toggle Slowed + Reverb (${dsp.slowedReverb ? 'ON' : 'OFF'})`,
        subtitle: '0.85x dreamy tape speed + lush studio hall convolution reverb',
        icon: <Sliders className="w-4 h-4 text-violet-400" />,
        run: () => updateDsp({ slowedReverb: !dsp.slowedReverb }),
      },
      {
        id: 'cmd-nightcore',
        label: `Toggle Nightcore 1.2x (${dsp.nightcore ? 'ON' : 'OFF'})`,
        subtitle: 'Pitch-unlocked 1.20x high-energy club playback',
        icon: <Sparkles className="w-4 h-4 text-pink-400" />,
        run: () => updateDsp({ nightcore: !dsp.nightcore }),
      },
      {
        id: 'cmd-8d',
        label: `Toggle 8D Spatial Audio (${dsp.spatial8D ? 'ON' : 'OFF'})`,
        subtitle: 'Automated LFO binaural 3D orbit panning',
        icon: <Disc3 className="w-4 h-4 text-cyan-400" />,
        run: () => updateDsp({ spatial8D: !dsp.spatial8D }),
      },
      {
        id: 'cmd-tiktok',
        label: 'Open TikTok Music Player & Audio/Video Downloader',
        subtitle: 'Paste any TikTok URL or search viral TikTok sounds to DJ-mix & download .m4a/.mp4',
        icon: <Music2 className="w-4 h-4 text-pink-400" />,
        run: () => setTiktokModalOpen(true),
      },
      {
        id: 'cmd-favorites',
        label: 'Open Favorite / Liked Songs',
        subtitle: 'View and DJ-mix all your liked tracks',
        icon: <Heart className="w-4 h-4 text-rose-400" />,
        run: () => openFavoritesView(),
      },
      {
        id: 'cmd-sponsorblock',
        label: `Toggle SponsorBlock Auto-Skip (${sponsorBlockEnabled ? 'ON' : 'OFF'})`,
        subtitle: 'Automatically skip non-music intros, skits & sponsor segments in YouTube tracks',
        icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
        run: () => setSponsorBlockEnabled(!sponsorBlockEnabled),
      },
      {
        id: 'cmd-updater',
        label: 'Open Auto-Update, Smart Plugins & Backup Hub',
        subtitle: 'Check for app updates, configure GitHub/Server feed, backup .auramix.json',
        icon: <RefreshCw className="w-4 h-4 text-indigo-400" />,
        run: () => setSettingsModalOpen(true, 'updater'),
      },
      {
        id: 'cmd-lyrics',
        label: 'Open Liner Full-Screen Reactive Lyrics (WebGL2)',
        subtitle: '60fps fluid mesh shader + syllable-synced kinetic lyrics',
        icon: <Sparkles className="w-4 h-4 text-amber-300" />,
        run: () => setLyricsOpen(true),
      },
      {
        id: 'cmd-sync',
        label: 'Import Spotify or YouTube Music Playlist URL',
        subtitle: 'Live SSE smart track matcher & incremental playlist sync',
        icon: <Link2 className="w-4 h-4 text-[#1DB954]" />,
        run: () => setSyncModalOpen(true),
      },
      {
        id: 'cmd-jam',
        label: 'Open Real-Time Jam Listening Room',
        subtitle: 'Host or join a WebSocket synchronized DJ session',
        icon: <Radio className="w-4 h-4 text-emerald-400" />,
        run: () => setRightPanel('jam'),
      },
      {
        id: 'cmd-vault',
        label: 'Open Offline Vault & Storage Manager',
        subtitle: 'Inspect OPFS / IndexedDB cached audio, lyrics & waveforms',
        icon: <Download className="w-4 h-4 text-sky-400" />,
        run: () => setVaultModalOpen(true),
      },
      {
        id: 'cmd-wrapped',
        label: 'View Your Local Wrapped Analytics',
        subtitle: 'Top tracks, artists, hourly heatmap & Camelot signature',
        icon: <BarChart3 className="w-4 h-4 text-[#1DB954]" />,
        run: () => setWrappedModalOpen(true),
      },
    ];

    for (const pl of playlists) {
      base.push({
        id: `pl-${pl.id}`,
        label: `Jump to Playlist: ${pl.name}`,
        subtitle: `${pl.tracks.length} tracks • ${pl.mixMode ? 'Mixed playlist' : 'Standard'}`,
        icon: <ListMusic className="w-4 h-4 text-zinc-300" />,
        run: () => selectPlaylist(pl.id),
      });
    }

    const q = query.trim().toLowerCase();
    if (!q) return base;

    const filtered = base.filter(
      (a) => a.label.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q)
    );

    if (/^https?:\/\/|^spotify:/i.test(query.trim())) {
      filtered.unshift({
        id: 'resolve-url',
        label: `Resolve & Play/Import Link: ${query.trim()}`,
        subtitle: 'Universal YouTube / YT Music / Spotify resolver',
        icon: <Link2 className="w-4 h-4 text-[#1DB954]" />,
        run: () => void resolveUrlAndAct(query.trim()),
      });
    } else {
      filtered.unshift({
        id: 'search-universal',
        label: `Search Universal Catalog for "${query.trim()}"`,
        subtitle: 'YouTube Music + Spotify Smart Matcher + YouTube',
        icon: <Search className="w-4 h-4 text-[#1DB954]" />,
        run: () => void performSearch(query.trim()),
      });
    }

    return filtered;
  }, [
    query,
    playlists,
    activePlaylistId,
    dsp,
    applySmartDjSort,
    updateDsp,
    setLyricsOpen,
    setSyncModalOpen,
    setRightPanel,
    setVaultModalOpen,
    setWrappedModalOpen,
    selectPlaylist,
    resolveUrlAndAct,
    performSearch,
  ]);

  if (!commandPaletteOpen) return null;

  const executeItem = (item: PaletteAction | undefined) => {
    if (!item) return;
    setCommandPaletteOpen(false);
    item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="w-full max-w-xl aura-glass-strong rounded-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
          <Command className="w-4 h-4 text-[var(--aura-accent)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(actions.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                executeItem(actions[selectedIdx]);
              }
            }}
            placeholder="Type a command, search any track, or paste a Spotify / YouTube link..."
            className="flex-1 bg-transparent text-sm text-white placeholder-zinc-400 outline-none"
          />
          <button
            onClick={() => setCommandPaletteOpen(false)}
            className="text-zinc-400 hover:text-white p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {actions.map((item, idx) => (
            <button
              key={item.id}
              onMouseEnter={() => setSelectedIdx(idx)}
              onClick={() => executeItem(item)}
              className={`w-full px-4 py-2.5 flex items-center gap-3 text-left transition ${
                idx === selectedIdx ? 'bg-white/10 text-white' : 'text-zinc-300 hover:bg-white/5'
              }`}
            >
              <div className="w-8 h-8 rounded-lg bg-[#242424] flex items-center justify-center shrink-0">
                {item.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium truncate">{item.label}</div>
                <div className="text-xs text-zinc-400 truncate">{item.subtitle}</div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
