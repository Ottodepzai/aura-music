import { profileStorage } from '../storage/profile';
import {
  craftSignatureMixSet,
  createPresetTransition,
  deduplicatePlaylistTracks,
  DJ_SET_ARCS,
  getHarmonicCompatibility,
  smartDjSortTracks,
  type AbLoopRange,
  type AlchemyRecipe,
  type AppUpdateStatus,
  type AuraThemePreset,
  type ClickMixStyle,
  type DiscordPresenceStatus,
  type DjSetArcId,
  type DspState,
  type EqPresetName,
  type JamRoomState,
  type LyricsTranslationLang,
  type PlayHistoryEntry,
  type Playlist,
  type ReplayMixResponse,
  type ResolvedResource,
  type SponsorSegment,
  type Track,
  type TrackAnalysis,
  type TransitionConfig,
  type TransitionPreset,
} from '@auramix/shared';
import { create } from 'zustand';
import { getSavedAudioBlob, removeTrackFromOfflineVault, saveTrackToOfflineVault } from '../storage/offlineVault';
import { buildKnownTrackMap, findHistoryTrack } from '../utils/historyTracks';
import { getInitialLanguage, tx, type AppLanguage } from '../utils/i18n';
import { prefetchTrackStreams } from '../utils/prefetch';
import { addRecentSearch } from '../utils/recentSearches';
import { normalizeAuraThemePreset } from '../utils/themeEngine';

type SearchViewMode = 'search' | 'lyrics-search';
export type CenterViewMode = 'playlist' | SearchViewMode | 'home' | 'favorites' | 'radio';
export type SettingsModalTab = 'updater' | 'plugins' | 'backup' | 'shortcuts';
export type LibraryFilter = 'all' | 'downloaded' | 'playlists' | 'local';
export type RightPanelMode = 'none' | 'transition' | 'queue' | 'jam' | 'nowPlaying';
export type LyricsVisualStyle = 'fluid' | 'vinyl' | 'minimal';
export type NebulaLayout = 'ambient' | 'lyric_focus';
export type PlaylistSortMode =
  | 'title_asc'
  | 'title_desc'
  | 'artist_asc'
  | 'bpm_asc'
  | 'bpm_desc'
  | 'duration_asc'
  | 'duration_desc'
  | 'camelot'
  | 'date_added_desc'
  | 'reverse';

export const EQ_PRESETS: Record<EqPresetName, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [6.5, 5.5, 4.0, 1.5, 0, -0.5, 0, 1.0, 1.5, 2.0],
  Vocal: [-2.0, -1.5, 0, 2.0, 4.2, 4.5, 3.0, 1.5, 0.5, 0],
  Electronic: [5.0, 4.2, 1.5, -1.0, -1.5, 0.5, 2.5, 4.0, 4.8, 5.2],
  'Lo-Fi': [2.5, 3.0, 2.0, 1.0, -0.5, -2.0, -4.5, -6.5, -8.5, -10.0],
  'Harman Target': [4.2, 3.4, 1.2, -0.8, -0.4, 0.6, 2.4, 3.2, 1.8, 1.2],
  Acoustic: [1.8, 1.4, 0.5, 0.8, 1.6, 2.0, 2.4, 2.8, 2.2, 1.6],
  'Treble Air': [-1.0, -0.5, 0, 0, 0.5, 1.2, 2.8, 4.4, 5.6, 6.2],
  Custom: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

export interface EditingTransitionPair {
  playlistId: string;
  fromTrack: Track;
  toTrack: Track;
  config: TransitionConfig;
}

interface NavEntry {
  view: CenterViewMode;
  playlistId: string | null;
  searchQuery?: string;
}

function buildFavSet(items: readonly Track[]): Set<string> {
  const keys = new Set<string>();
  for (const t of items) {
    keys.add(t.id);
    if (t.streamId) keys.add(t.streamId);
  }
  return keys;
}

function camelotSortValue(key: string | undefined): number {
  const m = /^(\d{1,2})([AB])$/i.exec(key ?? '');
  if (!m) return 999;
  return Number(m[1]) * 2 + (m[2]!.toUpperCase() === 'B' ? 1 : 0);
}

function sortPlaylistTrackList(tracks: Track[], mode: PlaylistSortMode): Track[] {
  const copy = [...tracks];
  const byTitle = (a: Track, b: Track) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' });
  switch (mode) {
    case 'title_asc':
      return copy.sort(byTitle);
    case 'title_desc':
      return copy.sort((a, b) => byTitle(b, a));
    case 'artist_asc':
      return copy.sort(
        (a, b) => a.artist.localeCompare(b.artist, 'vi', { sensitivity: 'base' }) || byTitle(a, b)
      );
    case 'bpm_asc':
      return copy.sort((a, b) => (a.bpm || 120) - (b.bpm || 120) || byTitle(a, b));
    case 'bpm_desc':
      return copy.sort((a, b) => (b.bpm || 120) - (a.bpm || 120) || byTitle(a, b));
    case 'duration_asc':
      return copy.sort((a, b) => (a.duration || 0) - (b.duration || 0) || byTitle(a, b));
    case 'duration_desc':
      return copy.sort((a, b) => (b.duration || 0) - (a.duration || 0) || byTitle(a, b));
    case 'camelot':
      return copy.sort((a, b) => camelotSortValue(a.camelotKey) - camelotSortValue(b.camelotKey) || byTitle(a, b));
    case 'date_added_desc':
      return copy.sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''));
    case 'reverse':
      return copy.reverse();
  }
}

function rebuildPlaylistTransitions(
  playlistId: string,
  tracks: Track[],
  existing: Record<string, TransitionConfig> | undefined
): Record<string, TransitionConfig> {
  const next: Record<string, TransitionConfig> = {};
  for (let i = 1; i < tracks.length; i += 1) {
    const prev = tracks[i - 1]!;
    const cur = tracks[i]!;
    const key = `${prev.id}->${cur.id}`;
    next[key] = existing?.[key] ?? createPresetTransition(playlistId, prev, cur, 'Auto');
  }
  return next;
}

export interface AuraStoreState {
  // Library & Navigation
  playlists: Playlist[];
  activePlaylistId: string | null;
  centerView: CenterViewMode;
  libraryFilter: LibraryFilter;
  navHistory: NavEntry[];
  navIndex: number;
  localTracks: Track[];
  offlineTrackIds: Set<string>;
  offlinePlaylistIds: Set<string>;
  savePlaylistTrack: Track | null;
  setSavePlaylistTrack: (track: Track | null) => void;

  // Search
  searchQuery: string;
  submittedSearchQuery: string;
  searchSource: 'all' | 'ytm' | 'tiktok' | 'youtube' | 'spotify';
  searchResults: Track[];
  searchTikTokResults: Track[] | null;
  isSearching: boolean;
  statusToast: string | null;

  // Playback & Dual-Deck State
  currentTrack: Track | null;
  activePlaylistContextId: string | null;
  queue: Track[];
  isPlaying: boolean;
  isBuffering: boolean;
  consecutiveFailures: number;
  playbackError: { track: Track; message: string } | null;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  activeDeck: 'A' | 'B';
  isTransitioning: boolean;
  transitionHeld: boolean;
  transitionProgress: number;
  activeRecipe: AlchemyRecipe | null;
  outgoingTrack: Track | null;
  incomingTrack: Track | null;
  upcomingTransition: TransitionConfig | null;
  vibeRadioEnabled: boolean;
  clickMixStyle: ClickMixStyle;
  clickMixHotDrop: boolean;

  // Theme & Motion
  themePreset: AuraThemePreset;
  reduceMotion: boolean;
  mixCascadeTick: number;
  deleteTargetPlaylist: Playlist | null;

  // Panels & Modals
  rightPanel: RightPanelMode;
  editingPair: EditingTransitionPair | null;
  commandPaletteOpen: boolean;
  lyricsOpen: boolean;
  lyricsVisualStyle: LyricsVisualStyle;
  nebulaStageOpen: boolean;
  nebulaLayout: NebulaLayout;
  nebulaShowClock: boolean;
  nebulaBackdropOn: boolean;
  nebulaBuddiesOn: boolean;
  nebulaEffectsOn: boolean;
  nebulaQuality: 'low' | 'medium' | 'high';
  showDualLangLyrics: boolean;
  dspPopoverOpen: boolean;
  syncModalOpen: boolean;
  pendingSyncUrl: string | null;
  vaultModalOpen: boolean;
  wrappedModalOpen: boolean;
  timersPopoverOpen: boolean;
  pipActive: boolean;
  swapTargetTrack: Track | null;

  // DSP & Vibe FX + Discord Rich Presence
  dsp: DspState;
  discordRpcEnabled: boolean;
  discordClientId: string;
  discordStatus: DiscordPresenceStatus | null;
  setDiscordRpcEnabled: (enabled: boolean) => void;
  setDiscordClientId: (clientId: string) => void;
  setDiscordStatus: (status: DiscordPresenceStatus | null) => void;

  // Timers
  sleepTimerEndsAt: number | null;
  sleepEndOfTrack: boolean;
  focusTimerEndsAt: number | null;
  focusModeLabel: 'Focus' | 'Break';

  // Jam Room
  jamRoom: JamRoomState | null;
  jamConnected: boolean;
  jamPeerId: string | null;
  jamInviteCode: string;

  // Actions
  showToast: (msg: string) => void;
  fetchPlaylists: () => Promise<void>;
  selectPlaylist: (id: string) => void;
  navigateHome: () => void;
  navigateBack: () => void;
  navigateForward: () => void;
  setLibraryFilter: (filter: LibraryFilter) => void;
  createPlaylist: (name?: string) => Promise<Playlist>;
  deletePlaylist: (id: string) => Promise<void>;
  setDeleteTargetPlaylist: (pl: Playlist | null) => void;
  confirmDeletePlaylist: (id: string, purgeOffline?: boolean) => Promise<void>;
  renamePlaylist: (id: string, name: string, description?: string) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, track: Track, options?: { newName?: string; duplicateId?: string }) => Promise<{ playlist: Playlist; added: boolean }>;
  reorderPlaylistTracks: (playlistId: string, fromIndex: number, toIndex: number) => void;
  sortPlaylistTracks: (playlistId: string, mode: PlaylistSortMode) => void;
  removeTracksFromPlaylist: (playlistId: string, trackIds: string[]) => Promise<void>;
  togglePlaylistMixMode: (playlistId: string) => Promise<void>;
  deduplicatePlaylist: (playlistId: string) => Promise<number>;
  duplicatePlaylist: (playlistId: string) => Promise<Playlist | null>;
  applySmartDjSort: (playlistId: string) => Promise<void>;
  craftPlaylistMixSet: (playlistId: string, arc: DjSetArcId) => Promise<void>;
  setThemePreset: (preset: AuraThemePreset) => void;
  setReduceMotion: (reduce: boolean) => void;

  // Search & URL Resolver
  openSearch: (mode?: SearchViewMode) => void;
  setSearchQuery: (q: string) => void;
  setSearchSource: (source: 'all' | 'ytm' | 'tiktok' | 'youtube' | 'spotify') => void;
  performSearch: (q: string, source?: 'all' | 'ytm' | 'tiktok' | 'youtube' | 'spotify') => Promise<void>;
  resolveUrlAndAct: (rawUrl: string) => Promise<void>;

  // Playback Controls (wired to DualDeckAudioEngine)
  playTrack: (
    track: Track,
    contextQueue?: Track[],
    playlistContextId?: string | null,
    opts?: { instantCut?: boolean }
  ) => void;
  togglePlayPause: () => void;
  playNext: (optsOrEvent?: { instantCut?: boolean } | unknown) => void;
  playPrev: () => void;
  seekTo: (sec: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  enqueueTrack: (track: Track) => void;
  enqueueTracks: (tracks: Track[]) => void;
  playTrackNext: (track: Track) => void;
  moveQueueTrack: (fromIdx: number, toIdx: number) => void;
  clearQueue: () => void;
  sortQueueHarmonically: () => void;
  saveQueueAsPlaylist: (customName?: string) => Promise<Playlist | null>;
  createReplayMix: (customName?: string) => Promise<Playlist | null>;
  removeQueueIndex: (idx: number) => void;
  setPlaybackTelemetry: (
    patch: Partial<
      Pick<
        AuraStoreState,
        | 'currentTime'
        | 'duration'
        | 'isPlaying'
        | 'isBuffering'
        | 'activeDeck'
        | 'isTransitioning'
        | 'transitionHeld'
        | 'transitionProgress'
        | 'activeRecipe'
        | 'outgoingTrack'
        | 'incomingTrack'
        | 'upcomingTransition'
      >
    >
  ) => void;
  recordPlaybackStarted: () => void;
  handlePlaybackFailure: (track: Track, message: string) => void;
  setPlaybackError: (err: { track: Track; message: string } | null) => void;
  applyRealTrackAnalysis: (streamId: string, analysis: TrackAnalysis) => void;
  calibrateTrackBpm: (trackId: string, nextBpm: number) => Promise<void>;
  jumpToTransitionPreview: () => void;
  setVibeRadioEnabled: (enabled: boolean) => void;
  setClickMixStyle: (style: ClickMixStyle) => void;
  setClickMixHotDrop: (hotDrop: boolean) => void;
  setManualTransitionMix: (ratio: number) => void;
  toggleTransitionHold: () => void;
  completeTransitionNow: () => void;
  triggerLiveTransitionFx: (fx: 'dub' | 'air' | 'velvet') => void;

  // Transition Studio
  openTransitionEditor: (playlistId: string, fromTrack: Track, toTrack: Track) => void;
  updateEditingTransition: (patch: Partial<TransitionConfig>) => void;
  applyTransitionPreset: (preset: TransitionPreset) => void;
  saveEditingTransition: () => Promise<void>;
  applyTransitionToEntirePlaylist: () => Promise<void>;
  setJamInviteCode: (code: string) => void;
  closeRightPanel: () => void;
  setRightPanel: (mode: RightPanelMode) => void;

  // Overlays & Modals
  setCommandPaletteOpen: (open: boolean) => void;
  setLyricsOpen: (open: boolean) => void;
  setLyricsVisualStyle: (style: LyricsVisualStyle) => void;
  setNebulaStageOpen: (open: boolean) => void;
  setNebulaLayout: (layout: NebulaLayout) => void;
  setNebulaShowClock: (show: boolean) => void;
  setNebulaBackdropOn: (on: boolean) => void;
  setNebulaBuddiesOn: (on: boolean) => void;
  setNebulaEffectsOn: (on: boolean) => void;
  setNebulaQuality: (quality: 'low' | 'medium' | 'high') => void;
  setShowDualLangLyrics: (show: boolean) => void;
  setDspPopoverOpen: (open: boolean) => void;
  setSyncModalOpen: (open: boolean) => void;
  setPendingSyncUrl: (url: string | null) => void;
  setVaultModalOpen: (open: boolean) => void;
  setWrappedModalOpen: (open: boolean) => void;
  setTimersPopoverOpen: (open: boolean) => void;
  setPipActive: (active: boolean) => void;
  setSwapTargetTrack: (track: Track | null) => void;
  swapTrackStream: (trackId: string, newStreamTrack: Track) => Promise<void>;

  // DSP Updates
  updateDsp: (patch: Partial<DspState>) => void;
  setEqPreset: (preset: EqPresetName) => void;
  setEqBand: (index: number, gainDb: number) => void;
  setAmbientLevel: (channel: keyof DspState['ambient'], level: number) => void;

  // Offline & Local Files
  refreshOfflineFlags: (trackIds: string[], playlistIds: string[]) => void;
  addLocalTracks: (tracks: Track[]) => void;

  // Favorites, SponsorBlock, A-B Loop, Visualizer, History, Settings & Auto-Update
  favorites: Track[];
  favoriteKeySet: Set<string>;
  recentHistory: PlayHistoryEntry[];
  sponsorBlockEnabled: boolean;
  currentSponsorSegments: SponsorSegment[];
  abLoop: AbLoopRange | null;
  visualizerEnabled: boolean;
  sessionResumeEnabled: boolean;
  lyricsOffsetSec: number;
  lyricsTranslateLang: LyricsTranslationLang;
  language: AppLanguage;
  mobileConnectOpen: boolean;
  mobileLibraryOpen: boolean;
  settingsModalOpen: boolean;
  settingsModalTab: SettingsModalTab;
  tiktokModalOpen: boolean;
  updateStatus: AppUpdateStatus | null;

  setLanguage: (lang: AppLanguage) => void;
  setMobileConnectOpen: (open: boolean) => void;
  setMobileLibraryOpen: (open: boolean) => void;
  fetchFavorites: () => Promise<void>;
  toggleFavorite: (track: Track) => Promise<void>;
  openFavoritesView: () => void;
  openRadio: () => void;
  fetchRecentHistory: () => Promise<void>;
  clearRecentHistory: () => Promise<void>;
  setSponsorBlockEnabled: (enabled: boolean) => void;
  setCurrentSponsorSegments: (segments: SponsorSegment[]) => void;
  cycleAbLoop: () => void;
  clearAbLoop: () => void;
  setVisualizerEnabled: (enabled: boolean) => void;
  setSessionResumeEnabled: (enabled: boolean) => void;
  setLyricsOffsetSec: (offset: number) => void;
  setLyricsTranslateLang: (lang: LyricsTranslationLang) => void;
  setSettingsModalOpen: (open: boolean, tab?: SettingsModalTab) => void;
  setTiktokModalOpen: (open: boolean) => void;
  setUpdateStatus: (status: AppUpdateStatus | null) => void;
  downloadTrackToComputer: (track: Track) => void;
  downloadTikTokVideoToComputer: (track: Track) => void;
  topUpAutoRadioIfNeeded: () => Promise<void>;

  // Timers & Jam
  setSleepTimerMinutes: (minutes: number | null, endOfTrack?: boolean) => void;
  setFocusTimerMinutes: (minutes: number | null, mode?: 'Focus' | 'Break') => void;
  extendActiveTimerMinutes: (extraMinutes: number, target: 'sleep' | 'focus') => void;
  setJamState: (room: JamRoomState | null, connected: boolean, peerId?: string | null) => void;
}

// Engine singleton hook bridged cleanly so store actions drive Web Audio immediately
export interface AudioControllerBridge {
  loadAndPlay: (track: Track) => void;
  canLiveMixNow?: () => boolean;
  mixToTrackNow?: (
    track: Track,
    opts?: { style?: ClickMixStyle; hotDrop?: boolean }
  ) => Promise<boolean>;
  setManualTransitionMix?: (ratio: number) => void;
  toggleTransitionHold?: () => boolean;
  completeTransitionNow?: () => void;
  triggerLiveTransitionFx?: (fx: 'dub' | 'air' | 'velvet') => void;
  togglePlay: (fallbackTrack?: Track | null) => void;
  seek: (sec: number) => void;
  setVolume: (vol: number) => void;
  syncDsp: (dsp: DspState) => void;
  syncTrackAnalysis?: (streamId: string, analysis: TrackAnalysis) => void;
  jumpToTransitionPreview?: () => boolean;
  auditionTransition?: (fromTrack: Track, toTrack: Track, config: TransitionConfig) => void;
  stopAudition?: () => void;
}

let audioBridge: AudioControllerBridge | null = null;
export function registerAudioBridge(bridge: AudioControllerBridge) {
  audioBridge = bridge;
}
export function getAudioBridge(): AudioControllerBridge | null {
  return audioBridge;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSearch: AbortController | null = null;

const DEFAULT_DSP_STATE: DspState = {
  loudnessNormalization: true,
  directAudioFallback: false,
  eqEnabled: true,
  preampDb: 0,
  autoEqProfile: 'none',
  eqPreset: 'Flat',
  eqBands: [...EQ_PRESETS.Flat],
  reverbEnabled: false,
  reverbPreset: 'hall',
  reverbMix: 0.35,
  delayEnabled: false,
  delayPreset: 'quarter',
  delayTimeMs: 400,
  delayFeedback: 0.45,
  delayMix: 0.23,
  spatial8D: false,
  spatial8DDirection: 'ltr',
  spatial8DPeriodSec: 10,
  chorusEnabled: false,
  chorusMix: 0.4,
  flangerEnabled: false,
  flangerMix: 0.35,
  crossfeedEnabled: false,
  crossfeedMix: 0.5,
  slowedReverb: false,
  nightcore: false,
  playbackRate: 1.0,
  preservePitch: true,
  karaokeLevel: 0,
  ambient: {
    rain: 0,
    vinyl: 0,
    cafe: 0,
    whiteNoise: 0,
  },
};

function loadSavedCustomEqBands(): number[] {
  if (typeof window === 'undefined') return [...EQ_PRESETS.Flat];
  try {
    const raw = profileStorage.getItem('auramix.customEqBands');
    if (!raw) return [...EQ_PRESETS.Flat];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === 10) {
      return parsed.map((v) => (Number.isFinite(Number(v)) ? Math.max(-12, Math.min(12, Number(v))) : 0));
    }
  } catch {
    // ignore
  }
  return [...EQ_PRESETS.Flat];
}

function saveCustomEqBands(bands: number[]): void {
  if (typeof window === 'undefined') return;
  try {
    profileStorage.setItem('auramix.customEqBands', JSON.stringify(bands));
  } catch {
    // ignore
  }
}

function loadInitialDspState(): DspState {
  if (typeof window === 'undefined') return DEFAULT_DSP_STATE;
  try {
    const raw = profileStorage.getItem('auramix.dspState');
    if (!raw) return DEFAULT_DSP_STATE;
    const parsed = JSON.parse(raw) as Partial<DspState>;
    const loadedBands =
      Array.isArray(parsed.eqBands) && parsed.eqBands.length === 10
        ? parsed.eqBands.map((v) =>
            Number.isFinite(Number(v)) ? Math.max(-12, Math.min(12, Number(v))) : 0
          )
        : [...DEFAULT_DSP_STATE.eqBands];
    return {
      ...DEFAULT_DSP_STATE,
      ...parsed,
      // Always boot with Web Audio DSP graph active so Equalizer, Reverb, 8D & Transitions work
      directAudioFallback: false,
      eqBands: loadedBands,
      ambient: {
        ...DEFAULT_DSP_STATE.ambient,
        ...(parsed.ambient ?? {}),
      },
    };
  } catch {
    return DEFAULT_DSP_STATE;
  }
}

function saveDspStateToStorage(dsp: DspState): void {
  if (typeof window === 'undefined') return;
  try {
    profileStorage.setItem('auramix.dspState', JSON.stringify(dsp));
  } catch {
    // ignore
  }
}

interface SavedPlaybackSession {
  currentTrack: Track | null;
  queue: Track[];
  activePlaylistContextId: string | null;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
}

function loadSavedSession(): SavedPlaybackSession | null {
  if (typeof window === 'undefined') return null;
  if (profileStorage.getItem('auramix.sessionResumeEnabled') === 'false') return null;
  try {
    const raw = profileStorage.getItem('auramix.lastSession');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedPlaybackSession;
    if (!parsed?.currentTrack || parsed.currentTrack.source === 'local') return null;
    return {
      currentTrack: parsed.currentTrack,
      queue: Array.isArray(parsed.queue)
        ? parsed.queue.filter((t) => t && t.source !== 'local').slice(0, 30)
        : [],
      activePlaylistContextId: parsed.activePlaylistContextId ?? null,
      shuffle: Boolean(parsed.shuffle),
      repeatMode:
        parsed.repeatMode === 'all' || parsed.repeatMode === 'one' ? parsed.repeatMode : 'off',
    };
  } catch {
    return null;
  }
}

const initialSession = loadSavedSession();
const initialVolume = ((): number => {
  if (typeof window === 'undefined') return 0.85;
  const v = Number.parseFloat(profileStorage.getItem('auramix.volume') || '');
  return Number.isFinite(v) ? Math.max(0.05, Math.min(1, v)) : 0.85;
})();

export function readSavedLyricsOffset(track: Track | null | undefined): number {
  if (typeof window === 'undefined' || !track) return 0;
  const key = track.streamId || track.id;
  if (!key) return 0;
  const raw = profileStorage.getItem(`auramix.lyricsOffset.${key}`);
  if (raw === null) return 0;
  const num = Number(raw);
  return Number.isFinite(num) ? Math.max(-5, Math.min(5, Math.round(num * 4) / 4)) : 0;
}

export const useAuraStore = create<AuraStoreState>((set, get) => ({
  playlists: [],
  activePlaylistId: null,
  centerView: 'home',
  libraryFilter: 'all',
  navHistory: [{ view: 'home', playlistId: null }],
  savePlaylistTrack: null,
  setSavePlaylistTrack: (track) => set({ savePlaylistTrack: track }),
  navIndex: 0,
  localTracks: [],
  offlineTrackIds: new Set<string>(),
  offlinePlaylistIds: new Set<string>(),

  searchQuery: '',
  submittedSearchQuery: '',
  searchSource: 'all',
  searchResults: [],
  searchTikTokResults: null,
  isSearching: false,
  statusToast: null,

  currentTrack: initialSession?.currentTrack ?? null,
  activePlaylistContextId: initialSession?.activePlaylistContextId ?? null,
  queue: initialSession?.queue ?? [],
  isPlaying: false,
  isBuffering: false,
  consecutiveFailures: 0,
  playbackError: null,
  shuffle: initialSession?.shuffle ?? false,
  repeatMode: initialSession?.repeatMode ?? 'off',
  currentTime: 0,
  duration: initialSession?.currentTrack?.duration ?? 0,
  volume: initialVolume,
  isMuted: false,
  activeDeck: 'A',
  isTransitioning: false,
  transitionHeld: false,
  transitionProgress: 0,
  activeRecipe: null,
  outgoingTrack: null,
  incomingTrack: null,
  upcomingTransition: null,
  vibeRadioEnabled:
    typeof window === 'undefined' ||
    profileStorage.getItem('auramix.vibeRadioEnabled') !== 'false',
  clickMixStyle: ((): ClickMixStyle => {
    const raw =
      typeof window !== 'undefined' ? profileStorage.getItem('auramix.clickMixStyle') : null;
    return raw === 'auto' ||
      raw === 'silk' ||
      raw === 'club' ||
      raw === 'dub' ||
      raw === 'vinyl' ||
      raw === 'off'
      ? raw
      : 'auto';
  })(),
  clickMixHotDrop:
    typeof window !== 'undefined' && profileStorage.getItem('auramix.clickMixHotDrop') === 'true',

  themePreset: normalizeAuraThemePreset(
    typeof window !== 'undefined' ? profileStorage.getItem('auramix.themePreset') : null
  ),
  reduceMotion:
    typeof window !== 'undefined' &&
    (profileStorage.getItem('auramix.reduceMotion') === 'true' ||
      (profileStorage.getItem('auramix.reduceMotion') === null &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)),
  mixCascadeTick: 0,
  deleteTargetPlaylist: null,

  rightPanel: 'none',
  editingPair: null,
  commandPaletteOpen: false,
  lyricsOpen: false,
  lyricsVisualStyle: 'fluid',
  nebulaStageOpen: false,
  nebulaLayout:
    (typeof window !== 'undefined' &&
      profileStorage.getItem('auramix.nebulaLayout') === 'lyric_focus')
      ? 'lyric_focus'
      : 'ambient',
  nebulaShowClock:
    typeof window === 'undefined' || profileStorage.getItem('auramix.nebulaShowClock') !== 'false',
  nebulaBackdropOn:
    typeof window === 'undefined' || profileStorage.getItem('auramix.nebulaBackdrop') !== 'false',
  nebulaBuddiesOn:
    typeof window === 'undefined' || profileStorage.getItem('auramix.nebulaBuddies') !== 'false',
  nebulaEffectsOn:
    typeof window === 'undefined' || profileStorage.getItem('auramix.nebulaEffects') !== 'false',
  nebulaQuality:
    (typeof window !== 'undefined' &&
      ['low', 'medium', 'high'].includes(profileStorage.getItem('auramix.nebulaQuality') ?? ''))
      ? (profileStorage.getItem('auramix.nebulaQuality') as 'low' | 'medium' | 'high')
      : typeof window !== 'undefined' &&
          (/AuraMixIOS|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
            window.innerWidth < 1024 ||
            (navigator.hardwareConcurrency ?? 8) <= 4)
        ? 'medium'
        : 'high',
  showDualLangLyrics: true,
  dspPopoverOpen: false,
  syncModalOpen: false,
  pendingSyncUrl: null,
  vaultModalOpen: false,
  wrappedModalOpen: false,
  timersPopoverOpen: false,
  pipActive: false,
  swapTargetTrack: null,

  dsp: loadInitialDspState(),
  discordRpcEnabled:
    typeof window === 'undefined' ||
    profileStorage.getItem('auramix.discordRpcEnabled') !== 'false',
  discordClientId:
    (typeof window !== 'undefined' && profileStorage.getItem('auramix.discordClientId')) || '',
  discordStatus: null,
  setDiscordRpcEnabled: (enabled) => {
    if (typeof window !== 'undefined') {
      profileStorage.setItem('auramix.discordRpcEnabled', enabled ? 'true' : 'false');
    }
    set({ discordRpcEnabled: enabled });
  },
  setDiscordClientId: (clientId) => {
    if (typeof window !== 'undefined') {
      profileStorage.setItem('auramix.discordClientId', clientId);
    }
    set({ discordClientId: clientId });
  },
  setDiscordStatus: (status) => set({ discordStatus: status }),

  sleepTimerEndsAt: null,
  sleepEndOfTrack: false,
  focusTimerEndsAt: null,
  focusModeLabel: 'Focus',

  jamRoom: null,
  jamConnected: false,
  jamPeerId: null,
  jamInviteCode: '',

  favorites: [],
  favoriteKeySet: new Set<string>(),
  recentHistory: [],
  sponsorBlockEnabled:
    typeof window === 'undefined' ||
    profileStorage.getItem('auramix.sponsorBlockEnabled') !== 'false',
  currentSponsorSegments: [],
  abLoop: null,
  visualizerEnabled:
    typeof window === 'undefined' ||
    profileStorage.getItem('auramix.visualizerEnabled') !== 'false',
  sessionResumeEnabled:
    typeof window === 'undefined' ||
    profileStorage.getItem('auramix.sessionResumeEnabled') !== 'false',
  lyricsOffsetSec: 0,
  lyricsTranslateLang:
    ((typeof window !== 'undefined' &&
      profileStorage.getItem('auramix.lyricsTranslateLang')) as LyricsTranslationLang) || 'vi',
  language: getInitialLanguage(),
  mobileConnectOpen: false,
  mobileLibraryOpen: false,
  settingsModalOpen: false,
  settingsModalTab: 'updater',
  tiktokModalOpen: false,
  updateStatus: null,

  setLanguage: (lang) => {
    if (typeof window !== 'undefined') {
      profileStorage.setItem('auramix.language', lang);
      document.documentElement.lang = lang;
    }
    set({ language: lang });
  },

  setMobileConnectOpen: (open) => set({ mobileConnectOpen: open }),

  setMobileLibraryOpen: (open) => set({ mobileLibraryOpen: open }),

  showToast: (msg) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ statusToast: msg });
    toastTimer = setTimeout(() => {
      set({ statusToast: null });
    }, 3400);
  },

  fetchPlaylists: async () => {
    try {
      const resp = await fetch('/api/playlists');
      if (!resp.ok) return;
      const data = (await resp.json()) as { playlists: Playlist[] };
      const playlists = data.playlists ?? [];
      set((state) => {
        const preferred =
          playlists.find((p) => p.sourceType !== 'starter' && p.tracks.length > 0) ?? playlists[0];
        const activeId = state.activePlaylistId ?? preferred?.id ?? null;
        const activePl = playlists.find((p) => p.id === activeId) ?? preferred;
        if (activePl?.tracks.length) {
          prefetchTrackStreams(activePl.tracks.slice(0, 3));
        }
        const firstTrack = state.currentTrack ?? activePl?.tracks[0] ?? null;
        return {
          playlists,
          activePlaylistId: activeId,
          currentTrack: firstTrack,
          duration: state.currentTrack ? state.duration : (firstTrack?.duration ?? 0),
          queue: state.queue.length > 0 ? state.queue : (activePl?.tracks.slice(1) ?? []),
          activePlaylistContextId: state.activePlaylistContextId ?? activeId,
        };
      });
    } catch {
      // Offline mode gracefully keeps existing playlists
    }
  },

  selectPlaylist: (id) => {
    const targetPl = get().playlists.find((p) => p.id === id);
    if (targetPl?.tracks.length) {
      prefetchTrackStreams(targetPl.tracks.slice(0, 3));
    }
    const { navHistory, navIndex } = get();
    const nextEntry: NavEntry = { view: 'playlist', playlistId: id };
    const trimmed = navHistory.slice(0, navIndex + 1);
    trimmed.push(nextEntry);
    set({
      activePlaylistId: id,
      centerView: 'playlist',
      navHistory: trimmed,
      navIndex: trimmed.length - 1,
      mobileLibraryOpen: false,
    });
  },

  navigateHome: () => {
    const { navHistory, navIndex } = get();
    const trimmed = navHistory.slice(0, navIndex + 1);
    trimmed.push({ view: 'home', playlistId: null });
    set({
      centerView: 'home',
      navHistory: trimmed,
      navIndex: trimmed.length - 1,
      mobileLibraryOpen: false,
    });
  },

  navigateBack: () => {
    const { navHistory, navIndex } = get();
    if (navIndex <= 0) return;
    const prev = navHistory[navIndex - 1]!;
    set({
      navIndex: navIndex - 1,
      centerView: prev.view,
      activePlaylistId: prev.playlistId ?? get().activePlaylistId,
      searchQuery: prev.searchQuery ?? get().searchQuery,
    });
  },

  navigateForward: () => {
    const { navHistory, navIndex } = get();
    if (navIndex >= navHistory.length - 1) return;
    const next = navHistory[navIndex + 1]!;
    set({
      navIndex: navIndex + 1,
      centerView: next.view,
      activePlaylistId: next.playlistId ?? get().activePlaylistId,
      searchQuery: next.searchQuery ?? get().searchQuery,
    });
  },

  setLibraryFilter: (filter) => set({ libraryFilter: filter }),

  createPlaylist: async (customName) => {
    const count = get().playlists.length + 1;
    const newPl: Playlist = {
      id: `pl-${Date.now().toString(36)}`,
      name: customName || `My DJ Mix #${count}`,
      description: 'Custom AuraMix harmonic set',
      coverUrl: `/api/cover/artwork?title=${encodeURIComponent(customName || `Mix #${count}`)}&artist=AuraMix&c0=%237C5CFF&c1=%2305060B&c2=%2338E2FF`,
      mixMode: true,
      sourceType: 'user',
      tracks: [],
      transitions: {},
    };
    set((s) => ({
      playlists: [newPl, ...s.playlists],
      activePlaylistId: newPl.id,
      centerView: 'playlist',
    }));
    try {
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newPl),
      });
    } catch {
      // Offline safe
    }
    get().showToast(`Created "${newPl.name}"`);
    return newPl;
  },

  deletePlaylist: async (id) => {
    await get().confirmDeletePlaylist(id, false);
  },

  setDeleteTargetPlaylist: (pl) => set({ deleteTargetPlaylist: pl }),

  confirmDeletePlaylist: async (id, purgeOffline = false) => {
    const target = get().playlists.find((p) => p.id === id);
    const targetName = target?.name ?? 'Playlist';

    // Compute client-side unique track IDs as fallback if offline
    const others = get().playlists.filter((p) => p.id !== id);
    const usedElsewhere = new Set<string>();
    for (const o of others) {
      for (const t of o.tracks) usedElsewhere.add(t.id);
    }
    let uniqueIds = (target?.tracks ?? []).filter((t) => !usedElsewhere.has(t.id)).map((t) => t.id);
    const previousPlaylists = get().playlists;
    const previousActiveId = get().activePlaylistId;
    const previousContextId = get().activePlaylistContextId;

    set((s) => {
      const remaining = s.playlists.filter((p) => p.id !== id);
      const nextActiveId =
        s.activePlaylistId === id ? (remaining[0]?.id ?? null) : s.activePlaylistId;
      const nextRightPanel =
        s.editingPair?.playlistId === id && s.rightPanel === 'transition' ? 'none' : s.rightPanel;
      const nextEditingPair = s.editingPair?.playlistId === id ? null : s.editingPair;
      return {
        playlists: remaining,
        activePlaylistId: nextActiveId,
        activePlaylistContextId:
          s.activePlaylistContextId === id ? nextActiveId : s.activePlaylistContextId,
        centerView: 'playlist',
        rightPanel: nextRightPanel,
        editingPair: nextEditingPair,
        deleteTargetPlaylist: null,
      };
    });

    let deleteFailed = false;
    try {
      const resp = await fetch(`/api/playlists/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (resp.ok) {
        const json = (await resp.json()) as {
          uniqueTrackIds?: string[];
          playlists?: Playlist[];
        };
        if (Array.isArray(json.uniqueTrackIds)) {
          uniqueIds = json.uniqueTrackIds;
        }
        if (Array.isArray(json.playlists)) {
          set((s) => ({
            playlists: json.playlists!,
            activePlaylistId:
              s.activePlaylistId && json.playlists!.some((p) => p.id === s.activePlaylistId)
                ? s.activePlaylistId
                : (json.playlists![0]?.id ?? null),
          }));
        }
      } else if (resp.status !== 404) {
        deleteFailed = true;
        const lang = get().language;
        set((s) => ({
          playlists: previousPlaylists,
          activePlaylistId:
            previousActiveId && previousPlaylists.some((p) => p.id === previousActiveId)
              ? previousActiveId
              : previousPlaylists[0]?.id ?? null,
          activePlaylistContextId: previousContextId,
          deleteTargetPlaylist: null,
        }));
        get().showToast(
          resp.status === 401 || resp.status === 403
            ? tx(
                lang,
                `Không xóa được "${targetName}": phiên đăng nhập hết hạn hoặc bị chặn. Hãy tải lại và đăng nhập lại.`,
                `Could not delete "${targetName}": session expired or blocked. Reload and sign in again.`
              )
            : tx(
                lang,
                `Không xóa được "${targetName}" (lỗi ${resp.status}). Danh sách đã được khôi phục.`,
                `Could not delete "${targetName}" (error ${resp.status}). Restored the list.`
              )
        );
      }
    } catch {
      deleteFailed = true;
      const lang = get().language;
      set({
        playlists: previousPlaylists,
        activePlaylistId: previousActiveId,
        activePlaylistContextId: previousContextId,
        deleteTargetPlaylist: null,
      });
      get().showToast(
        tx(
          lang,
          `Không thể kết nối máy chủ để xóa "${targetName}". Danh sách đã được khôi phục.`,
          `Could not reach the server to delete "${targetName}". Restored the list.`
        )
      );
    }
    if (deleteFailed) return;

    let purgedCount = 0;
    if (purgeOffline && uniqueIds.length > 0) {
      for (const tid of uniqueIds) {
        if (get().offlineTrackIds.has(tid)) {
          try {
            await removeTrackFromOfflineVault(tid);
            purgedCount++;
          } catch {
            // continue
          }
        }
      }
      if (purgedCount > 0) {
        set((s) => {
          const nextSet = new Set(s.offlineTrackIds);
          for (const tid of uniqueIds) nextSet.delete(tid);
          const nextPlSet = new Set(s.offlinePlaylistIds);
          nextPlSet.delete(id);
          return { offlineTrackIds: nextSet, offlinePlaylistIds: nextPlSet };
        });
      }
    }

    get().showToast(
      purgedCount > 0
        ? `Deleted "${targetName}" and purged ${purgedCount} offline audio file${purgedCount > 1 ? 's' : ''}`
        : `Deleted "${targetName}"`
    );
  },

  renamePlaylist: async (id, name, description) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((s) => ({
      playlists: s.playlists.map((p) =>
        p.id === id
          ? { ...p, name: trimmed, description: description !== undefined ? description : p.description }
          : p
      ),
    }));
    try {
      const resp = await fetch(`/api/playlists/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, description }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as { playlist?: Playlist };
        if (json.playlist) {
          set((s) => ({
            playlists: s.playlists.map((p) => (p.id === id ? json.playlist! : p)),
          }));
        }
      }
    } catch {
      // Offline safe
    }
    get().showToast(`Renamed playlist to "${trimmed}"`);
  },

  removeTrackFromPlaylist: async (playlistId, trackId) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const removedTrack = pl.tracks.find((t) => t.id === trackId);
    const nextTracks = pl.tracks.filter((t) => t.id !== trackId);
    const nextTransitions: Record<string, TransitionConfig> = {};
    for (const [k, cfg] of Object.entries(pl.transitions ?? {})) {
      if (k.startsWith(`${trackId}->`) || k.endsWith(`->${trackId}`)) continue;
      nextTransitions[k] = cfg;
    }
    const optimistic: Playlist = { ...pl, tracks: nextTracks, transitions: nextTransitions };

    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? optimistic : p)),
      queue:
        s.activePlaylistContextId === playlistId
          ? s.queue.filter((t) => t.id !== trackId)
          : s.queue,
    }));

    try {
      const resp = await fetch(
        `/api/playlists/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(trackId)}`,
        { method: 'DELETE' }
      );
      if (resp.ok) {
        const json = (await resp.json()) as { playlist?: Playlist };
        if (json.playlist) {
          set((s) => ({
            playlists: s.playlists.map((p) => (p.id === playlistId ? json.playlist! : p)),
          }));
        }
      }
    } catch {
      // Offline safe
    }

    if (removedTrack) {
      get().showToast(`Removed "${removedTrack.title}" from ${pl.name}`);
    }
  },

  reorderPlaylistTracks: (playlistId, fromIndex, toIndex) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= pl.tracks.length ||
      toIndex >= pl.tracks.length
    ) {
      return;
    }
    const nextTracks = [...pl.tracks];
    const [moved] = nextTracks.splice(fromIndex, 1);
    if (!moved) return;
    nextTracks.splice(toIndex, 0, moved);
    const updated: Playlist = {
      ...pl,
      tracks: nextTracks,
      transitions: rebuildPlaylistTransitions(playlistId, nextTracks, pl.transitions),
    };
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? updated : p)),
    }));
    void fetch('/api/playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updated),
    }).catch(() => {
      // Offline safe
    });
  },

  sortPlaylistTracks: (playlistId, mode) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl || pl.tracks.length < 2) return;
    const nextTracks = sortPlaylistTrackList(pl.tracks, mode);
    const updated: Playlist = {
      ...pl,
      tracks: nextTracks,
      transitions: rebuildPlaylistTransitions(playlistId, nextTracks, pl.transitions),
    };
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? updated : p)),
      queue:
        s.activePlaylistContextId === playlistId && s.currentTrack
          ? nextTracks.slice(
              Math.max(0, nextTracks.findIndex((t) => t.id === s.currentTrack?.id) + 1)
            )
          : s.queue,
    }));
    void fetch('/api/playlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updated),
    }).catch(() => {
      // Offline safe
    });
    get().showToast(
      tx(
        get().language,
        `✓ Đã sắp xếp lại "${pl.name}"`,
        `✓ Reordered "${pl.name}"`
      )
    );
  },

  removeTracksFromPlaylist: async (playlistId, trackIds) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const removeSet = new Set(trackIds);
    if (removeSet.size === 0) return;
    const nextTracks = pl.tracks.filter((t) => !removeSet.has(t.id));
    if (nextTracks.length === pl.tracks.length) return;
    const removedCount = pl.tracks.length - nextTracks.length;
    const updated: Playlist = {
      ...pl,
      tracks: nextTracks,
      transitions: rebuildPlaylistTransitions(playlistId, nextTracks, pl.transitions),
    };
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? updated : p)),
      queue:
        s.activePlaylistContextId === playlistId
          ? s.queue.filter((t) => !removeSet.has(t.id))
          : s.queue,
    }));
    try {
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    } catch {
      // Offline safe
    }
    get().showToast(
      tx(
        get().language,
        `Đã xóa ${removedCount} bài khỏi "${pl.name}"`,
        `Removed ${removedCount} track${removedCount > 1 ? 's' : ''} from "${pl.name}"`
      )
    );
  },

  addTrackToPlaylist: async (playlistId, track, options) => {
    if (track.source === 'local') {
      const mediaId = track.originalTrackId || track.id;
      await saveTrackToOfflineVault({ ...track, id: mediaId, originalTrackId: undefined });
      set((s) => ({ offlineTrackIds: new Set([...s.offlineTrackIds, mediaId]) }));
    }
    const response = await fetch(`/api/playlists/${encodeURIComponent(playlistId)}/tracks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ track, ...options }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error('Could not save the track to this playlist');
    const result = await response.json() as { playlist: Playlist; added: boolean };
    set((s) => ({
      playlists: s.playlists.some((p) => p.id === playlistId)
        ? s.playlists.map((p) => p.id === playlistId ? result.playlist : p)
        : [result.playlist, ...s.playlists],
    }));
    return result;
  },

  togglePlaylistMixMode: async (playlistId) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    const updated: Playlist = { ...pl, mixMode: !pl.mixMode };
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? updated : p)),
    }));
    try {
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    } catch {
      // ignore
    }
    get().showToast(
      updated.mixMode
        ? tx(
            get().language,
            'Đã bật chế độ Phối DJ hai deck',
            'Mix Mode enabled — Dual-Deck DJ transitions active'
          )
        : tx(get().language, 'Chế độ phát nối bài tiêu chuẩn', 'Standard gapless mode')
    );
  },

  deduplicatePlaylist: async (playlistId) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return 0;
    const { unique, removedIds } = deduplicatePlaylistTracks(pl.tracks);
    if (removedIds.length === 0) {
      get().showToast(
        tx(
          get().language,
          'Playlist không có bài hát nào bị trùng lặp',
          'No duplicate tracks found in this playlist'
        )
      );
      return 0;
    }
    const removedSet = new Set(removedIds);
    const cleanedTransitions: Record<string, TransitionConfig> = {};
    for (const [k, cfg] of Object.entries(pl.transitions ?? {})) {
      if (removedSet.has(cfg.fromTrackId) || removedSet.has(cfg.toTrackId)) continue;
      cleanedTransitions[k] = cfg;
    }
    const updated: Playlist = {
      ...pl,
      tracks: unique,
      transitions: cleanedTransitions,
    };
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? updated : p)),
      queue:
        s.activePlaylistContextId === playlistId
          ? s.queue.filter((t) => !removedSet.has(t.id))
          : s.queue,
    }));
    try {
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    } catch {
      // Offline safe
    }
    get().showToast(
      tx(
        get().language,
        `✓ Đã dọn ${removedIds.length} bài trùng lặp khỏi "${pl.name}"`,
        `✓ Removed ${removedIds.length} duplicate track${removedIds.length > 1 ? 's' : ''} from "${pl.name}"`
      )
    );
    return removedIds.length;
  },

  duplicatePlaylist: async (playlistId) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl) return null;
    const lang = get().language;
    const newId = `pl-copy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const suffix = tx(lang, 'Bản sao', 'Copy');
    const remappedTransitions: Record<string, TransitionConfig> = {};
    for (const [k, cfg] of Object.entries(pl.transitions ?? {})) {
      remappedTransitions[k] = {
        ...cfg,
        pairKey: `${newId}:${cfg.fromTrackId}->${cfg.toTrackId}`,
      };
    }
    const cloned: Playlist = {
      ...pl,
      id: newId,
      name: `${pl.name} (${suffix})`,
      sourceType: 'user',
      sourceUrl: undefined,
      lastSyncedAt: undefined,
      tracks: pl.tracks.map((t) => ({ ...t })),
      transitions: remappedTransitions,
    };
    set((s) => ({
      playlists: [cloned, ...s.playlists],
      activePlaylistId: cloned.id,
      centerView: 'playlist',
    }));
    try {
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cloned),
      });
    } catch {
      // Offline safe
    }
    get().showToast(
      tx(
        lang,
        `✓ Đã nhân bản thành "${cloned.name}"`,
        `✓ Cloned mix set as "${cloned.name}"`
      )
    );
    return cloned;
  },

  applySmartDjSort: async (playlistId) => {
    await get().craftPlaylistMixSet(playlistId, 'harmonic_silk_flow');
  },

  craftPlaylistMixSet: async (playlistId, arc) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    if (!pl || pl.tracks.length < 2) return;

    // Preserve explicit 'Custom' overrides, regenerate fresh Alchemy recipes for the chosen DJ Set Arc!
    const customOverrides: Record<string, TransitionConfig> = {};
    for (const [k, v] of Object.entries(pl.transitions ?? {})) {
      if (v.preset !== 'Auto') {
        customOverrides[k] = v;
      }
    }

    const crafted =
      pl.tracks.length >= 2
        ? craftSignatureMixSet(pl.id, pl.tracks, arc)
        : { tracks: smartDjSortTracks(pl.tracks), transitions: {} };

    const mergedTransitions: Record<string, TransitionConfig> = {
      ...crafted.transitions,
      ...customOverrides,
    };

    const updated: Playlist = {
      ...pl,
      mixMode: true,
      tracks: crafted.tracks,
      transitions: mergedTransitions,
    };

    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId ? updated : p)),
      mixCascadeTick: s.mixCascadeTick + 1,
      queue:
        s.activePlaylistContextId === playlistId && s.currentTrack
          ? crafted.tracks.slice(
              Math.max(0, crafted.tracks.findIndex((t) => t.id === s.currentTrack?.id) + 1)
            )
          : s.queue,
    }));

    try {
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    } catch {
      // ignore
    }

    const arcMeta = DJ_SET_ARCS.find((a) => a.id === arc);
    get().showToast(
      `Crafted "${arcMeta?.name ?? 'Signature Mix Set'}" — AuraMix Alchemy recipes woven!`
    );
  },

  setThemePreset: (preset) => {
    try {
      profileStorage.setItem('auramix.themePreset', preset);
    } catch {
      // ignore
    }
    set({ themePreset: preset });
  },

  setReduceMotion: (reduce) => {
    try {
      profileStorage.setItem('auramix.reduceMotion', String(reduce));
    } catch {
      // ignore
    }
    set({ reduceMotion: reduce });
  },

  openSearch: (mode = 'search') => {
    const { centerView, navHistory, navIndex, activePlaylistId } = get();
    if (centerView === mode) {
      set({ mobileLibraryOpen: false });
      return;
    }
    const history = navHistory.slice(0, navIndex + 1);
    history.push({ view: mode, playlistId: activePlaylistId });
    set({ centerView: mode, navHistory: history, navIndex: history.length - 1, mobileLibraryOpen: false });
  },

  setSearchQuery: (q) => set({ searchQuery: q }),
  setSearchSource: (source) => {
    set({ searchSource: source });
    const q = get().submittedSearchQuery || get().searchQuery.trim();
    if (q) {
      void get().performSearch(q, source);
    }
  },

  performSearch: async (q, sourceOverride) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    pendingSearch?.abort();

    // Detect pasted URLs automatically in the universal bar!
    if (/^https?:\/\/|^spotify:(track|album|playlist):/i.test(trimmed)) {
      set((s) => ({ isSearching: false, searchTikTokResults: s.searchTikTokResults ?? [] }));
      await get().resolveUrlAndAct(trimmed);
      return;
    }

    void addRecentSearch(trimmed);
    const source = sourceOverride ?? get().searchSource;
    const controller = new AbortController();
    pendingSearch = controller;
    const { navHistory, navIndex } = get();
    const trimmedNav = navHistory.slice(0, navIndex + 1);
    trimmedNav.push({ view: 'search', playlistId: get().activePlaylistId, searchQuery: trimmed });

    set({
      searchQuery: trimmed,
      submittedSearchQuery: trimmed,
      centerView: 'search',
      isSearching: true,
      searchTikTokResults: null,
      navHistory: trimmedNav,
      navIndex: trimmedNav.length - 1,
    });

    async function fetchTracks(provider: AuraStoreState['searchSource']) {
      const resp = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}&source=${provider}`, { signal: controller.signal });
      if (!resp.ok) throw new Error('Search unavailable');
      const json = (await resp.json()) as { tracks?: Track[] };
      return json.tracks ?? [];
    }

    if (source === 'all') {
      void fetchTracks('tiktok').catch((): Track[] => []).then((tracks) => {
        if (!controller.signal.aborted) set({ searchTikTokResults: tracks });
      });
    }
    try {
      const tracks = await fetchTracks(source);
      if (!controller.signal.aborted) set({ searchResults: tracks, isSearching: false });
    } catch {
      if (controller.signal.aborted) return;
      set({ searchResults: [], isSearching: false });
      get().showToast('Search failed — check network or offline vault');
    }
  },

  resolveUrlAndAct: async (rawUrl) => {
    get().showToast('Resolving universal music link...');
    try {
      const resp = await fetch(`/api/resolve?url=${encodeURIComponent(rawUrl.trim())}`);
      if (!resp.ok) {
        const err = (await resp.json()) as { error?: string };
        get().showToast(err.error || 'Could not resolve link');
        return;
      }
      const resolved = (await resp.json()) as ResolvedResource;
      if (resolved.kind === 'track' && resolved.tracks[0]) {
        const track = resolved.tracks[0];
        get().playTrack(track, [], null);
        get().showToast(`Playing "${track.title}" from ${resolved.platform.toUpperCase()}`);
        return;
      }

      if (resolved.tracks.length > 0) {
        const imported: Playlist = {
          id: `pl-imp-${Date.now().toString(36)}`,
          name: resolved.title,
          description: `${resolved.subtitle} • Imported to AuraMix`,
          coverUrl: resolved.coverUrl,
          mixMode: true,
          sourceType:
            resolved.platform === 'spotify'
              ? 'spotify'
              : resolved.platform === 'tiktok'
                ? 'tiktok'
                : 'ytm',
          sourceUrl: rawUrl,
          lastSyncedAt: new Date().toISOString(),
          tracks: resolved.tracks,
          transitions: {},
        };
        set((s) => ({
          playlists: [imported, ...s.playlists],
          activePlaylistId: imported.id,
          centerView: 'playlist',
        }));
        await fetch('/api/playlists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(imported),
        });
        get().showToast(`Imported "${imported.name}" (${imported.tracks.length} tracks)`);
      }
    } catch {
      get().showToast('Failed to resolve URL');
    }
  },

  playTrack: (track, contextQueue, playlistContextId, opts) => {
    const nextQueue = contextQueue ?? get().queue;
    const resolvedCtxId =
      playlistContextId !== undefined ? playlistContextId : get().activePlaylistContextId;
    const { clickMixStyle, clickMixHotDrop, currentTrack, isTransitioning } = get();

    // If clicking the exact currently playing song while not transitioning, simply seek to start cleanly
    if (!isTransitioning && currentTrack?.id === track.id && audioBridge?.canLiveMixNow?.()) {
      set({
        queue: nextQueue,
        activePlaylistContextId: resolvedCtxId,
        playbackError: null,
      });
      get().seekTo(track.cueIn ?? 0);
      return;
    }

    const shouldLiveMix =
      !opts?.instantCut &&
      clickMixStyle !== 'off' &&
      Boolean(audioBridge?.canLiveMixNow?.() && audioBridge?.mixToTrackNow);

    if (shouldLiveMix) {
      const dedupTail = nextQueue.filter((q, idx) => !(idx === 0 && q.id === track.id));
      set({
        queue: [track, ...dedupTail],
        activePlaylistContextId: resolvedCtxId,
        playbackError: null,
        abLoop: null,
        lyricsOffsetSec: readSavedLyricsOffset(track),
        isTransitioning: true,
        transitionHeld: false,
        outgoingTrack: currentTrack,
        incomingTrack: track,
      });
      void Promise.resolve(
        audioBridge!.mixToTrackNow!(track, {
          style: clickMixStyle,
          hotDrop: clickMixHotDrop,
        })
      ).then((mixed) => {
        if (mixed) return;
        const st = get();
        // Superseded by a newer click — that click owns the transition UI now.
        if (st.incomingTrack?.id !== track.id) return;
        const cleared = {
          isTransitioning: false,
          transitionHeld: false,
          transitionProgress: 0,
          activeRecipe: null,
          outgoingTrack: null,
          incomingTrack: null,
        };
        if (st.currentTrack?.id === track.id) {
          set(cleared);
        } else {
          // mixToTrackNow bailed out and fell back to loadAndPlay(track)
          set({
            ...cleared,
            currentTrack: track,
            isBuffering: true,
            currentTime: 0,
            duration: track.duration || 0,
          });
        }
      });
      prefetchTrackStreams([track, ...dedupTail.slice(0, 2)]);
      return;
    }

    set({
      currentTrack: track,
      queue: nextQueue,
      activePlaylistContextId: resolvedCtxId,
      isPlaying: false,
      isBuffering: true,
      playbackError: null,
      abLoop: null,
      lyricsOffsetSec: readSavedLyricsOffset(track),
      currentTime: 0,
      duration: track.duration || 0,
      isTransitioning: false,
      transitionHeld: false,
      transitionProgress: 0,
      activeRecipe: null,
      outgoingTrack: null,
      incomingTrack: null,
    });
    audioBridge?.loadAndPlay(track);
    if (nextQueue.length > 0) {
      prefetchTrackStreams(nextQueue.slice(0, 2));
    }
  },

  togglePlayPause: () => {
    const { currentTrack, playlists } = get();
    if (!currentTrack) {
      const firstPl = playlists[0];
      const firstTrack = firstPl?.tracks[0];
      if (firstTrack) {
        get().playTrack(firstTrack, firstPl.tracks.slice(1), firstPl.id);
      }
      return;
    }
    set({ playbackError: null });
    audioBridge?.togglePlay(currentTrack);
  },

  playNext: (optsOrEvent) => {
    const opts =
      optsOrEvent && typeof optsOrEvent === 'object' && 'instantCut' in optsOrEvent
        ? (optsOrEvent as { instantCut?: boolean })
        : undefined;
    const { queue, shuffle, repeatMode, currentTrack, playlists, activePlaylistContextId, vibeRadioEnabled } = get();
    if (repeatMode === 'one' && currentTrack) {
      get().playTrack(currentTrack, queue, activePlaylistContextId, { instantCut: true });
      return;
    }

    if (queue.length > 0) {
      const pickIdx = shuffle ? Math.floor(Math.random() * queue.length) : 0;
      const nextTrack = queue[pickIdx]!;
      const restQueue = queue.filter((_, i) => i !== pickIdx);
      get().playTrack(nextTrack, restQueue, activePlaylistContextId, opts);

      // Trigger Smart Vibe Radio auto-queue when queue gets low
      if (restQueue.length <= 1 && vibeRadioEnabled) {
        void get().topUpAutoRadioIfNeeded();
      }
      return;
    }

    if (vibeRadioEnabled && currentTrack) {
      void get()
        .topUpAutoRadioIfNeeded()
        .then(() => {
          const freshQueue = get().queue;
          if (freshQueue.length > 0) {
            get().playTrack(freshQueue[0]!, freshQueue.slice(1), activePlaylistContextId, opts);
          }
        });
      return;
    }

    if (repeatMode === 'all' && activePlaylistContextId) {
      const pl = playlists.find((p) => p.id === activePlaylistContextId);
      if (pl && pl.tracks.length > 0) {
        get().playTrack(pl.tracks[0]!, pl.tracks.slice(1), pl.id);
        return;
      }
    }

    set({ isPlaying: false });
  },

  playPrev: () => {
    const { currentTime, activePlaylistContextId, playlists, currentTrack } = get();
    if (currentTime > 3) {
      get().seekTo(0);
      return;
    }
    if (activePlaylistContextId && currentTrack) {
      const pl = playlists.find((p) => p.id === activePlaylistContextId);
      if (pl) {
        const idx = pl.tracks.findIndex((t) => t.id === currentTrack.id);
        if (idx > 0) {
          const prevTrack = pl.tracks[idx - 1]!;
          get().playTrack(prevTrack, pl.tracks.slice(idx), pl.id);
          return;
        }
      }
    }
    get().seekTo(0);
  },

  seekTo: (sec) => {
    set({ currentTime: sec });
    audioBridge?.seek(sec);
  },

  setVolume: (v) => {
    const clamped = Math.max(0, Math.min(1, v));
    if (typeof window !== 'undefined' && clamped > 0) {
      profileStorage.setItem('auramix.volume', clamped.toFixed(3));
    }
    set({ volume: clamped, isMuted: clamped === 0 });
    audioBridge?.setVolume(clamped);
  },

  toggleMute: () => {
    const { isMuted, volume } = get();
    const nextMuted = !isMuted;
    set({ isMuted: nextMuted });
    audioBridge?.setVolume(nextMuted ? 0 : volume || 0.8);
  },

  toggleShuffle: () => set((s) => ({ shuffle: !s.shuffle })),

  cycleRepeatMode: () =>
    set((s) => ({
      repeatMode: s.repeatMode === 'off' ? 'all' : s.repeatMode === 'all' ? 'one' : 'off',
    })),

  enqueueTrack: (track) => {
    set((s) => ({ queue: [...s.queue, track] }));
    get().showToast(
      tx(
        get().language,
        `Đã thêm "${track.title}" vào cuối hàng chờ`,
        `Queued "${track.title}"`
      )
    );
  },

  enqueueTracks: (tracks) => {
    if (tracks.length === 0) return;
    set((s) => ({ queue: [...s.queue, ...tracks] }));
    get().showToast(
      tx(
        get().language,
        `Đã thêm ${tracks.length} bài vào cuối hàng chờ`,
        `Queued ${tracks.length} track${tracks.length > 1 ? 's' : ''}`
      )
    );
  },

  playTrackNext: (track) => {
    const { currentTrack, language } = get();
    if (!currentTrack) {
      get().playTrack(track, [], null);
      return;
    }
    set((s) => ({
      queue: [
        track,
        ...s.queue.filter(
          (item) => item.id !== track.id && (!track.streamId || item.streamId !== track.streamId)
        ),
      ],
    }));
    prefetchTrackStreams([track]);
    get().showToast(
      tx(
        language,
        `⏭ Sẽ phát tiếp theo: "${track.title}"`,
        `⏭ Playing next: "${track.title}"`
      )
    );
  },

  moveQueueTrack: (fromIdx, toIdx) => {
    set((s) => {
      if (
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= s.queue.length ||
        toIdx >= s.queue.length ||
        fromIdx === toIdx
      ) {
        return {};
      }
      const nextQueue = [...s.queue];
      const [moved] = nextQueue.splice(fromIdx, 1);
      if (!moved) return {};
      nextQueue.splice(toIdx, 0, moved);
      if (toIdx === 0) prefetchTrackStreams([moved]);
      return { queue: nextQueue };
    });
  },

  clearQueue: () => {
    const len = get().queue.length;
    if (len === 0) return;
    set({ queue: [] });
    get().showToast(
      tx(
        get().language,
        `Đã xóa ${len} bài khỏi hàng chờ`,
        `Cleared ${len} track${len > 1 ? 's' : ''} from queue`
      )
    );
  },

  sortQueueHarmonically: () => {
    const { queue, currentTrack, language } = get();
    if (queue.length < 2) return;
    const sorted = smartDjSortTracks(queue, currentTrack);
    set({ queue: sorted });
    prefetchTrackStreams(sorted.slice(0, 2));
    get().showToast(
      tx(
        language,
        '✨ Đã sắp xếp hàng chờ mượt mà theo BPM & vòng tròn Camelot',
        '✨ Harmonically sorted queue by BPM & Camelot Wheel'
      )
    );
  },

  saveQueueAsPlaylist: async (customName) => {
    const { currentTrack, queue, playlists, language } = get();
    const combined = [...(currentTrack ? [currentTrack] : []), ...queue];
    const uniqueTracks: Track[] = [];
    const seen = new Set<string>();
    for (const tr of combined) {
      const key = tr.streamId || tr.id;
      if (seen.has(key)) continue;
      seen.add(key);
      uniqueTracks.push(tr);
    }
    if (uniqueTracks.length === 0) return null;

    const plId = `pl-queue-${Date.now().toString(36)}`;
    const dateStamp = new Date().toLocaleDateString(language === 'vi' ? 'vi-VN' : 'en-US', {
      day: '2-digit',
      month: '2-digit',
    });
    const name =
      customName?.trim() ||
      tx(
        language,
        `Hàng chờ Mix (${dateStamp}) #${playlists.length + 1}`,
        `Queue Mix (${dateStamp}) #${playlists.length + 1}`
      );
    const transitions: Record<string, TransitionConfig> = {};
    for (let i = 0; i < uniqueTracks.length - 1; i++) {
      const a = uniqueTracks[i]!;
      const b = uniqueTracks[i + 1]!;
      transitions[`${a.id}->${b.id}`] = createPresetTransition(plId, a, b, 'Auto');
    }
    const newPl: Playlist = {
      id: plId,
      name,
      description: tx(
        language,
        `Lưu từ hàng chờ trực tiếp (${uniqueTracks.length} bài hát) • Phối hai deck`,
        `Saved from live queue (${uniqueTracks.length} tracks) • Dual-Deck Mix`
      ),
      coverUrl:
        uniqueTracks[0]?.coverUrl ||
        `/api/cover/artwork?title=${encodeURIComponent(name)}&artist=AuraMix`,
      mixMode: true,
      sourceType: 'user',
      tracks: uniqueTracks,
      transitions,
    };

    set((s) => ({
      playlists: [newPl, ...s.playlists],
      activePlaylistId: newPl.id,
      activePlaylistContextId: newPl.id,
    }));

    try {
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newPl),
      });
    } catch {
      // Offline safe
    }

    get().showToast(
      tx(
        language,
        `✓ Đã lưu hàng chờ thành playlist "${newPl.name}" (${uniqueTracks.length} bài)`,
        `✓ Saved queue as playlist "${newPl.name}" (${uniqueTracks.length} tracks)`
      )
    );
    return newPl;
  },

  createReplayMix: async (customName) => {
    const { playlists, favorites, currentTrack, language } = get();
    let data: ReplayMixResponse;
    try {
      const resp = await fetch('/api/stats/replay?days=30');
      if (!resp.ok) throw new Error('replay unavailable');
      data = (await resp.json()) as ReplayMixResponse;
    } catch {
      get().showToast(
        tx(language, 'Không thể tạo Replay Mix — kiểm tra kết nối máy chủ', 'Could not build Replay Mix — check server connection')
      );
      return null;
    }
    const known = buildKnownTrackMap(playlists, favorites, [currentTrack]);
    const tracks: Track[] = [];
    const seen = new Set<string>();
    for (const entry of data.tracks ?? []) {
      const track = findHistoryTrack(entry, known);
      if (!track) continue;
      const key = track.streamId || track.id;
      if (seen.has(key)) continue;
      seen.add(key);
      tracks.push(track);
    }
    if (tracks.length === 0) {
      get().showToast(
        tx(
          language,
          'Chưa đủ lịch sử nghe để tạo Replay Mix — hãy nghe thêm vài bài nhé!',
          'Not enough listening history for a Replay Mix yet — play a few more tracks!'
        )
      );
      return null;
    }
    const plId = `pl-replay-${Date.now().toString(36)}`;
    const dateStamp = new Date().toLocaleDateString(language === 'vi' ? 'vi-VN' : 'en-US', {
      day: '2-digit',
      month: '2-digit',
    });
    const name =
      customName?.trim() ||
      tx(language, `Replay Mix 30 ngày (${dateStamp})`, `Replay Mix 30 days (${dateStamp})`);
    const transitions: Record<string, TransitionConfig> = {};
    for (let i = 0; i < tracks.length - 1; i++) {
      const a = tracks[i]!;
      const b = tracks[i + 1]!;
      transitions[`${a.id}->${b.id}`] = createPresetTransition(plId, a, b, 'Auto');
    }
    const newPl: Playlist = {
      id: plId,
      name,
      description: tx(
        language,
        `Tạo từ ${data.totalPlays} lượt nghe trong ${data.days} ngày qua • ${tracks.length} bài hay nhất`,
        `Built from ${data.totalPlays} plays in the last ${data.days} days • Top ${tracks.length} tracks`
      ),
      coverUrl: tracks[0]?.coverUrl || `/api/cover/artwork?title=${encodeURIComponent(name)}&artist=AuraMix`,
      mixMode: true,
      sourceType: 'user',
      tracks,
      transitions,
    };
    set((s) => ({
      playlists: [newPl, ...s.playlists],
      activePlaylistId: newPl.id,
      activePlaylistContextId: newPl.id,
    }));
    try {
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newPl),
      });
    } catch {
      // Offline safe
    }
    get().showToast(
      tx(
        language,
        `✓ Đã tạo Replay Mix "${newPl.name}" (${tracks.length} bài)`,
        `✓ Created Replay Mix "${newPl.name}" (${tracks.length} tracks)`
      )
    );
    return newPl;
  },

  removeQueueIndex: (idx) => {
    set((s) => ({ queue: s.queue.filter((_, i) => i !== idx) }));
  },

  setPlaybackTelemetry: (patch) => set(patch),
  recordPlaybackStarted: () => {
    if (get().consecutiveFailures !== 0 || get().playbackError !== null) {
      set({ consecutiveFailures: 0, playbackError: null });
    }
  },
  handlePlaybackFailure: (track, message) => {
    if (/AbortError|interrupted by a call to pause|interrupted by a new load request/i.test(message)) {
      return;
    }
    const st = get();
    const cur = st.currentTrack;
    // A live-mix attempt can fail after telemetry already cleared isTransitioning,
    // but the failed track is still parked at the head of the queue until it advances.
    const isIncomingFailure =
      (st.isTransitioning && st.incomingTrack?.id === track.id) || st.queue[0]?.id === track.id;
    if (!isIncomingFailure && st.isPlaying && cur && cur.id !== track.id) {
      // Another track has already superseded this stale failure — ignore!
      return;
    }
    const failures = st.consecutiveFailures + 1;
    const outgoingStillPlaying = isIncomingFailure && st.isPlaying;
    const circuitMsg =
      failures >= 2 && !outgoingStillPlaying
        ? `${message} • Circuit breaker halted playback after ${failures} failures`
        : message;
    set({
      consecutiveFailures: failures,
      playbackError: { track, message: circuitMsg },
      isBuffering: false,
      isPlaying: outgoingStillPlaying,
      isTransitioning: false,
      transitionHeld: false,
      transitionProgress: 0,
      activeRecipe: null,
      outgoingTrack: null,
      incomingTrack: null,
    });
    get().showToast(circuitMsg);
  },
  setPlaybackError: (err) => set({ playbackError: err, isBuffering: false, isPlaying: false }),
  applyRealTrackAnalysis: (streamId, analysis) => {
    audioBridge?.syncTrackAnalysis?.(streamId, analysis);
    const patchTrack = (t: Track): Track =>
      t.streamId === streamId || t.id === streamId
        ? {
            ...t,
            bpm: analysis.bpm,
            camelotKey: analysis.camelotKey,
            cueIn: analysis.cueIn,
            cueOut: analysis.cueOut,
            realEnd: analysis.realEnd,
            bpmConfidence: analysis.bpmConfidence,
            energy: analysis.energy,
            analyzed: true,
          }
        : t;

    set((s) => ({
      playlists: s.playlists.map((pl) => ({ ...pl, tracks: pl.tracks.map(patchTrack) })),
      queue: s.queue.map(patchTrack),
      searchResults: s.searchResults.map(patchTrack),
      searchTikTokResults: s.searchTikTokResults?.map(patchTrack) ?? null,
      currentTrack: s.currentTrack ? patchTrack(s.currentTrack) : null,
    }));
  },
  jumpToTransitionPreview: () => {
    const ok = audioBridge?.jumpToTransitionPreview?.() ?? false;
    if (ok) {
      get().showToast('Jumped to 5s before DJ transition — listen to Deck A → Deck B!');
    } else {
      get().showToast('Start playing a track with an upcoming queue song to preview transition');
    }
  },
  setVibeRadioEnabled: (enabled) => {
    if (typeof window !== 'undefined') {
      profileStorage.setItem('auramix.vibeRadioEnabled', enabled ? 'true' : 'false');
    }
    set({ vibeRadioEnabled: enabled });
    get().showToast(
      enabled
        ? 'Endless Auto-Radio ON — Tự động nối nhạc liên quan khi hết hàng chờ'
        : 'Endless Auto-Radio OFF'
    );
  },
  setClickMixStyle: (style) => {
    if (typeof window !== 'undefined') {
      profileStorage.setItem('auramix.clickMixStyle', style);
    }
    set({ clickMixStyle: style });
  },
  setClickMixHotDrop: (hotDrop) => {
    if (typeof window !== 'undefined') {
      profileStorage.setItem('auramix.clickMixHotDrop', hotDrop ? 'true' : 'false');
    }
    set({ clickMixHotDrop: hotDrop });
  },
  setManualTransitionMix: (ratio) => {
    audioBridge?.setManualTransitionMix?.(ratio);
  },
  toggleTransitionHold: () => {
    const held = audioBridge?.toggleTransitionHold?.() ?? false;
    set({ transitionHeld: held });
    get().showToast(
      held
        ? 'Mashup Lock ON — Both songs locked together live!'
        : 'Mashup Released — Finishing smooth glide into incoming song'
    );
  },
  completeTransitionNow: () => {
    audioBridge?.completeTransitionNow?.();
  },
  triggerLiveTransitionFx: (fx) => {
    audioBridge?.triggerLiveTransitionFx?.(fx);
  },

  openTransitionEditor: (playlistId, fromTrack, toTrack) => {
    const pl = get().playlists.find((p) => p.id === playlistId);
    const key = `${fromTrack.id}->${toTrack.id}`;
    const existing = pl?.transitions?.[key];
    const config = existing ?? createPresetTransition(playlistId, fromTrack, toTrack, 'Auto');
    set({
      rightPanel: 'transition',
      editingPair: {
        playlistId,
        fromTrack,
        toTrack,
        config: { ...config },
      },
    });
  },

  updateEditingTransition: (patch) => {
    const current = get().editingPair;
    if (!current) return;
    set({
      editingPair: {
        ...current,
        config: {
          ...current.config,
          ...patch,
          preset: patch.preset ?? 'Custom',
        },
      },
    });
  },

  applyTransitionPreset: (preset) => {
    const current = get().editingPair;
    if (!current) return;
    const fresh = createPresetTransition(
      current.playlistId,
      current.fromTrack,
      current.toTrack,
      preset
    );
    set({
      editingPair: {
        ...current,
        config: fresh,
      },
    });
  },

  saveEditingTransition: async () => {
    const editing = get().editingPair;
    if (!editing) return;
    audioBridge?.stopAudition?.();

    const pl = get().playlists.find((p) => p.id === editing.playlistId);
    if (!pl) return;
    const key = `${editing.fromTrack.id}->${editing.toTrack.id}`;
    const updated: Playlist = {
      ...pl,
      mixMode: true,
      transitions: {
        ...pl.transitions,
        [key]: editing.config,
      },
    };
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === pl.id ? updated : p)),
    }));
    try {
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    } catch {
      // ignore
    }
    const lang = get().language;
    get().showToast(
      tx(
        lang,
        `✓ Đã lưu chuyển bài ${editing.config.preset} (${editing.config.overlapSeconds}s)`,
        `✓ Saved ${editing.config.preset} transition (${editing.config.overlapSeconds}s)`
      )
    );
  },

  applyTransitionToEntirePlaylist: async () => {
    const editing = get().editingPair;
    if (!editing) return;
    audioBridge?.stopAudition?.();

    const pl = get().playlists.find((p) => p.id === editing.playlistId);
    if (!pl || pl.tracks.length < 2) return;

    const template = editing.config;
    const nextTransitions: Record<string, TransitionConfig> = {};
    for (let i = 0; i < pl.tracks.length - 1; i++) {
      const a = pl.tracks[i]!;
      const b = pl.tracks[i + 1]!;
      const key = `${a.id}->${b.id}`;
      const harm = getHarmonicCompatibility(a.camelotKey, b.camelotKey);
      const basePreset =
        template.preset === 'Auto'
          ? createPresetTransition(pl.id, a, b, 'Auto')
          : createPresetTransition(
              pl.id,
              a,
              b,
              harm.label === 'Clash Risk' && template.eqMode === 'center_bass_swap'
                ? 'Velvet Wash'
                : template.preset
            );
      nextTransitions[key] =
        template.preset === 'Auto'
          ? {
              ...basePreset,
              overlapSeconds: template.overlapSeconds,
              snapToBeat: template.snapToBeat,
              beatmatch: template.beatmatch,
            }
          : {
              ...basePreset,
              overlapSeconds: template.overlapSeconds,
              volumeCurve: template.volumeCurve,
              eqMode:
                harm.label === 'Clash Risk' && template.eqMode === 'center_bass_swap'
                  ? 'smooth_bass_fade'
                  : template.eqMode,
              filterMode: template.filterMode,
              fxMode: template.fxMode,
              loopMode: template.loopMode,
              snapToBeat: template.snapToBeat,
              beatmatch: template.beatmatch,
            };
    }

    const updated: Playlist = {
      ...pl,
      mixMode: true,
      transitions: nextTransitions,
    };
    set((s) => ({
      playlists: s.playlists.map((p) => (p.id === pl.id ? updated : p)),
      mixCascadeTick: s.mixCascadeTick + 1,
    }));
    try {
      await fetch('/api/playlists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    } catch {
      // ignore
    }
    const pairCount = pl.tracks.length - 1;
    const lang = get().language;
    get().showToast(
      tx(
        lang,
        `✓ Đã áp dụng chuyển bài ${template.preset} (${template.overlapSeconds}s) cho toàn bộ ${pairCount} cặp bài!`,
        `✓ Applied ${template.preset} (${template.overlapSeconds}s) across all ${pairCount} pairs!`
      )
    );
  },

  calibrateTrackBpm: async (trackId, nextBpm) => {
    const clampedBpm = Math.max(50, Math.min(220, Math.round(nextBpm)));
    const baseKey = trackId.split('#')[0] ?? trackId;
    const matches = (t: Track) =>
      t.id === trackId ||
      t.id === baseKey ||
      t.originalTrackId === trackId ||
      t.originalTrackId === baseKey ||
      (t.id.split('#')[0] ?? t.id) === baseKey;

    const changedPlaylists: Playlist[] = [];
    set((s) => {
      const patch = (t: Track): Track => (matches(t) ? { ...t, bpm: clampedBpm } : t);
      const nextPlaylists = s.playlists.map((pl) => {
        if (!pl.tracks.some(matches)) return pl;
        const updatedPl = { ...pl, tracks: pl.tracks.map(patch) };
        changedPlaylists.push(updatedPl);
        return updatedPl;
      });
      const nextEditing = s.editingPair
        ? {
            ...s.editingPair,
            fromTrack: patch(s.editingPair.fromTrack),
            toTrack: patch(s.editingPair.toTrack),
          }
        : null;
      return {
        playlists: nextPlaylists,
        favorites: s.favorites.map(patch),
        queue: s.queue.map(patch),
        currentTrack: s.currentTrack ? patch(s.currentTrack) : null,
        editingPair: nextEditing,
      };
    });

    for (const pl of changedPlaylists) {
      try {
        await fetch('/api/playlists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(pl),
        });
      } catch {
        // ignore offline
      }
    }

    const lang = get().language;
    get().showToast(
      tx(
        lang,
        `✓ Đã hiệu chỉnh nhịp bài hát thành ${clampedBpm} BPM`,
        `✓ Calibrated track tempo to ${clampedBpm} BPM`
      )
    );
  },

  setJamInviteCode: (code) => set({ jamInviteCode: code }),

  closeRightPanel: () => {
    audioBridge?.stopAudition?.();
    set({ rightPanel: 'none', editingPair: null });
  },

  setRightPanel: (mode) => {
    audioBridge?.stopAudition?.();
    set((s) => ({ rightPanel: s.rightPanel === mode ? 'none' : mode }));
  },

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setLyricsOpen: (open) => {
    if (open && !get().currentTrack) {
      const activePl =
        get().playlists.find((p) => p.id === get().activePlaylistId && p.tracks.length > 0) ??
        get().playlists.find((p) => p.tracks.length > 0);
      const fallback = activePl?.tracks[0] ?? get().favorites[0] ?? null;
      if (fallback) {
        set({
          currentTrack: fallback,
          duration: fallback.duration || 0,
          queue: activePl ? activePl.tracks.slice(1) : get().queue,
          activePlaylistContextId: activePl?.id ?? get().activePlaylistContextId,
          lyricsOpen: true,
          nebulaStageOpen: false,
        });
        return;
      }
      get().showToast(
        tx(
          get().language,
          'Hãy chọn hoặc phát một bài hát để mở Sân khấu Toàn màn hình',
          'Select or play a song first to open Full-Screen Stage'
        )
      );
      return;
    }
    set(open ? { lyricsOpen: true, nebulaStageOpen: false } : { lyricsOpen: false });
  },
  setLyricsVisualStyle: (style) => set({ lyricsVisualStyle: style }),
  setNebulaStageOpen: (open) => {
    if (open && !get().currentTrack) {
      const activePl =
        get().playlists.find((p) => p.id === get().activePlaylistId && p.tracks.length > 0) ??
        get().playlists.find((p) => p.tracks.length > 0);
      const fallback = activePl?.tracks[0] ?? get().favorites[0] ?? null;
      if (fallback) {
        set({
          currentTrack: fallback,
          duration: fallback.duration || 0,
          queue: activePl ? activePl.tracks.slice(1) : get().queue,
          activePlaylistContextId: activePl?.id ?? get().activePlaylistContextId,
          nebulaStageOpen: true,
          lyricsOpen: false,
        });
        return;
      }
      get().showToast(
        tx(
          get().language,
          'Hãy chọn hoặc phát một bài hát trước khi mở Aura Nebula',
          'Select or play a song first to launch Aura Nebula'
        )
      );
      return;
    }
    set(open ? { nebulaStageOpen: true, lyricsOpen: false } : { nebulaStageOpen: false });
  },
  setNebulaLayout: (layout) => {
    try {
      profileStorage.setItem('auramix.nebulaLayout', layout);
    } catch {
      // ignore
    }
    set({ nebulaLayout: layout });
  },
  setNebulaShowClock: (show) => {
    try {
      profileStorage.setItem('auramix.nebulaShowClock', String(show));
    } catch {
      // ignore
    }
    set({ nebulaShowClock: show });
  },
  setNebulaBackdropOn: (on) => {
    try {
      profileStorage.setItem('auramix.nebulaBackdrop', String(on));
    } catch {
      // ignore
    }
    set({ nebulaBackdropOn: on });
  },
  setNebulaBuddiesOn: (on) => {
    try {
      profileStorage.setItem('auramix.nebulaBuddies', String(on));
    } catch {
      // ignore
    }
    set({ nebulaBuddiesOn: on });
  },
  setNebulaEffectsOn: (on) => {
    try {
      profileStorage.setItem('auramix.nebulaEffects', String(on));
    } catch {
      // ignore
    }
    set({ nebulaEffectsOn: on });
  },
  setNebulaQuality: (quality) => {
    try {
      profileStorage.setItem('auramix.nebulaQuality', quality);
    } catch {
      // ignore
    }
    set({ nebulaQuality: quality });
  },
  setShowDualLangLyrics: (show) => set({ showDualLangLyrics: show }),
  setDspPopoverOpen: (open) => set({ dspPopoverOpen: open }),
  setSyncModalOpen: (open) => set({ syncModalOpen: open }),
  setPendingSyncUrl: (url) => set({ pendingSyncUrl: url }),
  setVaultModalOpen: (open) => set({ vaultModalOpen: open }),
  setWrappedModalOpen: (open) => set({ wrappedModalOpen: open }),
  setTimersPopoverOpen: (open) => set({ timersPopoverOpen: open }),
  setPipActive: (active) => set({ pipActive: active }),
  setSwapTargetTrack: (track) => set({ swapTargetTrack: track }),

  swapTrackStream: async (trackId, newStreamTrack) => {
    const nextStreamId = newStreamTrack.streamId;
    const baseKey = trackId.split('#')[0] ?? trackId;
    set((s) => {
      const matches = (t: Track): boolean =>
        t.id === trackId ||
        t.id === baseKey ||
        t.originalTrackId === trackId ||
        t.originalTrackId === baseKey ||
        (t.id.split('#')[0] ?? t.id) === baseKey;
      const patchTrack = (t: Track): Track =>
        matches(t) ? { ...t, streamId: nextStreamId, matchConfidence: 100 } : t;
      const nextPlaylists = s.playlists.map((pl) => ({
        ...pl,
        tracks: pl.tracks.map(patchTrack),
      }));
      const nextFavorites = s.favorites.map(patchTrack);
      return {
        playlists: nextPlaylists,
        favorites: nextFavorites,
        favoriteKeySet: buildFavSet(nextFavorites),
        searchResults: s.searchResults.map(patchTrack),
        searchTikTokResults: s.searchTikTokResults?.map(patchTrack) ?? null,
        queue: s.queue.map(patchTrack),
        currentTrack: s.currentTrack && matches(s.currentTrack) ? patchTrack(s.currentTrack) : s.currentTrack,
        swapTargetTrack: null,
      };
    });

    try {
      await fetch('/api/mappings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackKey: trackId, streamId: nextStreamId, confidence: 100 }),
      });
    } catch {
      // ignore
    }

    const updatedCurrent = get().currentTrack;
    if (updatedCurrent && (updatedCurrent.id === trackId || (updatedCurrent.id.split('#')[0] ?? '') === baseKey)) {
      audioBridge?.loadAndPlay(updatedCurrent);
    }
    const lang = get().language;
    get().showToast(
      tx(
        lang,
        `✓ Đã đổi nguồn âm thanh sang "${newStreamTrack.title}"`,
        `✓ Swapped audio stream to "${newStreamTrack.title}"`
      )
    );
  },

  updateDsp: (patch) => {
    const nextDsp: DspState = { ...get().dsp, ...patch };
    if (patch.playbackRate !== undefined) {
      nextDsp.playbackRate = Math.max(
        0.75,
        Math.min(1.5, Math.round(Number(patch.playbackRate) * 100) / 100)
      );
      if (Math.abs(nextDsp.playbackRate - 1) > 0.005) {
        nextDsp.slowedReverb = false;
        nextDsp.nightcore = false;
      }
    }
    // Slowed+Reverb and Nightcore are mutually exclusive speed modes
    if (patch.slowedReverb) {
      nextDsp.nightcore = false;
      nextDsp.playbackRate = 1.0;
    }
    if (patch.nightcore) {
      nextDsp.slowedReverb = false;
      nextDsp.playbackRate = 1.0;
    }
    saveDspStateToStorage(nextDsp);
    set({ dsp: nextDsp });
    audioBridge?.syncDsp(nextDsp);
  },

  setEqPreset: (preset) => {
    const curDsp = get().dsp;
    let bands: number[];
    if (preset === 'Custom') {
      const savedCustom = loadSavedCustomEqBands();
      const hasNonZeroSaved = savedCustom.some((v) => Math.abs(v) > 0.01);
      const hasNonZeroCurrent = curDsp.eqBands.some((v) => Math.abs(v) > 0.01);
      bands = hasNonZeroSaved
        ? savedCustom
        : hasNonZeroCurrent
          ? [...curDsp.eqBands]
          : [...EQ_PRESETS.Flat];
    } else {
      bands = [...(EQ_PRESETS[preset] ?? EQ_PRESETS.Flat)];
    }
    const nextDsp: DspState = {
      ...curDsp,
      eqEnabled: true,
      eqPreset: preset,
      eqBands: bands,
    };
    saveDspStateToStorage(nextDsp);
    set({ dsp: nextDsp });
    audioBridge?.syncDsp(nextDsp);
  },

  setEqBand: (index, gainDb) => {
    const curDsp = get().dsp;
    const bands = [...curDsp.eqBands];
    bands[index] = Math.max(-12, Math.min(12, gainDb));
    saveCustomEqBands(bands);
    const nextDsp: DspState = {
      ...curDsp,
      eqEnabled: true,
      eqPreset: 'Custom',
      eqBands: bands,
    };
    saveDspStateToStorage(nextDsp);
    set({ dsp: nextDsp });
    audioBridge?.syncDsp(nextDsp);
  },

  setAmbientLevel: (channel, level) => {
    const nextDsp: DspState = {
      ...get().dsp,
      ambient: {
        ...get().dsp.ambient,
        [channel]: Math.max(0, Math.min(1, level)),
      },
    };
    saveDspStateToStorage(nextDsp);
    set({ dsp: nextDsp });
    audioBridge?.syncDsp(nextDsp);
  },

  refreshOfflineFlags: (trackIds, playlistIds) => {
    set({
      offlineTrackIds: new Set(trackIds),
      offlinePlaylistIds: new Set(playlistIds),
    });
  },

  addLocalTracks: (tracks) => {
    set((s) => {
      const mergedLocal = [...tracks, ...s.localTracks];
      let targetPl = s.playlists.find((p) => p.id === 'pl-local-files');
      let nextPlaylists = [...s.playlists];
      if (!targetPl) {
        targetPl = {
          id: 'pl-local-files',
          name: 'Local Dropped Audio',
          description: 'Lossless local audio files analyzed directly in browser',
          coverUrl: tracks[0]?.coverUrl || '/api/cover/artwork?title=Local+Vault&artist=On+Device',
          mixMode: true,
          sourceType: 'local',
          tracks: mergedLocal,
          transitions: {},
        };
        nextPlaylists = [targetPl, ...nextPlaylists];
      } else {
        targetPl = { ...targetPl, tracks: mergedLocal };
        nextPlaylists = nextPlaylists.map((p) => (p.id === 'pl-local-files' ? targetPl! : p));
      }
      return {
        localTracks: mergedLocal,
        playlists: nextPlaylists,
        activePlaylistId: 'pl-local-files',
        centerView: 'playlist',
      };
    });
    get().showToast(`Imported ${tracks.length} local audio file${tracks.length > 1 ? 's' : ''}`);
  },

  setSleepTimerMinutes: (minutes, endOfTrack = false) => {
    const lang = get().language;
    if (!minutes && !endOfTrack) {
      set({ sleepTimerEndsAt: null, sleepEndOfTrack: false });
      get().showToast(tx(lang, 'Đã tắt hẹn giờ ngủ', 'Sleep timer cancelled'));
      return;
    }
    if (endOfTrack) {
      set({ sleepTimerEndsAt: null, sleepEndOfTrack: true });
      get().showToast(
        tx(
          lang,
          'Nhạc sẽ tự giảm dần và dừng êm ái khi hết bài hiện tại',
          'Playback will fade out gently at the end of this track'
        )
      );
      return;
    }
    const clamped = Math.max(1, Math.min(240, Math.round(minutes || 15)));
    set({
      sleepTimerEndsAt: Date.now() + clamped * 60_000,
      sleepEndOfTrack: false,
    });
    get().showToast(
      tx(lang, `🌙 Đã đặt hẹn giờ ngủ ${clamped} phút`, `🌙 Sleep timer set for ${clamped} min`)
    );
  },

  setFocusTimerMinutes: (minutes, mode = 'Focus') => {
    const lang = get().language;
    if (!minutes) {
      set({ focusTimerEndsAt: null });
      get().showToast(tx(lang, 'Đã hủy phiên Pomodoro', 'Focus timer cancelled'));
      return;
    }
    const clamped = Math.max(1, Math.min(240, Math.round(minutes)));
    set({
      focusTimerEndsAt: Date.now() + clamped * 60_000,
      focusModeLabel: mode,
    });
    const labelVi = mode === 'Break' ? 'Nghỉ giải lao' : 'Tập trung';
    get().showToast(
      tx(
        lang,
        `⏱ Đã bắt đầu phiên ${labelVi} (${clamped} phút)`,
        `⏱ ${mode} session started (${clamped} min)`
      )
    );
  },

  extendActiveTimerMinutes: (extraMinutes, target) => {
    const lang = get().language;
    const addMs = Math.max(1, Math.round(extraMinutes)) * 60_000;
    if (target === 'sleep') {
      const base = Math.max(Date.now(), get().sleepTimerEndsAt ?? Date.now());
      set({ sleepTimerEndsAt: base + addMs, sleepEndOfTrack: false });
      get().showToast(
        tx(
          lang,
          `🌙 Đã cộng thêm +${extraMinutes} phút vào hẹn giờ ngủ`,
          `🌙 Added +${extraMinutes} min to sleep timer`
        )
      );
    } else {
      const base = Math.max(Date.now(), get().focusTimerEndsAt ?? Date.now());
      set({ focusTimerEndsAt: base + addMs });
      get().showToast(
        tx(
          lang,
          `⏱ Đã cộng thêm +${extraMinutes} phút vào phiên Pomodoro`,
          `⏱ Added +${extraMinutes} min to Focus timer`
        )
      );
    }
  },

  setJamState: (room, connected, peerId) =>
    set((s) => ({
      jamRoom: room,
      jamConnected: connected,
      jamPeerId: peerId !== undefined ? peerId : s.jamPeerId,
    })),

  fetchFavorites: async () => {
    try {
      const resp = await fetch('/api/favorites');
      if (!resp.ok) return;
      const data = (await resp.json()) as { favorites?: Track[] };
      const list = data.favorites ?? [];
      const keys = new Set<string>();
      for (const t of list) {
        keys.add(t.id);
        if (t.streamId) keys.add(t.streamId);
      }
      set({ favorites: list, favoriteKeySet: keys });
    } catch {
      // ignore offline
    }
  },

  toggleFavorite: async (track) => {
    const prevList = get().favorites;
    const isLiked =
      get().favoriteKeySet.has(track.id) ||
      Boolean(track.streamId && get().favoriteKeySet.has(track.streamId));

    const optimisticList = isLiked
      ? prevList.filter((t) => t.id !== track.id && (!track.streamId || t.streamId !== track.streamId))
      : [{ ...track, addedAt: new Date().toISOString() }, ...prevList];

    const rebuildSet = (items: Track[]) => {
      const s = new Set<string>();
      for (const t of items) {
        s.add(t.id);
        if (t.streamId) s.add(t.streamId);
      }
      return s;
    };

    set({ favorites: optimisticList, favoriteKeySet: rebuildSet(optimisticList) });
    get().showToast(
      isLiked
        ? tx(
            get().language,
            `Đã bỏ "${track.title}" khỏi Yêu thích`,
            `Removed "${track.title}" from Favorites`
          )
        : tx(
            get().language,
            `♥ Đã thêm "${track.title}" vào Yêu thích`,
            `♥ Added "${track.title}" to Favorites`
          )
    );

    try {
      const resp = await fetch('/api/favorites/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ track }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { favorites?: Track[] };
        if (Array.isArray(data.favorites)) {
          set({ favorites: data.favorites, favoriteKeySet: rebuildSet(data.favorites) });
        }
      }
    } catch {
      // keep optimistic state
    }
  },

  openFavoritesView: () => {
    const { navHistory, navIndex } = get();
    const trimmed = navHistory.slice(0, navIndex + 1);
    trimmed.push({ view: 'favorites', playlistId: null });
    set({
      centerView: 'favorites',
      navHistory: trimmed,
      navIndex: trimmed.length - 1,
      mobileLibraryOpen: false,
    });
    void get().fetchFavorites();
  },

  openRadio: () => {
    const { centerView, navHistory, navIndex } = get();
    const history = navHistory.slice(0, navIndex + 1);
    if (centerView !== 'radio') history.push({ view: 'radio', playlistId: null });
    set({ centerView: 'radio', navHistory: history, navIndex: history.length - 1, mobileLibraryOpen: false });
  },

  fetchRecentHistory: async () => {
    try {
      const resp = await fetch('/api/stats/recent?limit=40');
      if (!resp.ok) return;
      const data = (await resp.json()) as { history?: PlayHistoryEntry[] };
      set({ recentHistory: data.history ?? [] });
    } catch {
      // ignore
    }
  },

  clearRecentHistory: async () => {
    try {
      await fetch('/api/stats/recent', { method: 'DELETE' });
      set({ recentHistory: [] });
      get().showToast(
        tx(get().language, 'Đã xóa lịch sử phát gần đây', 'Cleared recent listening history')
      );
    } catch {
      // ignore
    }
  },

  setSponsorBlockEnabled: (enabled) => {
    if (typeof window !== 'undefined') {
      profileStorage.setItem('auramix.sponsorBlockEnabled', enabled ? 'true' : 'false');
    }
    set({ sponsorBlockEnabled: enabled });
    get().showToast(
      enabled
        ? tx(
            get().language,
            'SponsorBlock BẬT — Tự động bỏ qua đoạn giới thiệu/ngoài nhạc trong MV',
            'SponsorBlock ON — Auto-skipping non-music MV segments'
          )
        : 'SponsorBlock OFF'
    );
  },

  setCurrentSponsorSegments: (segments) => set({ currentSponsorSegments: segments }),

  cycleAbLoop: () => {
    const { currentTrack, abLoop, currentTime, duration, language } = get();
    if (!currentTrack) return;
    const t = Math.max(0, currentTime);
    const maxDur = Math.max(1, duration || currentTrack.duration || 1);

    if (!abLoop) {
      const stamp = `${Math.floor(t / 60)}:${Math.floor(t % 60).toString().padStart(2, '0')}`;
      set({ abLoop: { start: t, end: null } });
      get().showToast(
        tx(
          language,
          `A–B Loop: Đã đặt điểm A (${stamp}) — Ấn lần nữa để khóa điểm B`,
          `A–B Loop: Point A set (${stamp}) — Tap again to lock Point B`
        )
      );
      return;
    }

    if (abLoop.end === null) {
      const end = t > abLoop.start + 1.0 ? t : Math.min(maxDur, abLoop.start + 12);
      set({ abLoop: { start: abLoop.start, end } });
      get().showToast(
        tx(
          language,
          `🔁 Đang lặp đoạn A–B (${Math.round(end - abLoop.start)}s)`,
          `🔁 Looping A–B segment (${Math.round(end - abLoop.start)}s)`
        )
      );
      return;
    }

    set({ abLoop: null });
    get().showToast(tx(language, 'Đã tắt lặp đoạn A–B', 'A–B Loop turned off'));
  },

  clearAbLoop: () => set({ abLoop: null }),

  setVisualizerEnabled: (enabled) => {
    if (typeof window !== 'undefined') {
      profileStorage.setItem('auramix.visualizerEnabled', enabled ? 'true' : 'false');
    }
    set({ visualizerEnabled: enabled });
  },

  setSessionResumeEnabled: (enabled) => {
    if (typeof window !== 'undefined') {
      profileStorage.setItem('auramix.sessionResumeEnabled', enabled ? 'true' : 'false');
    }
    set({ sessionResumeEnabled: enabled });
  },

  setLyricsOffsetSec: (offset) => {
    const clamped = Math.max(-5, Math.min(5, Math.round(offset * 4) / 4));
    const track = get().currentTrack;
    if (track) {
      const storageKey = `auramix.lyricsOffset.${track.streamId || track.id}`;
      if (clamped === 0) profileStorage.removeItem(storageKey);
      else profileStorage.setItem(storageKey, String(clamped));
    }
    set({ lyricsOffsetSec: clamped });
  },

  setLyricsTranslateLang: (lang) => {
    if (typeof window !== 'undefined') {
      profileStorage.setItem('auramix.lyricsTranslateLang', lang);
    }
    set({ lyricsTranslateLang: lang });
  },

  setSettingsModalOpen: (open, tab) =>
    set((s) => ({
      settingsModalOpen: open,
      settingsModalTab: tab ?? s.settingsModalTab,
    })),

  setTiktokModalOpen: (open) => set({ tiktokModalOpen: open }),

  setUpdateStatus: (status) => set({ updateStatus: status }),

  downloadTrackToComputer: async (track) => {
    const lang = get().language;
    const targetId = (track.streamId || track.id || '').trim();
    if (!targetId || targetId.startsWith('local:') || track.source === 'local') {
      get().showToast(
        tx(
          lang,
          'Bài nhạc này đã nằm sẵn trên thiết bị của bạn',
          'This track is already stored locally on your device'
        )
      );
      return;
    }
    const safeName =
      `${track.artist || 'AuraMix'} - ${track.title || 'Track'}`
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
        .replace(/\s+/g, ' ')
        .replace(/[. ]+$/g, '')
        .trim()
        .slice(0, 110) || 'AuraMix-Track';
    const offline = (track.isOffline || get().offlineTrackIds.has(track.id))
      ? await getSavedAudioBlob(track.id).catch(() => null) : null;
    const localUrl = offline ? URL.createObjectURL(offline) : null;
    const isDirectTt = /^tt:\d+/i.test(targetId);
    const url = isDirectTt
      ? `/api/tiktok/download-audio/${encodeURIComponent(targetId)}?title=${encodeURIComponent(
          track.title
        )}&artist=${encodeURIComponent(track.artist)}`
      : `/api/download/${encodeURIComponent(targetId)}?title=${encodeURIComponent(
          track.title
        )}&artist=${encodeURIComponent(track.artist)}&album=${encodeURIComponent(track.album || 'AuraMix')}`;
    const a = document.createElement('a');
    a.href = localUrl ?? url;
    const ext = offline?.type.includes('webm') ? 'webm' : offline?.type.includes('mpeg') ? 'mp3'
      : offline?.type.includes('wav') ? 'wav' : offline?.type.includes('ogg') ? 'ogg' : 'm4a';
    const iosBridge = (
      window as unknown as {
        webkit?: { messageHandlers?: { auramix?: { postMessage?: (msg: Record<string, unknown>) => void } } };
      }
    ).webkit?.messageHandlers?.auramix;
    if (localUrl && typeof iosBridge?.postMessage === 'function') {
      const blobUrl = localUrl;
      void fetch(blobUrl)
        .then((r) => r.blob())
        .then(
          (blob) =>
            new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => {
                const dataUrl = String(reader.result || '');
                resolve(dataUrl.slice(dataUrl.indexOf(',') + 1));
              };
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(blob);
            })
        )
        .then((base64) => {
          iosBridge!.postMessage!({ type: 'saveFile', filename: `${safeName}.${ext}`, base64 });
        })
        .catch(() => {
          get().showToast(
            tx(lang, 'Không thể lưu tệp nhạc. Vui lòng thử lại.', 'Could not save the audio file. Please try again.')
          );
        });
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      get().showToast(
        tx(lang, `⏳ Đang lưu "${track.title}" vào Tệp...`, `⏳ Saving "${track.title}" to Files...`)
      );
      return;
    }
    a.download = `${safeName}.${ext}`;
    if (localUrl) setTimeout(() => URL.revokeObjectURL(localUrl), 60_000);
    document.body.appendChild(a);
    a.click();
    a.remove();
    get().showToast(
      tx(
        lang,
        `⏳ Đang tải nhạc "${track.title}" về thiết bị...`,
        `⏳ Downloading "${track.title}" to your device...`
      )
    );
  },

  downloadTikTokVideoToComputer: (track) => {
    const lang = get().language;
    if (!track.streamId || !/^tt:\d+/i.test(track.streamId)) {
      get().showToast(
        tx(
          lang,
          'Chỉ link video TikTok gốc mới hỗ trợ tải Video MP4',
          'Only direct TikTok video links support MP4 video download'
        )
      );
      return;
    }
    const safeName =
      `${track.artist || 'TikTok'} - ${track.title || 'Video'} (TikTok HD)`
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
        .replace(/\s+/g, ' ')
        .replace(/[. ]+$/g, '')
        .trim()
        .slice(0, 110) || 'AuraMix-TikTok-Video';
    const url = `/api/tiktok/download-video/${encodeURIComponent(
      track.streamId
    )}?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.mp4`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    get().showToast(
      tx(
        lang,
        `⏳ Đang tải Video TikTok HD "${track.title}" (.mp4)...`,
        `⏳ Downloading TikTok HD Video "${track.title}" (.mp4)...`
      )
    );
  },

  topUpAutoRadioIfNeeded: async () => {
    const { vibeRadioEnabled, currentTrack, queue } = get();
    if (!vibeRadioEnabled || !currentTrack || queue.length > 1) return;
    const seed = queue[0] ?? currentTrack;
    const exclude = [
      currentTrack.streamId,
      ...queue.map((q) => q.streamId),
    ].filter(Boolean);
    try {
      const resp = await fetch(
        `/api/trending/radio?videoId=${encodeURIComponent(seed.streamId || '')}&title=${encodeURIComponent(
          seed.title
        )}&artist=${encodeURIComponent(seed.artist)}&exclude=${encodeURIComponent(exclude.join(','))}`
      );
      if (!resp.ok) return;
      const data = (await resp.json()) as { tracks?: Track[] };
      const incoming = (data.tracks ?? []).filter(
        (t) =>
          t.id !== get().currentTrack?.id &&
          !get().queue.some((q) => q.id === t.id || q.streamId === t.streamId)
      );
      if (incoming.length > 0) {
        set((s) => ({ queue: [...s.queue, ...incoming] }));
        prefetchTrackStreams(incoming.slice(0, 2));
        get().showToast(
          tx(
            get().language,
            `∞ Auto-Radio đã nối thêm ${incoming.length} bài hợp gu!`,
            `∞ Auto-Radio queued ${incoming.length} matching tracks!`
          )
        );
      }
    } catch {
      // ignore offline
    }
  },
}));
