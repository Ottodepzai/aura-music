import { profileStorage } from './storage/profile';
import type { AppUpdateStatus, DiscordPresenceStatus, SponsorSegment, Track } from '@auramix/shared';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { DualDeckAudioEngine } from './audio/DualDeckAudioEngine';
import {
  analyzeDroppedAudioFiles,
  analyzeStreamTrackInBackground,
} from './audio/clientAnalyzer';
import {
  getGlobalAudioEngine,
  registerOfflineUrlResolver,
  resolvePlayableTrackUrl,
  setGlobalAudioEngine,
} from './audio/engineSingleton';
import { CommandPalette } from './components/CommandPalette';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';
import { DspVibePopover } from './components/DspVibePopover';
import { FavoritesView } from './components/FavoritesView';
import { JamRoomDrawer } from './components/JamRoomDrawer';
import { LeftSidebar } from './components/LeftSidebar';
import { LyricsOverlay } from './components/LyricsOverlay';
import { MobileBottomNav } from './components/MobileBottomNav';
import { MobileConnectModal } from './components/MobileConnectModal';
import { NebulaStage } from './components/NebulaStage';
import { OfflineVaultModal } from './components/OfflineVaultModal';
import { PipMiniPlayer } from './components/PipMiniPlayer';
import { PlayerBar } from './components/PlayerBar';
import { PlaylistMixView } from './components/PlaylistMixView';
import { QueueDrawer } from './components/QueueDrawer';
import { NowPlayingPanel } from './components/NowPlayingPanel';
import { RadioBuilder } from './components/RadioBuilder';
import { SaveTrackToPlaylist } from './components/SaveTrackToPlaylist';
import { SearchResultsView } from './components/SearchResultsView';
import { SettingsUpdateModal } from './components/SettingsUpdateModal';
import { StreamSwapModal } from './components/StreamSwapModal';
import { SyncImportModal, looksLikeSyncUrl } from './components/SyncImportModal';
import { TikTokStudioModal } from './components/TikTokStudioModal';
import { TimersPopover } from './components/TimersPopover';
import { TopBar } from './components/TopBar';
import { TransitionStudio } from './components/TransitionStudio';
import { WrappedModal } from './components/WrappedModal';
import {
  getOfflineAudioObjectUrl,
  listOfflineVaultSummary,
  markPlaylistSavedOffline,
  saveTrackToOfflineVault,
} from './storage/offlineVault';
import { readSavedLyricsOffset, registerAudioBridge, useAuraStore } from './store/useAuraStore';
import { tx } from './utils/i18n';
import { flushListenBrainzQueue, notifyListenBrainzPlayingNow, recordListenBrainzScrobble } from './utils/listenbrainz';
import { syncAuraThemeVariables } from './utils/themeEngine';

/** Generates a tiny 80x80 static film-grain PNG tile once (0.0ms GPU cost vs live SVG feTurbulence) */
function createStaticGrainDataUrl(): string {
  if (typeof document === 'undefined') return '';
  const c = document.createElement('canvas');
  c.width = 80;
  c.height = 80;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(80, 80);
  const d = img.data;
  let seed = 0x9e3779b9;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = (seed >>> 24) & 0xff;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

export const App: React.FC = () => {
  const {
    fetchPlaylists,
    centerView,
    rightPanel,
    statusToast,
    showToast,
    currentTrackId,
    currentCoverUrl,
    nextQueueTrackId,
    nextCoverUrl,
    themePreset,
    reduceMotion,
    isPlaying,
    isTransitioning,
    discordRpcEnabled,
    discordClientId,
    queueLen,
    vibeRadioEnabled,
    sponsorBlockEnabled,
    sessionResumeEnabled,
    shuffle,
    repeatMode,
    updateStatus,
    language,
    mobileLibraryOpen,
    setMobileLibraryOpen,
    setRightPanel,
    vaultModalOpen,
  } = useAuraStore(
    useShallow((s) => ({
      fetchPlaylists: s.fetchPlaylists,
      centerView: s.centerView,
      rightPanel: s.rightPanel,
      statusToast: s.statusToast,
      showToast: s.showToast,
      currentTrackId: s.currentTrack?.id ?? null,
      currentCoverUrl: s.currentTrack?.coverUrl ?? null,
      nextQueueTrackId: s.queue[0]?.id ?? null,
      nextCoverUrl: s.queue[0]?.coverUrl ?? null,
      themePreset: s.themePreset,
      reduceMotion: s.reduceMotion,
      isPlaying: s.isPlaying,
      isTransitioning: s.isTransitioning,
      discordRpcEnabled: s.discordRpcEnabled,
      discordClientId: s.discordClientId,
      queueLen: s.queue.length,
      vibeRadioEnabled: s.vibeRadioEnabled,
      sponsorBlockEnabled: s.sponsorBlockEnabled,
      sessionResumeEnabled: s.sessionResumeEnabled,
      shuffle: s.shuffle,
      repeatMode: s.repeatMode,
      updateStatus: s.updateStatus,
      language: s.language,
      mobileLibraryOpen: s.mobileLibraryOpen,
      setMobileLibraryOpen: s.setMobileLibraryOpen,
      setRightPanel: s.setRightPanel,
      vaultModalOpen: s.vaultModalOpen,
    }))
  );

  const grainDataUrl = useMemo(() => createStaticGrainDataUrl(), []);

  const syncVaultFlags = async () => {
    try {
      const summary = await listOfflineVaultSummary();
      useAuraStore.getState().refreshOfflineFlags(
        summary.trackRecords.map((r) => r.id),
        summary.playlistIds
      );
    } catch {
      // ignore
    }
  };

  const handleSaveTrackOffline = async (track: Track) => {
    const lang = useAuraStore.getState().language;
    showToast(
      tx(
        lang,
        `Đang lưu "${track.title}" vào Kho Ngoại tuyến...`,
        `Saving "${track.title}" to Offline Vault...`
      )
    );
    try {
      await saveTrackToOfflineVault(track);
      await syncVaultFlags();
      showToast(
        tx(
          lang,
          `✓ Đã lưu "${track.title}" để nghe không cần mạng!`,
          `✓ Saved "${track.title}" for zero-network offline playback!`
        )
      );
    } catch {
      showToast(
        tx(
          lang,
          `Không thể lưu ngoại tuyến "${track.title}"`,
          `Failed to cache "${track.title}" offline`
        )
      );
    }
  };

  const handleSavePlaylistOffline = async (playlistId: string) => {
    const lang = useAuraStore.getState().language;
    const pl = useAuraStore.getState().playlists.find((p) => p.id === playlistId);
    if (!pl || pl.tracks.length === 0) return;
    showToast(
      tx(
        lang,
        `Đang lưu ${pl.tracks.length} bài từ "${pl.name}" vào Kho Ngoại tuyến...`,
        `Caching ${pl.tracks.length} tracks from "${pl.name}" to Offline Vault...`
      )
    );
    const tracks = [...new Map(pl.tracks.filter(t => t.source !== 'local').map(t => [t.id, t])).values()];
    let failed = 0;
    let next = 0;
    async function saveNext() {
      while (next < tracks.length) {
        const track = tracks[next++]!;
        try { await saveTrackToOfflineVault(track); }
        catch { failed++; }
      }
    }
    await Promise.all([saveNext(), saveNext()]);
    if (!failed) await markPlaylistSavedOffline(playlistId);
    await syncVaultFlags();
    showToast(failed
      ? tx(lang, `Còn ${failed} bài chưa lưu được. Bấm tải lại để tiếp tục.`, `${failed} tracks still need downloading. Retry to continue.`)
      : tx(lang, `✓ Danh sách "${pl.name}" đã sẵn sàng ngoại tuyến!`, `✓ Playlist "${pl.name}" is ready offline!`));
  };

  const handleDropLocalFiles = async (files: FileList) => {
    const lang = useAuraStore.getState().language;
    showToast(
      tx(
        lang,
        'Đang phân tích tệp nhạc (BPM, Khóa Camelot & Điểm chuyển nhạc)...',
        'Analyzing dropped local audio (BPM, Camelot Key & smartCueOut)...'
      )
    );
    const tracks = await analyzeDroppedAudioFiles(files);
    if (tracks.length > 0) {
      useAuraStore.getState().addLocalTracks(tracks);
    }
  };

  const [leftWidth, setLeftWidth] = useState(268);
  const [rightWidth, setRightWidth] = useState(352);
  const [viewportWidth, setViewportWidth] = useState(
    typeof window !== 'undefined' ? window.innerWidth : 1440
  );
  const dragSideRef = useRef<'left' | 'right' | null>(null);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [fallbackFloatingPip, setFallbackFloatingPip] = useState(false);
  const [resyncPlaylistId, setResyncPlaylistId] = useState<string | null>(null);

  // Keep Jam Room WebSocket, NTP drift clock, and ?jam=CODE invite detection alive at App root
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void import('./services/jamClient').then((mod) => {
      cleanup = mod.initJamClientLifecycle();
    });
    return () => cleanup?.();
  }, []);

  // PWA Share Target / shared music link deep-link (?url= / ?text= / ?title=)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const raw = [params.get('url'), params.get('text'), params.get('title')].filter(Boolean).join('\n');
    if (!raw) return;
    const candidates = raw.match(/(?:https?:\/\/[^\s<>"']+|spotify:(?:track|album|playlist):[A-Za-z0-9]+)/gi) ?? [];
    const link = candidates.map((c) => c.replace(/[),.;!?\]]+$/, '')).find((c) => looksLikeSyncUrl(c));
    if (!link) return;
    const st = useAuraStore.getState();
    st.setPendingSyncUrl(link);
    st.setSyncModalOpen(true);
    params.delete('url');
    params.delete('text');
    params.delete('title');
    const cleaned = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${cleaned ? `?${cleaned}` : ''}${window.location.hash}`);
  }, []);

  // Flush offline-queued ListenBrainz scrobbles on load and whenever the network returns
  useEffect(() => {
    void flushListenBrainzQueue();
    const onOnline = () => {
      void flushListenBrainzQueue();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  // Living Dynamic Accent Engine: updates CSS custom properties ONCE per track/theme change  // (never spams :root style recalculations mid-animation!)
  useEffect(() => {
    void syncAuraThemeVariables({
      preset: themePreset,
      currentCoverUrl,
      nextCoverUrl,
      reduceMotion,
    });
  }, [themePreset, currentCoverUrl, nextCoverUrl, reduceMotion]);

  const handleTogglePip = async () => {
    const st = useAuraStore.getState();
    const lang = st.language;

    if (pipWindow) {
      pipWindow.close();
      setPipWindow(null);
      st.setPipActive(false);
      showToast(tx(lang, 'Đã đóng Mini-Player nổi', 'Closed Floating Mini-Player'));
      return;
    }
    if (fallbackFloatingPip) {
      setFallbackFloatingPip(false);
      st.setPipActive(false);
      showToast(tx(lang, 'Đã đóng Mini-Player nổi', 'Closed Floating Mini-Player'));
      return;
    }

    if (!st.currentTrack) {
      const firstPl = st.playlists.find((p) => p.tracks.length > 0);
      if (firstPl?.tracks[0]) {
        useAuraStore.setState({
          currentTrack: firstPl.tracks[0],
          duration: firstPl.tracks[0].duration || 0,
          queue: firstPl.tracks.slice(1),
          activePlaylistContextId: firstPl.id,
        });
      } else {
        showToast(
          tx(
            lang,
            'Hãy chọn một bài nhạc trước khi bật Mini-Player',
            'Select a song first to launch Mini-Player'
          )
        );
        return;
      }
    }

    const isElectron =
      typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent);

    if (!isElectron && window.documentPictureInPicture) {
      try {
        const win = await window.documentPictureInPicture.requestWindow({
          width: 360,
          height: 215,
        });
        if (win && !win.closed) {
          win.document.body.style.margin = '0';
          win.document.body.style.background = '#05060B';
          win.addEventListener('pagehide', () => {
            setPipWindow(null);
            useAuraStore.getState().setPipActive(false);
          });
          setPipWindow(win);
          st.setPipActive(true);
          showToast(tx(lang, 'Đã mở cửa sổ Mini-Player nổi', 'Floating Mini-Player opened'));
          return;
        }
      } catch {
        // Fall through to in-app floating mini-player
      }
    }

    setFallbackFloatingPip(true);
    st.setPipActive(true);
    showToast(tx(lang, 'Đã bật Mini-Player nổi trên màn hình', 'Floating Mini-Player active'));
  };

  // Initialize Dual-Deck DJ Web Audio Engine + Media Session API
  useEffect(() => {
    const engine = new DualDeckAudioEngine(resolvePlayableTrackUrl, {
      onTelemetry: (telemetry) => {
        useAuraStore.getState().setPlaybackTelemetry(telemetry);
      },
      getNextContext: () => {
        const st = useAuraStore.getState();
        const nextTrack = st.queue[0] ?? null;
        const activePl = st.playlists.find((p) => p.id === st.activePlaylistContextId);
        const mixMode = activePl ? activePl.mixMode : true;
        const pairKey =
          st.currentTrack && nextTrack ? `${st.currentTrack.id}->${nextTrack.id}` : '';
        const transition = (pairKey && activePl?.transitions?.[pairKey]) || null;
        return {
          nextTrack,
          transition,
          mixMode,
          sleepEndOfTrack: st.sleepEndOfTrack,
          abLoop: st.abLoop,
          sponsorBlockEnabled: st.sponsorBlockEnabled,
          sponsorSegments: st.currentSponsorSegments,
        };
      },
      onAdvanceQueue: (nextTrack, liveCurrentTime) => {
        useAuraStore.setState((s) => ({
          currentTrack: nextTrack,
          queue: s.queue.filter((t, idx) => !(idx === 0 && t.id === nextTrack.id)),
          currentTime: liveCurrentTime ?? 0,
          duration: nextTrack.duration || s.duration,
          abLoop: null,
          lyricsOffsetSec: readSavedLyricsOffset(nextTrack),
          outgoingTrack: null,
          incomingTrack: null,
          transitionHeld: false,
        }));
      },
      onPromoteMidMix: (promotedTrack) => {
        useAuraStore.setState((s) => ({
          currentTrack: promotedTrack,
          outgoingTrack: promotedTrack,
          lyricsOffsetSec: readSavedLyricsOffset(promotedTrack),
          queue: s.queue.filter((t, idx) => !(idx === 0 && t.id === promotedTrack.id)),
        }));
      },
      onTrackEndedNoTransition: () => {
        useAuraStore.getState().playNext({ instantCut: true });
      },
      onRecordHistory: (track, secondsPlayed) => {
        void fetch('/api/stats/play', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            trackId: track.id,
            title: track.title,
            artist: track.artist,
            album: track.album,
            coverUrl: track.coverUrl,
            bpm: track.bpm,
            camelotKey: track.camelotKey,
            secondsPlayed,
            playedAt: new Date().toISOString(),
          }),
        }).catch(() => {});
        recordListenBrainzScrobble(track, secondsPlayed);
      },
      onSleepTriggered: () => {
        engine.fadeOutAndPause(3.5);
        useAuraStore.setState({ isPlaying: false, sleepEndOfTrack: false });
        useAuraStore
          .getState()
          .showToast(
            tx(
              useAuraStore.getState().language,
              'Hẹn giờ ngủ đã dừng phát nhạc êm ái',
              'Sleep timer ended playback gently'
            )
          );
      },
      onSponsorSkipped: (seg) => {
        const fmt = (sec: number) =>
          `${Math.floor(sec / 60)}:${Math.floor(sec % 60).toString().padStart(2, '0')}`;
        useAuraStore
          .getState()
          .showToast(
            tx(
              useAuraStore.getState().language,
              `⚡ SponsorBlock bỏ qua đoạn ngoài nhạc (${fmt(seg.start)} → ${fmt(seg.end)})`,
              `⚡ SponsorBlock skipped non-music segment (${fmt(seg.start)} → ${fmt(seg.end)})`
            )
          );
      },
      onPlaybackStarted: () => {
        const st = useAuraStore.getState();
        st.recordPlaybackStarted();
        void notifyListenBrainzPlayingNow(st.currentTrack);
      },
      onPlaybackError: (track, message) => {
        useAuraStore.getState().handlePlaybackFailure(track, message);
      },
    });

    setGlobalAudioEngine(engine);

    engine.bindMediaSessionHandlers({
      onPlay: () => useAuraStore.getState().togglePlayPause(),
      onPause: () => useAuraStore.getState().togglePlayPause(),
      onPrev: () => useAuraStore.getState().playPrev(),
      onNext: () => useAuraStore.getState().playNext(),
      onSeek: (sec) => useAuraStore.getState().seekTo(sec),
    });

    registerAudioBridge({
      loadAndPlay: (track) => {
        void engine.loadAndPlay(track);
      },
      canLiveMixNow: () => {
        return engine.canLiveMixNow();
      },
      mixToTrackNow: (track, opts) => {
        return engine.mixToTrackNow(track, opts);
      },
      setManualTransitionMix: (ratio) => {
        engine.setManualTransitionMix(ratio);
      },
      toggleTransitionHold: () => {
        return engine.toggleTransitionHold();
      },
      completeTransitionNow: () => {
        engine.completeTransitionNow();
      },
      triggerLiveTransitionFx: (fx) => {
        engine.triggerLiveTransitionFx(fx);
      },
      togglePlay: (fallbackTrack) => {
        engine.togglePlay(fallbackTrack);
      },
      seek: (sec) => {
        engine.seek(sec);
      },
      setVolume: (vol) => {
        engine.setVolume(vol);
      },
      syncDsp: (dspState) => {
        engine.syncDsp(dspState);
      },
      syncTrackAnalysis: (streamId, analysis) => {
        engine.syncTrackAnalysis(streamId, analysis);
      },
      jumpToTransitionPreview: () => {
        return engine.jumpToTransitionPreview();
      },
      auditionTransition: (fromTrack, toTrack, config) => {
        void engine.auditionTransition(fromTrack, toTrack, config);
      },
      stopAudition: () => {
        engine.stopAudition();
      },
    });

    registerOfflineUrlResolver(getOfflineAudioObjectUrl);
    const bootState = useAuraStore.getState();
    engine.setVolume(bootState.isMuted ? 0 : bootState.volume);
    engine.syncDsp(bootState.dsp);
    void fetchPlaylists();
    void bootState.fetchFavorites();
    void syncVaultFlags();
    const backfillRefresh = setTimeout(() => {
      void fetchPlaylists();
    }, 3000);

    return () => {
      clearTimeout(backfillRefresh);
      setGlobalAudioEngine(null);
      engine.destroy();
    };
  }, [fetchPlaylists]);

  // Run full-duration Web Audio PCM analysis in background Web Worker (deferred away from transitions)
  useEffect(() => {
    const st = useAuraStore.getState();
    const cur = st.currentTrack;
    if (cur && !cur.analyzed) {
      void analyzeStreamTrackInBackground(cur, (analysis) => {
        useAuraStore.getState().applyRealTrackAnalysis(cur.streamId, analysis);
      });
    }
    const nextInQueue = st.queue[0];
    if (nextInQueue && !nextInQueue.analyzed) {
      void analyzeStreamTrackInBackground(nextInQueue, (analysis) => {
        useAuraStore.getState().applyRealTrackAnalysis(nextInQueue.streamId, analysis);
      });
    }
  }, [currentTrackId, nextQueueTrackId]);

  // Pre-decode upcoming cover bitmaps in background so avatar transitions NEVER stall main-thread image decode!
  useEffect(() => {
    const st = useAuraStore.getState();
    const urls = [
      st.currentTrack?.coverUrl,
      st.incomingTrack?.coverUrl,
      st.queue[0]?.coverUrl,
      st.queue[1]?.coverUrl,
    ].filter((u): u is string => Boolean(u));
    for (const u of urls) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      img.src = u;
    }
  }, [currentTrackId, nextQueueTrackId, isTransitioning]);

  // Automatic Live Discord Rich Presence IPC Broadcast (track, play/pause, & DJ transition state)
  useEffect(() => {
    const timer = setTimeout(() => {
      const st = useAuraStore.getState();
      const tr = st.currentTrack;
      void fetch('/api/discord/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: st.discordRpcEnabled,
          clientId: st.discordClientId || undefined,
          title: tr?.title,
          artist: tr?.artist,
          album: tr?.album,
          coverUrl: tr?.coverUrl,
          externalUrl: tr?.externalUrl,
          bpm: tr?.bpm,
          camelotKey: tr?.camelotKey,
          isPlaying: st.isPlaying,
          currentTime: st.currentTime,
          duration: st.duration || tr?.duration || 0,
          isTransitioning: st.isTransitioning,
          incomingTitle: st.incomingTrack?.title,
        }),
      })
        .then((r) => (r.ok ? (r.json() as Promise<DiscordPresenceStatus>) : null))
        .then((status) => {
          if (status) useAuraStore.getState().setDiscordStatus(status);
        })
        .catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [currentTrackId, isPlaying, isTransitioning, discordRpcEnabled, discordClientId]);

  // SponsorBlock Segment Fetcher for Current Track
  useEffect(() => {
    const st = useAuraStore.getState();
    st.setCurrentSponsorSegments([]);
    if (!sponsorBlockEnabled || !st.currentTrack?.streamId) return;
    const vid = st.currentTrack.streamId;
    if (vid.startsWith('demo:') || vid.startsWith('local:')) return;

    let cancelled = false;
    void fetch(`/api/sponsorblock/${encodeURIComponent(vid)}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ segments?: SponsorSegment[] }>) : null))
      .then((data) => {
        if (!cancelled && data?.segments) {
          useAuraStore.getState().setCurrentSponsorSegments(data.segments);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentTrackId, sponsorBlockEnabled]);

  // Endless Vibe Auto-Radio Top-Up Watcher (ensures queue never runs dry during continuous DJ mixes)
  useEffect(() => {
    if (!isPlaying || !vibeRadioEnabled || queueLen > 1) return;
    const t = setTimeout(() => {
      void useAuraStore.getState().topUpAutoRadioIfNeeded();
    }, 1200);
    return () => clearTimeout(t);
  }, [isPlaying, vibeRadioEnabled, queueLen, currentTrackId]);

  // Session Auto-Resume Persistence
  useEffect(() => {
    if (!sessionResumeEnabled) return;
    const st = useAuraStore.getState();
    if (!st.currentTrack || st.currentTrack.source === 'local') return;
    try {
      profileStorage.setItem(
        'auramix.lastSession',
        JSON.stringify({
          currentTrack: st.currentTrack,
          queue: st.queue.filter((t) => t.source !== 'local').slice(0, 25),
          activePlaylistContextId: st.activePlaylistContextId,
          shuffle: st.shuffle,
          repeatMode: st.repeatMode,
        })
      );
    } catch {
      // ignore quota
    }
  }, [currentTrackId, queueLen, shuffle, repeatMode, sessionResumeEnabled]);

  // Auto-Updater Status Sync + PWA Periodic ServiceWorker Update Check
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const pollUpdater = async () => {
      try {
        const resp = await fetch('/api/updater/status');
        if (resp.ok && !disposed) {
          const status = (await resp.json()) as AppUpdateStatus;
          useAuraStore.getState().setUpdateStatus(status);
          const nextDelay =
            status.phase === 'checking' || status.phase === 'downloading' ? 2500 : 120_000;
          timer = setTimeout(() => void pollUpdater(), nextDelay);
          return;
        }
      } catch {
        // ignore
      }
      if (!disposed) {
        timer = setTimeout(() => void pollUpdater(), 180_000);
      }
    };

    void pollUpdater();

    const pwaTimer = setInterval(() => {
      if ('serviceWorker' in navigator) {
        void navigator.serviceWorker.getRegistrations().then((regs) => {
          for (const r of regs) void r.update().catch(() => {});
        });
      }
    }, 15 * 60_000);

    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      clearInterval(pwaTimer);
    };
  }, []);

  // Global Keyboard Shortcuts & Desktop System Tray / Global Media Hotkey Event Bridge
  useEffect(() => {
    const onDesktopCommand = (ev: Event) => {
      const cmd = (ev as CustomEvent<{ action?: string; payload?: unknown }>).detail?.action;
      const st = useAuraStore.getState();
      if (cmd === 'play-pause') st.togglePlayPause();
      else if (cmd === 'next') st.playNext();
      else if (cmd === 'prev') st.playPrev();
      else if (cmd === 'like' && st.currentTrack) void st.toggleFavorite(st.currentTrack);
      else if (cmd === 'toggle-8d') st.updateDsp({ spatial8D: !st.dsp.spatial8D });
      else if (cmd === 'open-updater') st.setSettingsModalOpen(true, 'updater');
      else if (cmd === 'updater-status') {
        const payload = (ev as CustomEvent<{ payload?: AppUpdateStatus }>).detail?.payload;
        if (payload) st.setUpdateStatus(payload);
      } else if (cmd === 'download-finished') {
        const payload = (
          ev as CustomEvent<{
            payload?: { ok?: boolean; filename?: string; state?: string };
          }>
        ).detail?.payload;
        if (payload?.ok) {
          st.showToast(
            tx(
              st.language,
              `✓ Đã tải xong "${payload.filename}" vào thư mục Downloads!`,
              `✓ Downloaded "${payload.filename}" to your Downloads folder!`
            )
          );
        } else if (payload && payload.state !== 'cancelled') {
          st.showToast(
            tx(
              st.language,
              `Không thể tải tệp "${payload.filename || 'âm thanh'}". Vui lòng thử lại.`,
              `Could not download "${payload.filename || 'audio'}". Please try again.`
            )
          );
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const st = useAuraStore.getState();
      const eng = getGlobalAudioEngine();
      const liveTime = eng ? eng.getActiveCurrentTime() : st.currentTime;
      const dur = Math.max(1, st.duration || st.currentTrack?.duration || 1);

      switch (e.key) {
        case ' ':
          e.preventDefault();
          st.togglePlayPause();
          break;
        case 'ArrowRight':
          e.preventDefault();
          st.seekTo(Math.min(dur - 0.5, liveTime + (e.shiftKey ? 15 : 5)));
          break;
        case 'ArrowLeft':
          e.preventDefault();
          st.seekTo(Math.max(0, liveTime - (e.shiftKey ? 15 : 5)));
          break;
        case 'ArrowUp':
          e.preventDefault();
          st.setVolume(Math.min(1, (st.isMuted ? 0 : st.volume) + 0.05));
          break;
        case 'ArrowDown':
          e.preventDefault();
          st.setVolume(Math.max(0, (st.isMuted ? 0 : st.volume) - 0.05));
          break;
        case 'm':
        case 'M':
          st.toggleMute();
          break;
        case 'l':
        case 'L':
          if (st.currentTrack) void st.toggleFavorite(st.currentTrack);
          break;
        case 'n':
        case 'N':
          st.playNext();
          break;
        case 'p':
        case 'P':
          st.playPrev();
          break;
        case 'f':
        case 'F':
          st.setLyricsOpen(!st.lyricsOpen);
          break;
        case 'v':
        case 'V':
          st.setNebulaStageOpen(!st.nebulaStageOpen);
          break;
        case '8':
          st.updateDsp({ spatial8D: !st.dsp.spatial8D });
          break;
        case 'e':
        case 'E':
          st.setDspPopoverOpen(!st.dspPopoverOpen);
          break;
        case 'q':
        case 'Q':
          st.setRightPanel('queue');
          break;
        case 'b':
        case 'B':
          st.cycleAbLoop();
          break;
        case 't':
        case 'T':
          st.setTiktokModalOpen(!st.tiktokModalOpen);
          break;
        case 's':
        case 'S': {
          const next = !st.shuffle;
          st.toggleShuffle();
          st.showToast(
            tx(
              st.language,
              next ? '🔀 Đã bật phát ngẫu nhiên' : '➡️ Đã tắt phát ngẫu nhiên',
              next ? '🔀 Shuffle on' : '➡️ Shuffle off'
            )
          );
          break;
        }
        case 'r':
        case 'R': {
          const next = st.repeatMode === 'off' ? 'all' : st.repeatMode === 'all' ? 'one' : 'off';
          st.cycleRepeatMode();
          st.showToast(
            tx(
              st.language,
              next === 'all'
                ? '🔁 Lặp toàn bộ hàng chờ'
                : next === 'one'
                  ? '🔂 Lặp lại một bài'
                  : 'Lặp: Tắt',
              next === 'all' ? '🔁 Repeat all' : next === 'one' ? '🔂 Repeat one' : 'Repeat: Off'
            )
          );
          break;
        }
        case '[':
        case ']': {
          const delta = e.key === ']' ? 0.05 : -0.05;
          const rate = Number(Math.max(0.75, Math.min(1.5, (st.dsp.playbackRate || 1) + delta)).toFixed(2));
          st.updateDsp({ playbackRate: rate });
          st.showToast(
            tx(st.language, `Tốc độ phát: ${rate.toFixed(2)}×`, `Playback speed: ${rate.toFixed(2)}×`)
          );
          break;
        }
        case '0': {
          st.updateDsp({ playbackRate: 1.0 });
          st.showToast(
            tx(st.language, 'Tốc độ phát: 1.00× (chuẩn)', 'Playback speed: 1.00× (normal)')
          );
          break;
        }
        case '?':
          st.setSettingsModalOpen(true, 'shortcuts');
          break;
      }
    };

    window.addEventListener('auramix:desktop-command', onDesktopCommand);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('auramix:desktop-command', onDesktopCommand);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragSideRef.current) return;
      if (dragSideRef.current === 'left') {
        setLeftWidth(Math.max(220, Math.min(400, e.clientX - 14)));
      } else if (dragSideRef.current === 'right') {
        setRightWidth(Math.max(304, Math.min(520, window.innerWidth - e.clientX - 14)));
      }
    };
    const onUp = () => {
      dragSideRef.current = null;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  useEffect(() => {
    void syncVaultFlags();
  }, [vaultModalOpen]);

  const clampedLeftWidth = Math.min(
    leftWidth,
    Math.max(216, Math.floor(viewportWidth * (rightPanel !== 'none' ? 0.185 : 0.25)))
  );
  const clampedRightWidth = Math.min(
    rightWidth,
    Math.max(280, Math.floor(viewportWidth * 0.235))
  );
  const rightPanelContent = rightPanel === 'nowPlaying' ? <NowPlayingPanel />
    : rightPanel === 'queue' ? <QueueDrawer />
      : rightPanel === 'transition' ? <TransitionStudio /> : <JamRoomDrawer />;

  return (
    <div
      className="relative h-full w-full max-w-full flex flex-col gap-1.5 md:gap-2.5 px-1.5 md:px-2.5 pt-[max(6px,env(safe-area-inset-top))] md:pt-2.5 pb-[calc(58px+env(safe-area-inset-bottom))] md:pb-2.5 overflow-hidden text-white"
      style={{ backgroundColor: 'var(--aura-bg)' }}
    >
      {/* Subtle Matte Studio Noir Cover-Harmonized Ambient Wash (0ms Gaussian blur cost) */}
      <div
        className="pointer-events-none fixed inset-0 z-0 transition-opacity duration-1000"
        style={{
          background:
            'radial-gradient(620px circle at 10% 6%, var(--aura-glow-1), transparent 72%), radial-gradient(640px circle at 90% 94%, var(--aura-glow-2), transparent 72%)',
        }}
      />

      {/* Pre-Baked Static 2% Architectural Film-Grain Tile (0ms GPU cost vs live feTurbulence) */}
      {grainDataUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 opacity-[0.022] z-[1]"
          style={{ backgroundImage: `url(${grainDataUrl})`, backgroundRepeat: 'repeat' }}
        />
      )}

      <TopBar />

      <div className="relative z-10 flex-1 min-h-0 w-full max-w-full flex gap-2 overflow-hidden">
        <div
          style={{ width: `${clampedLeftWidth}px` }}
          className="hidden md:block h-full shrink-0 min-w-0 overflow-hidden"
        >
          <LeftSidebar onDropLocalFiles={(files) => void handleDropLocalFiles(files)} />
        </div>

        <div
          onMouseDown={() => {
            dragSideRef.current = 'left';
          }}
          className="hidden md:block w-1 hover:bg-[var(--aura-accent)]/60 rounded-full cursor-col-resize transition shrink-0"
        />

        <div className="flex-1 min-w-0 h-full overflow-hidden">
          {centerView === 'playlist' ? (
            <PlaylistMixView
              onSaveTrackOffline={(t) => void handleSaveTrackOffline(t)}
              onSavePlaylistOffline={(id) => void handleSavePlaylistOffline(id)}
              onDropLocalFiles={(files) => void handleDropLocalFiles(files)}
              onResyncPlaylist={(id) => setResyncPlaylistId(id)}
            />
          ) : centerView === 'radio' ? (
            <RadioBuilder />
          ) : centerView === 'favorites' ? (
            <FavoritesView onSaveTrackOffline={(t) => void handleSaveTrackOffline(t)} />
          ) : (
            <SearchResultsView
              mode={centerView}
              onSaveTrackOffline={(t) => void handleSaveTrackOffline(t)}
            />
          )}
        </div>

        {rightPanel !== 'none' && viewportWidth >= 768 && (
          <>
            <div
              onMouseDown={() => {
                dragSideRef.current = 'right';
              }}
              className="hidden lg:block w-1 hover:bg-[var(--aura-accent)]/60 rounded-full cursor-col-resize transition shrink-0"
            />
            <div
              style={{ width: `${clampedRightWidth}px` }}
              className="hidden md:block h-full shrink-0 min-w-0 overflow-hidden"
            >
              {rightPanelContent}
            </div>
          </>
        )}
      </div>

      {/* Mobile Slide-Over Library Drawer (iPhone & Android < 768px) */}
      {mobileLibraryOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex"
          onClick={() => setMobileLibraryOpen(false)}
        >
          <div
            className="w-[min(86vw,340px)] h-full p-2 pt-[max(8px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <LeftSidebar onDropLocalFiles={(files) => void handleDropLocalFiles(files)} />
          </div>
        </div>
      )}

      {/* Mobile Slide-Over Right Panel Sheet (Queue, Transition Studio, Jam Room on < 768px) */}
      {rightPanel !== 'none' && viewportWidth < 768 && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex justify-end"
          onClick={() => setRightPanel('none')}
        >
          <div
            className="w-[min(92vw,380px)] h-full p-2 pt-[max(8px,env(safe-area-inset-top))] pb-[max(12px,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            {rightPanelContent}
          </div>
        </div>
      )}

      <PlayerBar onTogglePip={() => void handleTogglePip()} />
      <MobileBottomNav />
      <MobileConnectModal />

      <LyricsOverlay />
      <NebulaStage />
      <PipMiniPlayer
        pipWindow={pipWindow}
        fallbackFloating={fallbackFloatingPip}
        onClose={() => {
          setFallbackFloatingPip(false);
          useAuraStore.getState().setPipActive(false);
        }}
      />
      <DspVibePopover />
      <TimersPopover />
      <OfflineVaultModal onVaultChanged={syncVaultFlags} />
      <SyncImportModal
        resyncPlaylistId={resyncPlaylistId}
        onClearResyncTarget={() => setResyncPlaylistId(null)}
      />
      <StreamSwapModal />
      <WrappedModal />
      <SettingsUpdateModal />
      <TikTokStudioModal />
      <CommandPalette />
      <ConfirmDeleteModal />
      <SaveTrackToPlaylist />

      {/* Live Ready-to-Install Update Pill Banner */}
      {updateStatus?.phase === 'downloaded' && (
        <div className="fixed top-15 right-3 md:right-4 z-50 px-3.5 py-2.5 rounded-2xl bg-emerald-400 text-black font-bold text-xs shadow-2xl flex items-center gap-3 max-w-[calc(100vw-24px)]">
          <span className="truncate">
            {tx(
              language,
              `🎉 Bản cập nhật AuraMix v${updateStatus.availableVersion} đã tải xong!`,
              `🎉 AuraMix v${updateStatus.availableVersion} update is ready!`
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              void fetch('/api/updater/install', { method: 'POST' }).catch(() => {});
            }}
            className="px-3 py-1 rounded-full bg-black text-white font-extrabold text-[11px] hover:bg-zinc-900 transition shrink-0"
          >
            {tx(language, 'Khởi động lại & Cập nhật', 'Restart & Update')}
          </button>
        </div>
      )}

      {statusToast && (
        <div className="fixed bottom-[138px] md:bottom-[92px] left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full aura-accent-btn font-bold text-xs shadow-2xl pointer-events-none max-w-[92vw] truncate">
          {statusToast}
        </div>
      )}
    </div>
  );
};

export default App;
