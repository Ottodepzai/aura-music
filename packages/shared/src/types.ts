export type TrackSource = 'ytm' | 'youtube' | 'spotify' | 'tiktok' | 'local' | 'demo';

export type CamelotKey =
  | '1A' | '1B'
  | '2A' | '2B'
  | '3A' | '3B'
  | '4A' | '4B'
  | '5A' | '5B'
  | '6A' | '6B'
  | '7A' | '7B'
  | '8A' | '8B'
  | '9A' | '9B'
  | '10A' | '10B'
  | '11A' | '11B'
  | '12A' | '12B';

export interface Track {
  id: string;
  originalTrackId?: string; // Source track ID for a separately addressable playlist copy.
  streamId: string; // YouTube videoId, demo:id, or local:id
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds
  coverUrl: string;
  bpm: number;
  camelotKey: CamelotKey;
  addedAt: string; // ISO string
  publishedAt?: string; // Upload or premiere time reported by the music source.
  viewCount?: number; // Total video views reported by the source.
  spotifyId?: string;
  externalUrl?: string;
  matchConfidence?: number; // 0 - 100
  isOffline?: boolean;
  localObjectUrl?: string;
  beatOffset?: number; // seconds to first downbeat
  cueIn?: number; // smartCueIn: first clean musical transient > -38 dBFS minus 80ms
  cueOut?: number; // smartCueOut: backward-scanned natural outro sweet spot
  realEnd?: number; // audibleEnd: last moment above song-adaptive -32 dBFS body floor
  bpmConfidence?: number; // 0..1 autocorrelation confidence
  energy?: number; // 0..1 rhythmic energy
  analyzed?: boolean; // true once full-duration real PCM audio has been analyzed
}

export type MusicReleasePeriod = 'week' | 'month';
export type MusicReleaseRegion = 'vn' | 'global';

export type HotMusicTrack = Track & { popularity:
  | { kind: 'chart'; rank: number; url: string; frequency: 'daily' | 'weekly' }
  | { kind: 'views'; views: number }
};

export interface MusicReleases {
  period: MusicReleasePeriod;
  region: MusicReleaseRegion;
  checkedAt: number;
  songs: HotMusicTrack[];
  videos: HotMusicTrack[];
  stations: HotMusicTrack[];
}

export type AlchemyRecipe =
  | 'velvet_ethereal_wash'
  | 'liquid_harmonic_morph'
  | 'cosmic_dub_tail'
  | 'air_bridge_lift'
  | 'vinyl_brake_drop'
  | 'dreamscape_ambient_bridge';

export type DjSetArcId =
  | 'harmonic_silk_flow'
  | 'midnight_emotional_arc'
  | 'peak_hour_escalation'
  | 'sunset_lofi_drift';

export type AuraThemePreset =
  | 'aether_prism'
  | 'obsidian_gold'
  | 'celestial_kyoto'
  | 'pure_monolith'
  | 'neon_ember'
  | 'abyss_ocean'
  | 'neon_forest'
  | 'violet_nebula'
  | 'crimson_velvet'
  | 'solar_gold'
  | 'blue_hour'
  | 'holo_prism'
  | 'graffiti_pop'
  | 'iris_dream'
  | 'rose_quartz'
  | 'copper_sunset'
  | 'spatial_aurora';

export type ClickMixStyle =
  | 'auto'
  | 'silk'
  | 'club'
  | 'dub'
  | 'vinyl'
  | 'off';

export type TransitionPreset =
  | 'Auto'
  | 'Velvet Wash'
  | 'Liquid Morph'
  | 'Cosmic Dub'
  | 'Air-Bridge'
  | 'Vinyl Brake'
  | 'Dreamscape'
  | 'Fade'
  | 'Rise'
  | 'Blend'
  | 'Custom';

export type VolumeCurveType = 'smooth' | 'linear' | 'fast_cut' | 'full_overlap';
export type EqTransitionType = 'center_bass_swap' | 'smooth_bass_fade' | 'high_mid_blend' | 'none';
export type FilterTransitionType = 'none' | 'low_pass_out' | 'high_pass_in' | 'band_sweep';
export type FxTransitionType =
  | 'none'
  | 'echo_out'
  | 'ping_pong_dub'
  | 'reverb_wash'
  | 'shimmer_wash'
  | 'dreamscape_pad'
  | 'vinyl_brake';
export type LoopTransitionType = 'none' | 'outro_4beat' | 'intro_8beat';

export interface TransitionConfig {
  pairKey: string; // `${playlistId}:${fromTrackId}->${toTrackId}`
  fromTrackId: string;
  toTrackId: string;
  preset: TransitionPreset;
  recipe?: AlchemyRecipe;
  overlapSeconds: number; // 2 to 24
  offsetSeconds: number; // incoming smartCueIn / fine beat offset
  snapToBeat: boolean;
  volumeCurve: VolumeCurveType;
  eqMode: EqTransitionType;
  filterMode: FilterTransitionType;
  fxMode: FxTransitionType;
  loopMode: LoopTransitionType;
  beatmatch: boolean;
}

export interface TrackAnalysis {
  id: string;
  bpm: number;
  camelotKey: CamelotKey;
  beatOffset: number;
  duration: number;
  cueIn: number;
  cueOut: number;
  realEnd?: number;
  bpmConfidence: number;
  energy: number;
  analyzed: boolean;
  peaks: number[]; // 240 normalized [0..1] amplitude bins
  outroPeaks: number[]; // 160 bins for last 24s
  introPeaks: number[]; // 160 bins for first 24s
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  coverUrl: string;
  mixMode: boolean;
  sourceType?: 'user' | 'spotify' | 'ytm' | 'tiktok' | 'local' | 'starter';
  sourceUrl?: string;
  lastSyncedAt?: string;
  tracks: Track[];
  transitions: Record<string, TransitionConfig>; // keyed by `${fromId}->${toId}`
  isOffline?: boolean;
}

export interface LyricWord {
  text: string;
  startTime: number; // seconds
  endTime: number; // seconds
}

export interface LyricLine {
  startTime: number;
  endTime: number;
  text: string;
  romanized?: string;
  translation?: string;
  words?: LyricWord[];
}

export interface LyricsPayload {
  trackId: string;
  customLrc?: string;
  syncType: 'syllable' | 'line' | 'plain' | 'instrumental';
  source: string;
  lines: LyricLine[];
}

export interface LyricSearchHit {
  track: Track;
  excerpt: { before: string; match: string; after: string };
  lyricSource: 'library' | 'youtube' | 'lrclib';
}

export type EqPresetName =
  | 'Flat'
  | 'Bass Boost'
  | 'Vocal'
  | 'Electronic'
  | 'Lo-Fi'
  | 'Harman Target'
  | 'Acoustic'
  | 'Treble Air'
  | 'Custom';

export type AutoEqHeadphoneId =
  | 'none'
  | 'airpods_pro_2'
  | 'sony_wh1000xm5'
  | 'sennheiser_hd650'
  | 'ath_m50x'
  | 'dt990_pro'
  | 'moondrop_aria'
  | 'apple_earpods'
  | 'bose_qc_ultra';

export type ReverbSpacePreset = 'room' | 'hall' | 'plate' | 'cathedral';
export type DelayCharacterPreset = 'slapback' | 'quarter' | 'dub';
export type Spatial8DDirection = 'ltr' | 'rtl';

export interface AmbientChannelLevels {
  rain: number;
  vinyl: number;
  cafe: number;
  whiteNoise: number;
}

export interface DspState {
  loudnessNormalization: boolean;
  directAudioFallback?: boolean;
  // 10-Band Parametric Equalizer + Preamp + Headphone AutoEq
  eqEnabled?: boolean;
  preampDb?: number; // -12 to +12 dB
  autoEqProfile?: AutoEqHeadphoneId;
  eqPreset: EqPresetName;
  eqBands: number[]; // 10 bands in dB (-12 to +12): 31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k
  // Master Studio Reverb (Room / Hall / Plate / Cathedral)
  reverbEnabled?: boolean;
  reverbPreset?: ReverbSpacePreset;
  reverbMix?: number; // 0 to 1 (UI 0% - 100%)
  // Master Studio Delay (Slapback / Quarter / Dub)
  delayEnabled?: boolean;
  delayPreset?: DelayCharacterPreset;
  delayTimeMs?: number; // 40 to 1200 ms
  delayFeedback?: number; // 0 to 0.85 (UI 0% - 85%)
  delayMix?: number; // 0 to 0.8 (UI 0% - 80%)
  // 8D Binaural Rotating Stereo Audio
  spatial8D: boolean;
  spatial8DDirection?: Spatial8DDirection; // 'ltr' (Left -> Right) | 'rtl' (Right -> Left)
  spatial8DPeriodSec?: number; // 3 to 30 seconds per revolution
  // Studio Modulation & Crossfeed FX (Chorus / Flanger / Crossfeed)
  chorusEnabled?: boolean;
  chorusMix?: number; // 0 to 1
  flangerEnabled?: boolean;
  flangerMix?: number; // 0 to 1
  crossfeedEnabled?: boolean;
  crossfeedMix?: number; // 0 to 1
  // Speed / Pitch & Vocal FX
  slowedReverb: boolean;
  nightcore: boolean;
  playbackRate?: number; // 0.75 to 1.50 custom playback speed (1.0 default)
  preservePitch?: boolean; // Pitch Lock when custom speed is active (true default)
  karaokeLevel: number; // 0 to 1 mid-side vocal cut
  ambient: AmbientChannelLevels;
}

export type TrendingCategory = 'vn' | 'global' | 'tiktok' | 'youtube' | 'remix' | 'chill';

export interface CommunityPlaylistSummary {
  id: string;
  playlistId: string;
  title: string;
  author: string;
  statsLabel: string; // e.g. "Huy Võ • 8.1M views" or "42 songs"
  coverUrls: string[]; // 1 to 4 cover URLs (supports 2x2 community collage!)
  sourceUrl: string;
}

export interface TrendingFeedResponse {
  category: TrendingCategory;
  updatedAt: number;
  source: { kind: 'chart'; url: string } | { kind: 'suggestions' };
  tracks: Array<Track & { chartRank?: number }>;
  communityPlaylists: CommunityPlaylistSummary[];
}

export interface DiscordPresencePayload {
  enabled: boolean;
  clientId?: string;
  title?: string;
  artist?: string;
  album?: string;
  coverUrl?: string;
  externalUrl?: string;
  bpm?: number;
  camelotKey?: CamelotKey;
  isPlaying?: boolean;
  currentTime?: number;
  duration?: number;
  isTransitioning?: boolean;
  incomingTitle?: string;
  recipeLabel?: string;
}

export interface DiscordPresenceStatus {
  enabled: boolean;
  connected: boolean;
  clientId: string;
  discordUser?: string | null;
  statusMessage: string;
  lastActivity?: {
    details: string;
    state: string;
    largeImage: string;
    startTimestamp?: number;
    endTimestamp?: number;
  } | null;
}

export interface JamPeer {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  latencyMs: number;
}

export interface JamRoomState {
  roomId: string;
  hostId: string;
  hostOnlyControl?: boolean;
  peers: JamPeer[];
  currentTrack: Track | null;
  queue: Track[];
  isPlaying: boolean;
  positionSec: number;
  updatedAtServerMs: number;
  activeTransition?: TransitionConfig | null;
}

export interface PlayHistoryEntry {
  id?: number;
  trackId: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  bpm: number;
  camelotKey: CamelotKey;
  secondsPlayed: number;
  playedAt: string;
}

export interface WrappedStats {
  totalMinutes: number;
  totalPlays: number;
  uniqueArtists: number;
  topTracks: Array<{
    trackId: string;
    title: string;
    artist: string;
    coverUrl: string;
    plays: number;
    minutes: number;
  }>;
  topArtists: Array<{
    artist: string;
    coverUrl: string;
    plays: number;
    minutes: number;
  }>;
  hourlyHeatmap: number[]; // 24 hours
  camelotDistribution: Record<string, number>;
  bpmBuckets: Array<{ label: string; count: number }>;
  averageBpm: number;
  signatureKey: CamelotKey;
}

export interface ReplayMixTrack extends PlayHistoryEntry {
  playCount: number;
  totalSeconds: number;
  lastPlayedAt: string;
}

export interface ReplayMixResponse {
  days: number;
  generatedAt: string;
  totalPlays: number;
  tracks: ReplayMixTrack[];
}

export interface ResolvedResource {
  kind: 'track' | 'album' | 'playlist';
  platform: 'youtube' | 'ytm' | 'spotify' | 'tiktok';
  title: string;
  subtitle: string;
  coverUrl: string;
  sourceUrl: string;
  tracks: Track[];
}

export interface SponsorSegment {
  start: number; // seconds
  end: number; // seconds
  category: string; // e.g. 'music_offtopic' | 'sponsor' | 'selfpromo' | 'interaction'
  uuid?: string;
}

export interface AbLoopRange {
  start: number;
  end: number | null;
}

export type LyricsTranslationLang = 'vi' | 'en' | 'ko' | 'ja' | 'zh';

export type AppUpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface AppUpdateAsset {
  name: string;
  url: string;
  size?: number;
}

export interface AppUpdateStatus {
  isDesktop: boolean;
  storeManaged?: boolean;
  appVersion: string;
  phase: AppUpdatePhase;
  availableVersion?: string | null;
  releaseNotes?: string | null;
  releaseDate?: string | null;
  releaseAssets?: AppUpdateAsset[] | null;
  downloadPercent?: number;
  bytesPerSecond?: number;
  transferredBytes?: number;
  totalBytes?: number;
  feedProvider: 'github' | 'generic' | 'pwa';
  feedTarget: string;
  autoDownload: boolean;
  autoInstallOnQuit: boolean;
  minimizeToTray: boolean;
  launchOnStartup: boolean;
  lastCheckedAt?: string | null;
  errorMessage?: string | null;
}

export interface MachineNetworkEndpoint {
  name: string;
  ip: string;
  url: string;
  kind: 'lan' | 'vpn' | 'tunnel' | 'custom';
  preferred: boolean;
}

export interface MachineEnvSummary {
  hostname: string;
  envFilePath: string;
  httpPort: number;
  httpsPort: number | null;
  publicOrigin: string | null;
  originSource: 'auto-lan-https' | 'auto-tunnel' | 'custom-env';
  primaryIp: string | null;
  spotifyConfigured: boolean;
  discordClientId: string;
  tlsCertReady: boolean;
  endpoints: MachineNetworkEndpoint[];
  syncedAt: string;
}

export interface SystemStorageStatus {
  appVersion: string;
  isDesktop: boolean;
  dataDir: string;
  audioCacheDir: string;
  audioCacheFiles: number;
  audioCacheBytes: number;
  ytDlpRunner: string | null;
  ytDlpVersion?: string | null;
  machineEnv?: MachineEnvSummary;
}

export interface LibraryBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  appVersion: string;
  playlists: Playlist[];
  favorites: Track[];
  customLyrics?: LyricsPayload[];
  streamMappings?: Array<{ trackKey: string; streamId: string; confidence: number }>;
  settings?: Record<string, unknown>;
}
