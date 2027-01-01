import {
  camelotWheelDistance,
  createPresetTransition,
  cueOutGuardFloor,
  getHarmonicCompatibility,
  parseCamelot,
  transitionGuardFloor,
  type AbLoopRange,
  type AlchemyRecipe,
  type AutoEqHeadphoneId,
  type CamelotKey,
  type ClickMixStyle,
  type DspState,
  type ReverbSpacePreset,
  type SponsorSegment,
  type Track,
  type TrackAnalysis,
  type TransitionConfig,
} from '@auramix/shared';
import { createReverbImpulse } from './reverb';
import { AmbientNoiseEngine } from './AmbientNoiseEngine';

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const AUTOEQ_HEADPHONE_CURVES: Record<
  AutoEqHeadphoneId,
  { name: string; gains: readonly [number, number, number, number, number, number, number, number, number, number] }
> = {
  none: { name: 'Choose headphone (Off)', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  airpods_pro_2: {
    name: 'Apple AirPods Pro 2',
    gains: [1.2, 0.6, -0.5, -0.8, 0.2, 0.8, -0.6, 1.4, 2.2, 1.5],
  },
  sony_wh1000xm5: {
    name: 'Sony WH-1000XM5',
    gains: [-3.2, -3.8, -2.5, -1.2, 0.5, 1.4, 2.1, 1.6, 2.4, 1.8],
  },
  sennheiser_hd650: {
    name: 'Sennheiser HD 650',
    gains: [4.8, 2.8, 0.4, -0.8, -0.4, 0.2, 0.6, 1.5, 2.1, 2.8],
  },
  ath_m50x: {
    name: 'Audio-Technica ATH-M50x',
    gains: [-1.5, -2.4, -1.6, 0.6, 1.4, 0.4, -1.2, -2.1, 0.8, 1.2],
  },
  dt990_pro: {
    name: 'Beyerdynamic DT 990 Pro',
    gains: [2.2, -1.4, -2.2, -0.8, 0.6, 0.8, -0.5, -3.8, -5.2, -2.5],
  },
  moondrop_aria: {
    name: 'Moondrop Aria / Chu II',
    gains: [0.8, 0.2, -0.6, -0.4, 0.3, 0.6, -0.8, 1.2, 1.8, 2.4],
  },
  apple_earpods: {
    name: 'Apple EarPods',
    gains: [6.0, 4.2, 1.2, -1.5, -1.7, -0.4, 1.2, 2.4, 3.0, 3.8],
  },
  bose_qc_ultra: {
    name: 'Bose QuietComfort Ultra',
    gains: [-2.4, -2.8, -1.5, -0.4, 0.6, 1.2, 1.8, 0.8, 1.6, 2.0],
  },
};

/** Clean -2.38 dBFS per-deck ceiling (<= 0.82) so dual-deck summing + FX never clip or slam limiters */
export const DECK_NOMINAL_GAIN = 0.76;
/** Strictly positive floor preventing Web Audio exponential/curve zero-crossing clicks */
const MIN_GAIN = 0.0001;
/** Hard maximum wet send gain for ConvolverNode sends (<= 0.22) */
export const MAX_REVERB_WET = 0.18;
/** High-resolution 256-sample automation curves for click-free setValueCurveAtTime windows */
const CURVE_POINTS = 256;
/** 60ms click-free micro-envelope for Play / Pause / Seek */
const MICRO_FADE_SEC = 0.06;

function isBenignPlayInterruption(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /AbortError|interrupted by a call to pause|interrupted by a new load request/i.test(msg);
}

export interface LiveTransitionSnapshot {
  active: boolean;
  cueing: boolean;
  held: boolean;
  progress: number;
  recipe: AlchemyRecipe | null;
  trackA: Track | null;
  trackB: Track | null;
}

interface DeckChain {
  id: 'A' | 'B';
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  eqLow: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  /** Dedicated high-pass filter (always 'highpass', parked at 20 Hz, Q=0.707 — never switches .type live) */
  hpFilter: BiquadFilterNode;
  /** Dedicated low-pass filter (always 'lowpass', parked at 20000 Hz, Q=0.707 — never switches .type live) */
  lpFilter: BiquadFilterNode;
  // Mono echo (classic echo_out)
  delaySend: GainNode;
  delayNode: DelayNode;
  delayFeedback: GainNode;
  // Stereo Ping-Pong Dub Delay (420Hz-2.6kHz band-passed, 3/8 dotted note, feedback 0.34)
  dubSend: GainNode;
  dubDelayL: DelayNode;
  dubDelayR: DelayNode;
  dubFeedbackL: GainNode;
  dubFeedbackR: GainNode;
  // Shared transition reverb send
  reverbSend: GainNode;
  shimmerSend: GainNode;
  /** Pre-fader RMS level sensor so early song fade-outs / YouTube silent tails trigger immediately */
  meter: AnalyserNode;
  peakRms: number;
  lowRmsTicks: number;
  loadedTrack: Track | null;
}

interface ActiveDreamPad {
  oscRoot: OscillatorNode;
  oscFifth: OscillatorNode;
  gain: GainNode;
  filter: BiquadFilterNode;
}

function makeCurve(length: number, fn: (t: number) => number): Float32Array {
  const arr = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    arr[i] = fn(i / (length - 1));
  }
  return arr;
}

function smoothStep(p: number): number {
  const c = Math.max(0, Math.min(1, p));
  return c * c * (3 - 2 * c);
}

/**
 * Click-free AudioParam hold: freezes current interpolated value at `now` and cancels future
 * scheduled events without a sample discontinuity jump.
 */
function holdParam(param: AudioParam, now: number): number {
  const anyParam = param as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
  if (typeof anyParam.cancelAndHoldAtTime === 'function') {
    anyParam.cancelAndHoldAtTime(now);
    return param.value;
  }
  const current = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
  return current;
}

function camelotRootHz(key?: CamelotKey): number {
  const { num, mode } = parseCamelot(key ?? '8A');
  const fifthSteps = num - 8;
  const semitonesFromAnchor = (((fifthSteps * 7) % 12) + 12) % 12;
  const anchorMidi = mode === 'A' ? 45 : 48;
  let midi = anchorMidi + semitonesFromAnchor;
  while (midi > 53) midi -= 12;
  while (midi < 40) midi += 12;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function inferRecipe(cfg: TransitionConfig): AlchemyRecipe {
  if (cfg.recipe) return cfg.recipe;
  if (cfg.fxMode === 'ping_pong_dub') return 'cosmic_dub_tail';
  if (cfg.fxMode === 'vinyl_brake') return 'vinyl_brake_drop';
  if (cfg.fxMode === 'dreamscape_pad') return 'dreamscape_ambient_bridge';
  if (cfg.fxMode === 'shimmer_wash') return 'velvet_ethereal_wash';
  if (cfg.filterMode === 'band_sweep') return 'air_bridge_lift';
  if (cfg.eqMode === 'center_bass_swap') return 'liquid_harmonic_morph';
  return 'velvet_ethereal_wash';
}

/**
 * Studio-Grade Zero-Crackle Dual-Deck Web Audio DSP Engine for AuraMix Ultimate.
 */
export class DualDeckAudioEngine {
  private ctx: AudioContext | null = null;
  private deckA: DeckChain | null = null;
  private deckB: DeckChain | null = null;
  private activeDeckId: 'A' | 'B' = 'A';

  private directAudio: HTMLAudioElement;

  // Master DSP Chain Nodes
  private decksMixBus: GainNode | null = null;
  private sharedDeckReverb: ConvolverNode | null = null;
  private dryGain: GainNode | null = null;
  private karaokeWetGain: GainNode | null = null;
  private preampGain: GainNode | null = null;
  private masterEqNodes: BiquadFilterNode[] = [];
  private lastMasterEqOut: AudioNode | null = null;
  private postReverbDryGain: GainNode | null = null;
  private masterReverbSend: GainNode | null = null;
  private masterReverbConvolver: ConvolverNode | null = null;
  private masterRevHp: BiquadFilterNode | null = null;
  private masterRevLp: BiquadFilterNode | null = null;
  private masterReverbConnected = false;
  private masterReverbWet: GainNode | null = null;
  private reverbImpulseCache: Partial<Record<ReverbSpacePreset, AudioBuffer>> = {};
  private activeReverbSpace: ReverbSpacePreset = 'hall';
  // Master Stereo Delay Nodes (Slapback / Quarter / Dub)
  private masterDelaySend: GainNode | null = null;
  private masterDelayConnected = false;
  private masterDelayL: DelayNode | null = null;
  private masterDelayR: DelayNode | null = null;
  private masterDelayFbL: GainNode | null = null;
  private masterDelayFbR: GainNode | null = null;
  private masterDelayWet: GainNode | null = null;
  // 8D Binaural Rotating Stereo Panner + Head-Shadow Presence Shelf (C++ Audio-Thread LFOs!)
  private spatialPanner: StereoPannerNode | null = null;
  private spatialPresenceShelf: BiquadFilterNode | null = null;
  private spatialPanLfo: OscillatorNode | null = null;
  private spatialPanDepthGain: GainNode | null = null;
  private spatialShadowLfo: OscillatorNode | null = null;
  private spatialShadowDepthGain: GainNode | null = null;
  // Studio Modulation & Crossfeed FX (Chorus / Flanger / Crossfeed)
  private fxInput: GainNode | null = null;
  private fxDryGain: GainNode | null = null;
  private fxOutput: GainNode | null = null;
  private chorusWetGain: GainNode | null = null;
  private chorusDelayL: DelayNode | null = null;
  private chorusDelayR: DelayNode | null = null;
  private chorusLfoL: OscillatorNode | null = null;
  private chorusLfoR: OscillatorNode | null = null;
  private chorusDepthL: GainNode | null = null;
  private chorusDepthR: GainNode | null = null;
  private flangerWetGain: GainNode | null = null;
  private flangerDelay: DelayNode | null = null;
  private flangerLfo: OscillatorNode | null = null;
  private flangerDepth: GainNode | null = null;
  private flangerFeedback: GainNode | null = null;
  private crossfeedOutGain: GainNode | null = null;
  private crossfeedCrossL: GainNode | null = null;
  private crossfeedCrossR: GainNode | null = null;
  private bgHeartbeatWorker: Worker | null = null;
  private bgHeartbeatUrl: string | null = null;
  private normalizerComp: DynamicsCompressorNode | null = null;
  private normalizerBypassGain: GainNode | null = null;
  private normalizerWetGain: GainNode | null = null;
  private safetyLimiter: DynamicsCompressorNode | null = null;
  private masterVolumeGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private spectrumAnalyser: AnalyserNode | null = null;
  private spectrumBins: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(1024));
  private tenBandLevels: Float32Array = new Float32Array(10);
  private ambientEngine: AmbientNoiseEngine | null = null;
  private fftData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(128));
  private meterTimeBuf: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(256 * 4));

  // Scheduling & Live Alchemy Telemetry
  private prebufferedNextTrackId: string | null = null;
  private prebufferPromise: Promise<void> | null = null;
  private transitionInProgress = false;
  private transitionLaunching = false;
  private transitionHeld = false;
  private manualMixProgress: number | null = null;
  private staticIncomingBeatmatchActive = false;
  private mixSeq = 0;
  private nearTransitionWindow = false;
  private transitionStartCtxTime = 0;
  private transitionDurationSec = 0;
  private activeRecipe: AlchemyRecipe | null = null;
  private outgoingTransitionTrack: Track | null = null;
  private incomingTransitionTrack: Track | null = null;
  private transitionEndTimer: ReturnType<typeof setTimeout> | null = null;
  private pauseMicroTimer: ReturnType<typeof setTimeout> | null = null;
  private seekMicroTimer: ReturnType<typeof setTimeout> | null = null;
  private sleepFadeTimer: ReturnType<typeof setTimeout> | null = null;
  private activeDreamPad: ActiveDreamPad | null = null;
  private auditionMode = false;
  private isBuffering = false;
  private loadSeq = 0;
  private unsupportedRetryState: { key: string; at: number } | null = null;
  private rafId: number | null = null;
  private currentVolume = 0.85;
  private currentDsp: DspState | null = null;
  private directFallbackTrack: Track | null = null;
  private playStartWallMs: number | null = null;
  private skippedSponsorKeys = new Set<string>();
  private lastTrackedTrackKey: string | null = null;
  private lastLoopSeekWallMs = 0;
  private resolveStreamUrlFn: (track: Track) => Promise<string>;

  // Reusable zero-GC snapshot read by DualCoverFusionStage at 60/120fps
  private liveSnapshot: LiveTransitionSnapshot = {
    active: false,
    cueing: false,
    held: false,
    progress: 0,
    recipe: null,
    trackA: null,
    trackB: null,
  };

  private callbacks: {
    onTelemetry: (data: {
      currentTime: number;
      duration: number;
      isPlaying: boolean;
      isBuffering: boolean;
      activeDeck: 'A' | 'B';
      isTransitioning: boolean;
      transitionHeld: boolean;
      transitionProgress: number;
      activeRecipe: AlchemyRecipe | null;
      outgoingTrack: Track | null;
      incomingTrack: Track | null;
      upcomingTransition: TransitionConfig | null;
    }) => void;
    getNextContext: () => {
      nextTrack: Track | null;
      transition: TransitionConfig | null;
      mixMode: boolean;
      sleepEndOfTrack: boolean;
      abLoop?: AbLoopRange | null;
      sponsorBlockEnabled?: boolean;
      sponsorSegments?: SponsorSegment[];
    };
    onAdvanceQueue: (nextTrack: Track, liveCurrentTime?: number) => void;
    onPromoteMidMix?: (promotedTrack: Track) => void;
    onTrackEndedNoTransition: () => void;
    onRecordHistory: (track: Track, secondsPlayed: number) => void;
    onSleepTriggered: () => void;
    onSponsorSkipped?: (seg: SponsorSegment) => void;
    onPlaybackStarted?: (track: Track) => void;
    onPlaybackError: (track: Track, message: string) => void;
  };

  constructor(
    resolveStreamUrlFn: (track: Track) => Promise<string>,
    callbacks: DualDeckAudioEngine['callbacks']
  ) {
    this.resolveStreamUrlFn = resolveStreamUrlFn;
    this.callbacks = callbacks;

    this.directAudio = new Audio();
    this.directAudio.preload = 'auto';
    this.bindDirectAudioEvents();

    this.startTelemetryLoop();
  }

  /**
   * Zero-allocation O(1) live snapshot for 60fps/120fps requestAnimationFrame animations
   * so DualCoverFusionStage never waits on React state updates.
   */
  public getLiveTransitionSnapshot(): LiveTransitionSnapshot {
    if (this.transitionLaunching && !this.transitionInProgress) {
      this.liveSnapshot.active = true;
      this.liveSnapshot.cueing = true;
      this.liveSnapshot.held = false;
      this.liveSnapshot.progress = 0.02;
      this.liveSnapshot.recipe = this.activeRecipe;
      this.liveSnapshot.trackA =
        this.outgoingTransitionTrack ?? this.getActiveDeck()?.loadedTrack ?? null;
      this.liveSnapshot.trackB = this.incomingTransitionTrack;
      return this.liveSnapshot;
    }

    if (!this.transitionInProgress || !this.ctx) {
      this.liveSnapshot.active = false;
      this.liveSnapshot.cueing = false;
      this.liveSnapshot.held = false;
      this.liveSnapshot.progress = 0;
      return this.liveSnapshot;
    }

    const p =
      this.manualMixProgress !== null
        ? Math.max(0, Math.min(1, this.manualMixProgress))
        : this.transitionDurationSec > 0
          ? Math.max(
              0,
              Math.min(
                1,
                (this.ctx.currentTime - this.transitionStartCtxTime) / this.transitionDurationSec
              )
            )
          : 0;

    this.liveSnapshot.active = true;
    this.liveSnapshot.cueing = false;
    this.liveSnapshot.held = this.transitionHeld;
    this.liveSnapshot.progress = p;
    this.liveSnapshot.recipe = this.activeRecipe;
    this.liveSnapshot.trackA =
      this.outgoingTransitionTrack ?? this.getActiveDeck()?.loadedTrack ?? null;
    this.liveSnapshot.trackB = this.incomingTransitionTrack;
    return this.liveSnapshot;
  }

  /** Returns true when a song is actively playing so clicking a new track can DJ-mix live! */
  public canLiveMixNow(): boolean {
    if (this.isDirectMode()) return false;
    if (this.transitionInProgress) return true;
    const active = this.getActiveDeck();
    return Boolean(
      active &&
        active.loadedTrack &&
        !active.audio.paused &&
        !active.audio.ended &&
        active.audio.currentTime > 0.35
    );
  }

  /** Used by background audio analyzer to stay completely idle when a transition is near or active. */
  public isBusyOrNearTransition(): boolean {
    return this.transitionInProgress || this.transitionLaunching || this.nearTransitionWindow;
  }

  private bindDirectAudioEvents(): void {
    this.directAudio.setAttribute('playsinline', 'true');
    this.directAudio.setAttribute('webkit-playsinline', 'true');
    this.directAudio.addEventListener('playing', () => {
      if (!this.isDirectMode()) return;
      this.isBuffering = false;
      if (this.directFallbackTrack) {
        this.callbacks.onPlaybackStarted?.(this.directFallbackTrack);
      }
    });
    this.directAudio.addEventListener('waiting', () => {
      if (!this.isDirectMode()) return;
      this.isBuffering = true;
    });
    this.directAudio.addEventListener('ended', () => {
      if (!this.isDirectMode()) return;
      this.flushTrackHistory(this.directFallbackTrack);
      this.callbacks.onTrackEndedNoTransition();
    });
  }

  private isDirectMode(): boolean {
    return Boolean(this.currentDsp?.directAudioFallback);
  }

  private ensureGraphAndUnlockGesture(): Promise<void> {
    // Enable iOS Safari background & silent-switch playback via Web AudioSession API
    const navWithSession = navigator as Navigator & { audioSession?: { type: string } };
    if (navWithSession.audioSession) {
      try {
        navWithSession.audioSession.type = 'playback';
      } catch {
        // ignore unsupported browsers
      }
    }

    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ latencyHint: 'playback' });
      this.ctx = ctx;

      ctx.addEventListener('statechange', () => {
        const st = ctx.state as string;
        if (st === 'interrupted' || st === 'suspended') {
          const active = this.getActiveDeck();
          if (active && !active.audio.paused) {
            void ctx.resume().catch(() => {});
          }
        }
      });

      // Mobile iOS/Android first-touch WebAudio unlocker (plays 1-sample silent buffer inside gesture)
      const unlockOnTouch = () => {
        if (ctx.state !== 'running') {
          void ctx.resume().catch(() => {});
        }
        try {
          const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
          const src = ctx.createBufferSource();
          src.buffer = silent;
          src.connect(ctx.destination);
          src.start(0);
        } catch {
          // ignore
        }
        window.removeEventListener('touchstart', unlockOnTouch);
        window.removeEventListener('touchend', unlockOnTouch);
        window.removeEventListener('click', unlockOnTouch);
      };
      window.addEventListener('touchstart', unlockOnTouch, { passive: true });
      window.addEventListener('touchend', unlockOnTouch, { passive: true });
      window.addEventListener('click', unlockOnTouch, { passive: true });

      this.decksMixBus = ctx.createGain();
      this.decksMixBus.gain.value = 1.0;

      // Keep transition ambience behind the incoming deck.
      const reverbReturnHp = ctx.createBiquadFilter();
      reverbReturnHp.type = 'highpass';
      reverbReturnHp.frequency.value = 245;
      reverbReturnHp.Q.value = 0.707;

      const reverbReturnLp = ctx.createBiquadFilter();
      reverbReturnLp.type = 'lowpass';
      reverbReturnLp.frequency.value = 7200;
      reverbReturnLp.Q.value = 0.707;

      const reverbReturnPad = ctx.createGain();
      reverbReturnPad.gain.value = 0.85;

      this.sharedDeckReverb = ctx.createConvolver();
      this.sharedDeckReverb.normalize = false;
      this.sharedDeckReverb.buffer = this.getOrCreateReverbSpaceBuffer(ctx, 'plate');
      this.sharedDeckReverb.connect(reverbReturnHp);
      reverbReturnHp.connect(reverbReturnLp);
      reverbReturnLp.connect(reverbReturnPad);
      reverbReturnPad.connect(this.decksMixBus);

      this.deckA = this.createDeckChain(ctx, 'A', this.decksMixBus, this.sharedDeckReverb);
      this.deckB = this.createDeckChain(ctx, 'B', this.decksMixBus, this.sharedDeckReverb);

      // Mid-Side Vocal Reduction Network
      const afterKaraokeBus = ctx.createGain();
      this.dryGain = ctx.createGain();
      this.dryGain.gain.value = 1.0;
      this.karaokeWetGain = ctx.createGain();
      this.karaokeWetGain.gain.value = 0.0;

      this.decksMixBus.connect(this.dryGain);
      this.dryGain.connect(afterKaraokeBus);

      const splitter = ctx.createChannelSplitter(2);
      const invR = ctx.createGain();
      invR.gain.value = -1.0;
      const sideDiff = ctx.createGain();
      sideDiff.gain.value = 0.8;
      const invSideForR = ctx.createGain();
      invSideForR.gain.value = -1.0;

      const lowKeepFilter = ctx.createBiquadFilter();
      lowKeepFilter.type = 'lowpass';
      lowKeepFilter.frequency.value = 145;
      lowKeepFilter.Q.value = 0.707;

      const merger = ctx.createChannelMerger(2);

      this.decksMixBus.connect(splitter);
      splitter.connect(sideDiff, 0);
      splitter.connect(invR, 1);
      invR.connect(sideDiff);

      this.decksMixBus.connect(lowKeepFilter);

      sideDiff.connect(merger, 0, 0);
      sideDiff.connect(invSideForR);
      invSideForR.connect(merger, 0, 1);
      lowKeepFilter.connect(merger, 0, 0);
      lowKeepFilter.connect(merger, 0, 1);

      merger.connect(this.karaokeWetGain);
      this.karaokeWetGain.connect(afterKaraokeBus);

      // Preamp (-12 dB .. +12 dB) + 10-Band Parametric Master EQ
      this.preampGain = ctx.createGain();
      this.preampGain.gain.value = 1.0;
      afterKaraokeBus.connect(this.preampGain);

      let prevEqNode: AudioNode = this.preampGain;
      this.masterEqNodes = EQ_FREQUENCIES.map((freq, idx) => {
        const f = ctx.createBiquadFilter();
        if (idx === 0) {
          // Sub-bass lowshelf centered at 48 Hz so the 31 Hz slider lifts 28-60 Hz sub & kick weight audibly
          f.type = 'lowshelf';
          f.frequency.value = 48;
          f.Q.value = 0.707;
        } else if (idx === EQ_FREQUENCIES.length - 1) {
          // Air highshelf centered at 13.2 kHz so the 16 kHz slider adds unmistakable silky brilliance
          f.type = 'highshelf';
          f.frequency.value = 13200;
          f.Q.value = 0.707;
        } else {
          f.type = 'peaking';
          f.frequency.value = freq;
          f.Q.value = 1.05;
        }
        f.gain.value = 0;
        prevEqNode.connect(f);
        prevEqNode = f;
        return f;
      });
      this.lastMasterEqOut = prevEqNode;

      const postReverbBus = ctx.createGain();
      this.postReverbDryGain = ctx.createGain();
      this.postReverbDryGain.gain.value = 1.0;
      prevEqNode.connect(this.postReverbDryGain);
      this.postReverbDryGain.connect(postReverbBus);

      // Master 4-Space Studio Reverb Convolver (Room / Hall / Plate / Cathedral) — LAZILY connected!
      // NOTE: Per W3C Web Audio spec, ConvolverNode.buffer can only be assigned ONCE per ConvolverNode
      // instance, so switching spaces instantiates a fresh ConvolverNode via swapMasterReverbConvolver().
      this.masterReverbSend = ctx.createGain();
      this.masterReverbSend.gain.value = 1.0;
      this.masterRevHp = ctx.createBiquadFilter();
      this.masterRevHp.type = 'highpass';
      this.masterRevHp.frequency.value = 245;
      this.masterRevHp.Q.value = 0.707;
      this.masterRevLp = ctx.createBiquadFilter();
      this.masterRevLp.type = 'lowpass';
      this.masterRevLp.frequency.value = 7800;
      this.masterRevLp.Q.value = 0.707;
      this.masterReverbWet = ctx.createGain();
      this.masterReverbWet.gain.value = 0;

      const initialSpace: ReverbSpacePreset = this.currentDsp?.reverbPreset ?? 'hall';
      this.masterReverbConvolver = ctx.createConvolver();
      this.masterReverbConvolver.normalize = false;
      this.masterReverbConvolver.buffer = this.getOrCreateReverbSpaceBuffer(ctx, initialSpace);
      this.activeReverbSpace = initialSpace;

      this.masterReverbSend.connect(this.masterReverbConvolver);
      this.masterReverbConvolver.connect(this.masterRevHp);
      this.masterRevHp.connect(this.masterRevLp);
      this.masterRevLp.connect(this.masterReverbWet);
      this.masterReverbWet.connect(postReverbBus);
      this.masterReverbConnected = false;

      // Master Studio Stereo Delay (Slapback / Quarter / Dub) — LAZILY connected!
      this.masterDelaySend = ctx.createGain();
      this.masterDelaySend.gain.value = 0;
      const delayHp = ctx.createBiquadFilter();
      delayHp.type = 'highpass';
      delayHp.frequency.value = 240;
      delayHp.Q.value = 0.707;
      const delayLp = ctx.createBiquadFilter();
      delayLp.type = 'lowpass';
      delayLp.frequency.value = 3000;
      delayLp.Q.value = 0.707;
      this.masterDelayL = ctx.createDelay(2.5);
      this.masterDelayR = ctx.createDelay(2.5);
      this.masterDelayL.delayTime.value = 0.4;
      this.masterDelayR.delayTime.value = 0.4;
      this.masterDelayFbL = ctx.createGain();
      this.masterDelayFbR = ctx.createGain();
      this.masterDelayFbL.gain.value = 0.45;
      this.masterDelayFbR.gain.value = 0.45;
      const delayMerger = ctx.createChannelMerger(2);
      this.masterDelayWet = ctx.createGain();
      this.masterDelayWet.gain.value = 0;

      this.masterDelaySend.connect(delayHp);
      delayHp.connect(delayLp);
      delayLp.connect(this.masterDelayL);
      this.masterDelayL.connect(this.masterDelayFbL);
      this.masterDelayFbL.connect(this.masterDelayR);
      this.masterDelayR.connect(this.masterDelayFbR);
      this.masterDelayFbR.connect(this.masterDelayL);
      this.masterDelayL.connect(delayMerger, 0, 0);
      this.masterDelayR.connect(delayMerger, 0, 1);
      delayMerger.connect(this.masterDelayWet);
      this.masterDelayWet.connect(postReverbBus);
      this.masterDelayConnected = false;

      // 8D Binaural Rotating Stereo Panner + Psychoacoustic Front/Back Head-Shadow Shelf
      // Driven 100% natively on the C++ Web Audio Render Thread (48,000 Hz) via phase-locked
      // Sine/Cosine PeriodicWave OscillatorNodes so 8D Audio NEVER stops or stutters when
      // switching to another browser tab, minimizing the window, or running in the background!
      this.spatialPresenceShelf = ctx.createBiquadFilter();
      this.spatialPresenceShelf.type = 'highshelf';
      this.spatialPresenceShelf.frequency.value = 3600;
      this.spatialPresenceShelf.gain.value = 0;

      this.spatialPanner = ctx.createStereoPanner();
      this.spatialPanner.pan.value = 0;

      const initPeriod = Math.max(3, Math.min(30, this.currentDsp?.spatial8DPeriodSec ?? 10));
      const initFreq = 1 / initPeriod;
      const initDirSign = this.currentDsp?.spatial8DDirection === 'rtl' ? -1 : 1;
      const init8DOn = Boolean(this.currentDsp?.spatial8D);

      const sinWave = ctx.createPeriodicWave(new Float32Array([0, 0]), new Float32Array([0, 1]), {
        disableNormalization: true,
      });
      const cosWave = ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0]), {
        disableNormalization: true,
      });

      this.spatialPanLfo = ctx.createOscillator();
      this.spatialPanLfo.setPeriodicWave(sinWave);
      this.spatialPanLfo.frequency.value = initFreq;

      this.spatialPanDepthGain = ctx.createGain();
      this.spatialPanDepthGain.gain.value = init8DOn ? 0.92 * initDirSign : 0;

      this.spatialShadowLfo = ctx.createOscillator();
      this.spatialShadowLfo.setPeriodicWave(cosWave);
      this.spatialShadowLfo.frequency.value = initFreq;

      this.spatialShadowDepthGain = ctx.createGain();
      this.spatialShadowDepthGain.gain.value = init8DOn ? 1.9 : 0;

      this.spatialPanLfo.connect(this.spatialPanDepthGain);
      this.spatialPanDepthGain.connect(this.spatialPanner.pan);

      this.spatialShadowLfo.connect(this.spatialShadowDepthGain);
      this.spatialShadowDepthGain.connect(this.spatialPresenceShelf.gain);

      const lfoStartAt = ctx.currentTime + 0.01;
      this.spatialPanLfo.start(lfoStartAt);
      this.spatialShadowLfo.start(lfoStartAt);

      postReverbBus.connect(this.spatialPresenceShelf);
      this.spatialPresenceShelf.connect(this.spatialPanner);

      // Studio FX block: Chorus (stereo modulated delays) + Flanger (feedback comb) + Crossfeed
      // Inserted between the spatial stage and the loudness glue so the limiter still protects the sum.
      const fxInput = ctx.createGain();
      const fxDryGain = ctx.createGain();
      const fxOutput = ctx.createGain();
      fxDryGain.gain.value = 1;
      this.fxInput = fxInput;
      this.fxDryGain = fxDryGain;
      this.fxOutput = fxOutput;
      this.spatialPanner.connect(fxInput);
      fxInput.connect(fxDryGain);
      fxDryGain.connect(fxOutput);

      // Chorus: two detuned, LFO-modulated delay lines panned left/right
      this.chorusWetGain = ctx.createGain();
      this.chorusWetGain.gain.value = 0;
      this.chorusWetGain.connect(fxOutput);
      this.chorusDelayL = ctx.createDelay(0.08);
      this.chorusDelayL.delayTime.value = 0.019;
      this.chorusDelayR = ctx.createDelay(0.08);
      this.chorusDelayR.delayTime.value = 0.025;
      this.chorusLfoL = ctx.createOscillator();
      this.chorusLfoL.frequency.value = 0.55;
      this.chorusDepthL = ctx.createGain();
      this.chorusDepthL.gain.value = 0.0035;
      this.chorusLfoL.connect(this.chorusDepthL);
      this.chorusDepthL.connect(this.chorusDelayL.delayTime);
      this.chorusLfoR = ctx.createOscillator();
      this.chorusLfoR.frequency.value = 0.71;
      this.chorusDepthR = ctx.createGain();
      this.chorusDepthR.gain.value = 0.0038;
      this.chorusLfoR.connect(this.chorusDepthR);
      this.chorusDepthR.connect(this.chorusDelayR.delayTime);
      const chorusPanL = ctx.createStereoPanner();
      chorusPanL.pan.value = -0.65;
      const chorusPanR = ctx.createStereoPanner();
      chorusPanR.pan.value = 0.65;
      fxInput.connect(this.chorusDelayL);
      this.chorusDelayL.connect(chorusPanL);
      chorusPanL.connect(this.chorusWetGain);
      fxInput.connect(this.chorusDelayR);
      this.chorusDelayR.connect(chorusPanR);
      chorusPanR.connect(this.chorusWetGain);

      // Flanger: short modulated delay with feedback comb
      this.flangerWetGain = ctx.createGain();
      this.flangerWetGain.gain.value = 0;
      this.flangerWetGain.connect(fxOutput);
      this.flangerDelay = ctx.createDelay(0.02);
      this.flangerDelay.delayTime.value = 0.0028;
      this.flangerLfo = ctx.createOscillator();
      this.flangerLfo.frequency.value = 0.22;
      this.flangerDepth = ctx.createGain();
      this.flangerDepth.gain.value = 0.0024;
      this.flangerLfo.connect(this.flangerDepth);
      this.flangerDepth.connect(this.flangerDelay.delayTime);
      this.flangerFeedback = ctx.createGain();
      this.flangerFeedback.gain.value = 0.5;
      fxInput.connect(this.flangerDelay);
      this.flangerDelay.connect(this.flangerFeedback);
      this.flangerFeedback.connect(this.flangerDelay);
      this.flangerDelay.connect(this.flangerWetGain);

      const fxLfoStart = ctx.currentTime + 0.01;
      this.chorusLfoL.start(fxLfoStart);
      this.chorusLfoR.start(fxLfoStart);
      this.flangerLfo.start(fxLfoStart);

      // Crossfeed (headphone-friendly speaker-style blend with low-passed inter-aural delay)
      const crossSplitter = ctx.createChannelSplitter(2);
      const crossMerger = ctx.createChannelMerger(2);
      this.crossfeedOutGain = ctx.createGain();
      this.crossfeedOutGain.gain.value = 0;
      this.crossfeedOutGain.connect(fxOutput);
      fxInput.connect(crossSplitter);
      const cfDirectL = ctx.createGain();
      cfDirectL.gain.value = 1;
      const cfDirectR = ctx.createGain();
      cfDirectR.gain.value = 1;
      crossSplitter.connect(cfDirectL, 0);
      cfDirectL.connect(crossMerger, 0, 0);
      crossSplitter.connect(cfDirectR, 1);
      cfDirectR.connect(crossMerger, 0, 1);
      this.crossfeedCrossL = ctx.createGain();
      this.crossfeedCrossL.gain.value = 0;
      this.crossfeedCrossR = ctx.createGain();
      this.crossfeedCrossR.gain.value = 0;
      const cfLpL = ctx.createBiquadFilter();
      cfLpL.type = 'lowpass';
      cfLpL.frequency.value = 700;
      cfLpL.Q.value = 0.5;
      const cfLpR = ctx.createBiquadFilter();
      cfLpR.type = 'lowpass';
      cfLpR.frequency.value = 700;
      cfLpR.Q.value = 0.5;
      const cfDelayL = ctx.createDelay(0.005);
      cfDelayL.delayTime.value = 0.00033;
      const cfDelayR = ctx.createDelay(0.005);
      cfDelayR.delayTime.value = 0.00033;
      crossSplitter.connect(cfLpL, 0);
      cfLpL.connect(cfDelayL);
      cfDelayL.connect(this.crossfeedCrossL);
      this.crossfeedCrossL.connect(crossMerger, 0, 1);
      crossSplitter.connect(cfLpR, 1);
      cfLpR.connect(cfDelayR);
      cfDelayR.connect(this.crossfeedCrossR);
      this.crossfeedCrossR.connect(crossMerger, 0, 0);
      crossMerger.connect(this.crossfeedOutGain);

      // Slow, Ultra-Transparent Loudness Glue Compressor (45ms attack so bass NEVER intermodulates vocals!)
      const preLimiterBus = ctx.createGain();
      this.normalizerComp = ctx.createDynamicsCompressor();
      this.normalizerComp.threshold.value = -13;
      this.normalizerComp.knee.value = 24;
      this.normalizerComp.ratio.value = 1.65;
      this.normalizerComp.attack.value = 0.045;
      this.normalizerComp.release.value = 0.42;

      this.normalizerWetGain = ctx.createGain();
      this.normalizerWetGain.gain.value = 1;
      this.normalizerBypassGain = ctx.createGain();
      this.normalizerBypassGain.gain.value = 0;

      fxOutput.connect(this.normalizerComp);
      this.normalizerComp.connect(this.normalizerWetGain);
      this.normalizerWetGain.connect(preLimiterBus);

      fxOutput.connect(this.normalizerBypassGain);
      this.normalizerBypassGain.connect(preLimiterBus);

      // Transparent Master Mastering Limiter (threshold -2.5 dB, knee 6, ratio 12, attack 0.002, release 0.12)
      this.safetyLimiter = ctx.createDynamicsCompressor();
      this.safetyLimiter.threshold.value = -2.5;
      this.safetyLimiter.knee.value = 6.0;
      this.safetyLimiter.ratio.value = 12.0;
      this.safetyLimiter.attack.value = 0.002;
      this.safetyLimiter.release.value = 0.12;

      this.masterVolumeGain = ctx.createGain();
      this.masterVolumeGain.gain.value = this.currentVolume;

      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;
      this.fftData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      this.spectrumAnalyser = ctx.createAnalyser();
      this.spectrumAnalyser.fftSize = 2048;
      this.spectrumAnalyser.smoothingTimeConstant = 0.76;
      this.spectrumBins = new Uint8Array(new ArrayBuffer(this.spectrumAnalyser.frequencyBinCount));

      preLimiterBus.connect(this.safetyLimiter);
      this.safetyLimiter.connect(this.analyser);
      this.safetyLimiter.connect(this.spectrumAnalyser);
      this.analyser.connect(this.masterVolumeGain);

      this.ambientEngine = new AmbientNoiseEngine(ctx, preLimiterBus);
      this.masterVolumeGain.connect(ctx.destination);

      if (this.currentDsp) {
        this.syncDsp(this.currentDsp);
      }
    }

    if (this.ctx.state !== 'running') {
      return this.ctx.resume().catch(() => {});
    }
    return Promise.resolve();
  }

  private swapMasterReverbConvolver(ctx: AudioContext, targetSpace: ReverbSpacePreset): void {
    if (!this.masterRevHp || !this.masterReverbSend) return;
    if (this.masterReverbConvolver && this.activeReverbSpace === targetSpace) return;

    const prevConvolver = this.masterReverbConvolver;
    if (prevConvolver) {
      try {
        this.masterReverbSend.disconnect(prevConvolver);
      } catch {
        try {
          this.masterReverbSend.disconnect();
        } catch {
          // ignore
        }
      }
    }

    const nextConvolver = ctx.createConvolver();
    nextConvolver.normalize = false;
    nextConvolver.buffer = this.getOrCreateReverbSpaceBuffer(ctx, targetSpace);
    nextConvolver.connect(this.masterRevHp);
    this.masterReverbSend.connect(nextConvolver);

    this.masterReverbConvolver = nextConvolver;
    this.activeReverbSpace = targetSpace;

    // Allow old convolver's remaining reflection energy to decay smoothly before GC disconnect
    if (prevConvolver) {
      setTimeout(() => {
        try {
          prevConvolver.disconnect();
        } catch {
          // ignore
        }
      }, Math.ceil((prevConvolver.buffer?.duration ?? 0.45) * 1000));
    }
  }

  private getOrCreateReverbSpaceBuffer(
    ctx: AudioContext,
    space: ReverbSpacePreset
  ): AudioBuffer {
    const cached = this.reverbImpulseCache[space];
    if (cached) return cached;
    const buf = createReverbImpulse(ctx, space);
    this.reverbImpulseCache[space] = buf;
    return buf;
  }

  private createDeckChain(
    ctx: AudioContext,
    id: 'A' | 'B',
    mixBus: GainNode,
    sharedReverb: ConvolverNode
  ): DeckChain {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');

    const source = ctx.createMediaElementSource(audio);

    const eqLow = ctx.createBiquadFilter();
    eqLow.type = 'lowshelf';
    eqLow.frequency.value = 110;
    eqLow.gain.value = 0;

    const eqMid = ctx.createBiquadFilter();
    eqMid.type = 'peaking';
    eqMid.frequency.value = 1100;
    eqMid.Q.value = 0.707;
    eqMid.gain.value = 0;

    const eqHigh = ctx.createBiquadFilter();
    eqHigh.type = 'highshelf';
    eqHigh.frequency.value = 4800;
    eqHigh.gain.value = 0;

    const hpFilter = ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.value = 20;
    hpFilter.Q.value = 0.707;

    const lpFilter = ctx.createBiquadFilter();
    lpFilter.type = 'lowpass';
    lpFilter.frequency.value = 20000;
    lpFilter.Q.value = 0.707;

    const gain = ctx.createGain();
    gain.gain.value = id === 'A' ? DECK_NOMINAL_GAIN : 0;

    const delaySend = ctx.createGain();
    delaySend.gain.value = 0;
    const delayNode = ctx.createDelay(2.0);
    delayNode.delayTime.value = 0.375;
    const delayFeedback = ctx.createGain();
    delayFeedback.gain.value = 0.32;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 2200;
    delayFilter.Q.value = 0.707;

    const dubSend = ctx.createGain();
    dubSend.gain.value = 0;
    const dubHp = ctx.createBiquadFilter();
    dubHp.type = 'highpass';
    dubHp.frequency.value = 420;
    dubHp.Q.value = 0.707;
    const dubLp = ctx.createBiquadFilter();
    dubLp.type = 'lowpass';
    dubLp.frequency.value = 2600;
    dubLp.Q.value = 0.707;
    const dubDelayL = ctx.createDelay(2.5);
    const dubDelayR = ctx.createDelay(2.5);
    dubDelayL.delayTime.value = 0.375;
    dubDelayR.delayTime.value = 0.375;
    const dubFeedbackL = ctx.createGain();
    const dubFeedbackR = ctx.createGain();
    dubFeedbackL.gain.value = 0.34;
    dubFeedbackR.gain.value = 0.34;
    const dubMerger = ctx.createChannelMerger(2);
    const dubOutGain = ctx.createGain();
    dubOutGain.gain.value = 0.65;

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0;
    const shimmerSend = ctx.createGain();
    shimmerSend.gain.value = 0;

    const meter = ctx.createAnalyser();
    meter.fftSize = 256;
    meter.smoothingTimeConstant = 0.25;

    source.connect(eqLow);
    eqLow.connect(eqMid);
    eqMid.connect(eqHigh);
    eqHigh.connect(hpFilter);
    hpFilter.connect(lpFilter);
    lpFilter.connect(meter);
    lpFilter.connect(gain);
    gain.connect(mixBus);

    lpFilter.connect(delaySend);
    delaySend.connect(delayNode);
    delayNode.connect(delayFilter);
    delayFilter.connect(delayFeedback);
    delayFeedback.connect(delayNode);
    delayFilter.connect(mixBus);

    lpFilter.connect(dubSend);
    dubSend.connect(dubHp);
    dubHp.connect(dubLp);
    dubLp.connect(dubDelayL);
    dubDelayL.connect(dubFeedbackL);
    dubFeedbackL.connect(dubDelayR);
    dubDelayR.connect(dubFeedbackR);
    dubFeedbackR.connect(dubDelayL);
    dubDelayL.connect(dubMerger, 0, 0);
    dubDelayR.connect(dubMerger, 0, 1);
    dubMerger.connect(dubOutGain);
    dubOutGain.connect(mixBus);

    lpFilter.connect(reverbSend);
    reverbSend.connect(sharedReverb);
    lpFilter.connect(shimmerSend);
    shimmerSend.connect(sharedReverb);

    audio.addEventListener('playing', () => {
      if (this.getActiveDeck()?.id === id) {
        this.isBuffering = false;
        if (this.ctx && this.ctx.state === 'suspended') {
          void this.ctx.resume();
        }
        if (this.getActiveDeck()?.loadedTrack) {
          this.callbacks.onPlaybackStarted?.(this.getActiveDeck()!.loadedTrack!);
        }
      }
    });

    audio.addEventListener('waiting', () => {
      if (this.getActiveDeck()?.id === id && !audio.paused) {
        this.isBuffering = true;
      }
    });

    audio.addEventListener('canplay', () => {
      if (this.getActiveDeck()?.id === id) {
        this.isBuffering = false;
      }
    });

    audio.addEventListener('ended', () => {
      const activeDeck = this.getActiveDeck();
      if (
        activeDeck?.id === id &&
        !this.transitionInProgress &&
        !this.transitionLaunching &&
        !this.auditionMode &&
        !audio.error &&
        audio.currentTime > 0.5
      ) {
        this.flushTrackHistory(activeDeck.loadedTrack);
        const nextCtx = this.callbacks.getNextContext();
        if (nextCtx.sleepEndOfTrack) {
          this.callbacks.onSleepTriggered();
          return;
        }
        this.callbacks.onTrackEndedNoTransition();
      }
    });

    return {
      id,
      audio,
      source,
      gain,
      eqLow,
      eqMid,
      eqHigh,
      hpFilter,
      lpFilter,
      delaySend,
      delayNode,
      delayFeedback,
      dubSend,
      dubDelayL,
      dubDelayR,
      dubFeedbackL,
      dubFeedbackR,
      reverbSend,
      shimmerSend,
      meter,
      peakRms: 0.14,
      lowRmsTicks: 0,
      loadedTrack: null,
    };
  }

  private getActiveDeck(): DeckChain | null {
    return this.activeDeckId === 'A' ? this.deckA : this.deckB;
  }

  private getInactiveDeck(): DeckChain | null {
    return this.activeDeckId === 'A' ? this.deckB : this.deckA;
  }

  /**
   * Temporarily bypasses the normalizer compressor during dual-deck transitions so Deck B's bass
   * NEVER amplitude-modulates Deck A's vocal (0% intermodulation distortion).
   */
  private setTransitionCompressorBypass(bypass: boolean): void {
    if (!this.ctx || !this.normalizerWetGain || !this.normalizerBypassGain) return;
    const now = this.ctx.currentTime;
    const userWantsNorm = this.currentDsp?.loudnessNormalization ?? true;
    const wet = bypass ? 0 : userWantsNorm ? 1 : 0;
    const dry = 1 - wet;
    holdParam(this.normalizerWetGain.gain, now);
    holdParam(this.normalizerBypassGain.gain, now);
    this.normalizerWetGain.gain.setTargetAtTime(wet, now, 0.06);
    this.normalizerBypassGain.gain.setTargetAtTime(dry, now, 0.06);
  }

  private stopDreamscapePad(): void {
    const pad = this.activeDreamPad;
    this.activeDreamPad = null;
    if (!pad) return;
    try {
      pad.oscRoot.stop();
    } catch {
      // ignore
    }
    try {
      pad.oscFifth.stop();
    } catch {
      // ignore
    }
    try {
      pad.oscRoot.disconnect();
      pad.oscFifth.disconnect();
      pad.filter.disconnect();
      pad.gain.disconnect();
    } catch {
      // ignore
    }
  }

  private triggerDreamscapePad(key: CamelotKey | undefined, t0: number, durationSec: number): void {
    if (!this.ctx || !this.decksMixBus) return;
    this.stopDreamscapePad();

    const ctx = this.ctx;
    const rootHz = camelotRootHz(key);

    const oscRoot = ctx.createOscillator();
    oscRoot.type = 'sine';
    oscRoot.frequency.setValueAtTime(rootHz, t0);
    oscRoot.detune.setValueAtTime(-3, t0);

    const oscFifth = ctx.createOscillator();
    oscFifth.type = 'sine';
    oscFifth.frequency.setValueAtTime(rootHz * 1.4983, t0);
    oscFifth.detune.setValueAtTime(3, t0);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(460, t0);
    filter.frequency.linearRampToValueAtTime(720, t0 + durationSec * 0.5);
    filter.frequency.linearRampToValueAtTime(420, t0 + durationSec);
    filter.Q.setValueAtTime(0.707, t0);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(MIN_GAIN, t0);
    gain.gain.setValueCurveAtTime(
      makeCurve(CURVE_POINTS, (p) => Math.max(MIN_GAIN, Math.sin(p * Math.PI) * 0.026)),
      t0,
      durationSec
    );

    oscRoot.connect(filter);
    oscFifth.connect(filter);
    filter.connect(gain);
    gain.connect(this.decksMixBus);

    oscRoot.start(t0);
    oscFifth.start(t0);
    const stopAt = t0 + durationSec + 0.15;
    oscRoot.stop(stopAt);
    oscFifth.stop(stopAt);

    const handle: ActiveDreamPad = { oscRoot, oscFifth, gain, filter };
    this.activeDreamPad = handle;
    oscRoot.onended = () => {
      if (this.activeDreamPad === handle) {
        this.stopDreamscapePad();
      }
    };
  }

  /**
   * Click-free parameter park/reset.
   * When `glideSec === 0` (silent deck preparation before `setValueCurveAtTime`), uses pure
   * `cancelScheduledValues` + `setValueAtTime` so NO unfinished ramp ever collides with a curve!
   */
  private resetDeckAutomation(
    deck: DeckChain,
    targetGain: number,
    preserveRate = false,
    glideSec = 0.035
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const safeTarget = Math.max(0, Math.min(DECK_NOMINAL_GAIN, targetGain));

    if (glideSec <= 0.002) {
      deck.gain.gain.cancelScheduledValues(0);
      deck.gain.gain.setValueAtTime(safeTarget, now);

      deck.eqLow.gain.cancelScheduledValues(0);
      deck.eqLow.frequency.setValueAtTime(110, now);
      deck.eqLow.gain.setValueAtTime(0, now);

      deck.eqMid.gain.cancelScheduledValues(0);
      deck.eqMid.gain.setValueAtTime(0, now);

      deck.eqHigh.gain.cancelScheduledValues(0);
      deck.eqHigh.gain.setValueAtTime(0, now);

      deck.hpFilter.frequency.cancelScheduledValues(0);
      deck.hpFilter.Q.cancelScheduledValues(0);
      deck.hpFilter.Q.setValueAtTime(0.707, now);
      deck.hpFilter.frequency.setValueAtTime(20, now);

      deck.lpFilter.frequency.cancelScheduledValues(0);
      deck.lpFilter.Q.cancelScheduledValues(0);
      deck.lpFilter.Q.setValueAtTime(0.707, now);
      deck.lpFilter.frequency.setValueAtTime(20000, now);

      for (const send of [deck.delaySend, deck.dubSend, deck.reverbSend, deck.shimmerSend]) {
        send.gain.cancelScheduledValues(0);
        send.gain.setValueAtTime(0, now);
      }
    } else {
      holdParam(deck.gain.gain, now);
      deck.gain.gain.linearRampToValueAtTime(safeTarget, now + glideSec);

      holdParam(deck.eqLow.gain, now);
      deck.eqLow.frequency.setValueAtTime(110, now);
      deck.eqLow.gain.linearRampToValueAtTime(0, now + glideSec);

      holdParam(deck.eqMid.gain, now);
      deck.eqMid.gain.linearRampToValueAtTime(0, now + glideSec);

      holdParam(deck.eqHigh.gain, now);
      deck.eqHigh.gain.linearRampToValueAtTime(0, now + glideSec);

      holdParam(deck.hpFilter.frequency, now);
      deck.hpFilter.Q.setValueAtTime(0.707, now);
      deck.hpFilter.frequency.exponentialRampToValueAtTime(20, now + glideSec);

      holdParam(deck.lpFilter.frequency, now);
      deck.lpFilter.Q.setValueAtTime(0.707, now);
      deck.lpFilter.frequency.exponentialRampToValueAtTime(20000, now + glideSec);

      for (const send of [deck.delaySend, deck.dubSend, deck.reverbSend, deck.shimmerSend]) {
        holdParam(send.gain, now);
        send.gain.linearRampToValueAtTime(0, now + glideSec);
      }
    }

    if (!preserveRate) {
      this.applyBaseSpeedToElement(deck.audio);
    }
  }

  private applyBaseSpeedToElement(audio: HTMLAudioElement): void {
    const dsp = this.currentDsp;
    const customRate = Math.max(0.75, Math.min(1.5, Number(dsp?.playbackRate) || 1.0));
    const desiredRate = dsp?.slowedReverb ? 0.85 : dsp?.nightcore ? 1.2 : customRate;
    const desiredPreserve =
      dsp?.slowedReverb || dsp?.nightcore ? false : dsp?.preservePitch !== false;
    if (audio.preservesPitch !== desiredPreserve) {
      audio.preservesPitch = desiredPreserve;
    }
    if (Math.abs(audio.playbackRate - desiredRate) > 0.001) {
      audio.playbackRate = desiredRate;
    }
  }

  private clearMicroTimers(): void {
    if (this.pauseMicroTimer) {
      clearTimeout(this.pauseMicroTimer);
      this.pauseMicroTimer = null;
    }
    if (this.seekMicroTimer) {
      clearTimeout(this.seekMicroTimer);
      this.seekMicroTimer = null;
    }
    if (this.sleepFadeTimer) {
      clearTimeout(this.sleepFadeTimer);
      this.sleepFadeTimer = null;
      if (this.ctx && this.masterVolumeGain) {
        const now = this.ctx.currentTime;
        holdParam(this.masterVolumeGain.gain, now);
        this.masterVolumeGain.gain.setTargetAtTime(this.currentVolume, now, 0.03);
      }
    }
  }

  private flushTrackHistory(track: Track | null): void {
    if (!track || !this.playStartWallMs) return;
    const elapsedSec = (Date.now() - this.playStartWallMs) / 1000;
    this.playStartWallMs = Date.now();
    if (elapsedSec >= 6) {
      this.callbacks.onRecordHistory(track, Math.round(elapsedSec));
    }
  }

  private async diagnoseStreamFailure(streamUrl: string, fallbackErr: unknown): Promise<string> {
    try {
      const resp = await fetch(streamUrl, { headers: { Range: 'bytes=0-1023' } });
      if (!resp.ok && resp.status !== 206) {
        const ct = resp.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const json = (await resp.json()) as { error?: string };
          if (json.error) return `Stream failed (${resp.status}): ${json.error}`;
        }
        return `Stream failed (${resp.status})`;
      }
    } catch {
      return 'Backend stream server unreachable (:3001)';
    }
    return fallbackErr instanceof Error ? fallbackErr.message : 'Unable to decode audio stream';
  }

  /**
   * Pre-buffer readiness gate: waits until `audio.readyState >= 3` (`HAVE_FUTURE_DATA`)
   * so Deck B has buffered future audio frames and NEVER stutters during the first 2s of a transition.
   */
  private waitForFutureDataReady(audio: HTMLAudioElement, maxWaitMs = 3200): Promise<boolean> {
    if (audio.readyState >= 3) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        audio.removeEventListener('canplay', onReadyCheck);
        audio.removeEventListener('canplaythrough', onReadyCheck);
        audio.removeEventListener('loadeddata', onReadyCheck);
        audio.removeEventListener('error', onError);
        resolve(audio.readyState >= 3 || audio.readyState >= 2);
      };
      const onReadyCheck = () => {
        if (audio.readyState >= 3) {
          done();
        }
      };
      const onError = () => done();
      audio.addEventListener('canplay', onReadyCheck);
      audio.addEventListener('canplaythrough', onReadyCheck);
      audio.addEventListener('loadeddata', onReadyCheck);
      audio.addEventListener('error', onError, { once: true });
      setTimeout(done, maxWaitMs);
    });
  }

  private isUnsupportedMediaError(err: unknown): boolean {
    const name = (err as { name?: string } | null)?.name ?? '';
    const message = err instanceof Error ? err.message : String(err ?? '');
    return (
      name === 'NotSupportedError' ||
      /not supported|no supported source|unsupported source|failed to load/i.test(message)
    );
  }

  private withRetryBust(url: string): string {
    if (!/\/(api\/(stream|download|tiktok)\/)/i.test(url)) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}_r=${Date.now().toString(36)}`;
  }

  /** Reloads once with a cache-busted stream URL so WebKit drops a failed media resource. */
  private scheduleUnsupportedRetry(track: Track): boolean {
    const now = Date.now();
    if (this.unsupportedRetryState?.key === track.id && now - this.unsupportedRetryState.at < 15000) {
      return false;
    }
    this.unsupportedRetryState = { key: track.id, at: now };
    this.isBuffering = false;
    void this.loadAndPlay(track, true);
    return true;
  }

  public async loadAndPlay(track: Track, freshStream = false): Promise<void> {
    const seq = ++this.loadSeq;
    this.isBuffering = true;
    this.clearMicroTimers();

    const resumePromise = this.isDirectMode()
      ? Promise.resolve()
      : this.ensureGraphAndUnlockGesture();

    this.stopAudition();
    this.stopDreamscapePad();

    const prevActive = this.getActiveDeck();
    const canMicroCrossfade =
      !this.isDirectMode() &&
      !this.transitionInProgress &&
      !this.transitionLaunching &&
      Boolean(prevActive && !prevActive.audio.paused && prevActive.audio.currentTime > 0.35);

    if (!canMicroCrossfade) {
      this.cancelInFlightTransition();
    }

    const resolvedStreamUrl = await this.resolveStreamUrlFn(track);
    const streamUrl = freshStream ? this.withRetryBust(resolvedStreamUrl) : resolvedStreamUrl;
    if (seq !== this.loadSeq) return;

    if (this.isDirectMode()) {
      this.deckA?.audio.pause();
      this.deckB?.audio.pause();
      this.flushTrackHistory(this.directFallbackTrack);
      this.directFallbackTrack = track;
      this.directAudio.volume = this.currentVolume;
      this.directAudio.src = streamUrl;
      this.directAudio.load();
      this.playStartWallMs = Date.now();
      try {
        await this.directAudio.play();
        if (seq !== this.loadSeq) return;
        this.isBuffering = false;
        this.updateMediaSession(track);
      } catch (err) {
        if (seq !== this.loadSeq || isBenignPlayInterruption(err)) return;
        this.isBuffering = false;
        if (this.isUnsupportedMediaError(err) && this.scheduleUnsupportedRetry(track)) return;
        const reason = await this.diagnoseStreamFailure(streamUrl, err);
        this.callbacks.onPlaybackError(track, reason);
      }
      return;
    }

    this.directAudio.pause();
    await resumePromise;
    if (seq !== this.loadSeq) return;

    if (canMicroCrossfade && prevActive && this.ctx) {
      const nextDeck = this.getInactiveDeck();
      if (nextDeck) {
        this.flushTrackHistory(prevActive.loadedTrack);
        nextDeck.loadedTrack = track;
        nextDeck.audio.muted = false;
        nextDeck.audio.volume = 1.0;
        const absUrl = new URL(streamUrl, window.location.origin).href;
        if (nextDeck.audio.src !== absUrl) {
          nextDeck.audio.src = streamUrl;
          nextDeck.audio.load();
        }
        this.applyBaseSpeedToElement(nextDeck.audio);
        await this.waitForFutureDataReady(nextDeck.audio, 1400);
        if (seq !== this.loadSeq) return;

        if (track.cueIn && track.cueIn > 0.1 && nextDeck.audio.readyState >= 1) {
          nextDeck.audio.currentTime = track.cueIn;
        }

        this.resetDeckAutomation(nextDeck, MIN_GAIN, false, 0);
        try {
          if (this.ctx.state !== 'running') await this.ctx.resume();
          await nextDeck.audio.play();
          if (seq !== this.loadSeq) {
            nextDeck.audio.pause();
            return;
          }

          const now = this.ctx.currentTime;
          const prevStart = Math.max(MIN_GAIN, holdParam(prevActive.gain.gain, now));
          holdParam(nextDeck.gain.gain, now);
          const t0 = now + 0.015;
          const fadeSec = 0.28;

          prevActive.gain.gain.setValueCurveAtTime(
            makeCurve(CURVE_POINTS, (p) =>
              Math.max(MIN_GAIN, prevStart * Math.pow(Math.cos(smoothStep(p) * (Math.PI / 2)), 1.25))
            ),
            t0,
            fadeSec
          );
          nextDeck.gain.gain.setValueCurveAtTime(
            makeCurve(CURVE_POINTS, (p) =>
              Math.max(MIN_GAIN, DECK_NOMINAL_GAIN * Math.pow(Math.sin(smoothStep(p) * (Math.PI / 2)), 1.25))
            ),
            t0,
            fadeSec
          );

          this.activeDeckId = nextDeck.id;
          this.isBuffering = false;
          this.prebufferedNextTrackId = null;
          this.prebufferPromise = null;
          this.playStartWallMs = Date.now();
          this.updateMediaSession(track);

          setTimeout(() => {
            if (this.activeDeckId === nextDeck.id && !this.transitionInProgress) {
              prevActive.audio.pause();
              this.resetDeckAutomation(prevActive, 0, false, 0);
              this.resetDeckAutomation(nextDeck, DECK_NOMINAL_GAIN, false, 0);
            }
          }, 320);
          return;
        } catch (err) {
          if (seq !== this.loadSeq || isBenignPlayInterruption(err)) return;
          nextDeck.audio.pause();
          nextDeck.loadedTrack = null;
          this.resetDeckAutomation(nextDeck, 0, false, 0);
          prevActive.audio.pause();
          this.resetDeckAutomation(prevActive, 0, false, 0);
          this.isBuffering = false;
          if (this.isUnsupportedMediaError(err) && this.scheduleUnsupportedRetry(track)) return;
          const reason = await this.diagnoseStreamFailure(streamUrl, err);
          if (seq !== this.loadSeq) return;
          this.callbacks.onPlaybackError(track, reason);
          this.emitTelemetryNow();
          return;
        }
      }
    }

    const active = this.getActiveDeck();
    const inactive = this.getInactiveDeck();
    if (!active || !inactive || !this.ctx) return;

    this.flushTrackHistory(active.loadedTrack);

    inactive.audio.pause();
    this.resetDeckAutomation(inactive, 0, false, 0);
    this.resetDeckAutomation(active, MIN_GAIN, false, 0);

    active.loadedTrack = track;
    active.peakRms = 0.14;
    active.lowRmsTicks = 0;
    active.audio.muted = false;
    active.audio.volume = 1.0;
    active.audio.src = streamUrl;
    active.audio.load();
    this.applyBaseSpeedToElement(active.audio);
    this.prebufferedNextTrackId = null;
    this.prebufferPromise = null;
    this.playStartWallMs = Date.now();

    try {
      if (this.ctx.state !== 'running') {
        await this.ctx.resume();
      }
      if (track.cueIn && track.cueIn > 0.1) {
        active.audio.addEventListener(
          'loadedmetadata',
          () => {
            if (active.loadedTrack?.id === track.id && active.audio.currentTime < 0.2) {
              active.audio.currentTime = track.cueIn!;
            }
          },
          { once: true }
        );
      }
      await active.audio.play();
      if (seq !== this.loadSeq) return;
      const now = this.ctx.currentTime;
      holdParam(active.gain.gain, now);
      active.gain.gain.linearRampToValueAtTime(DECK_NOMINAL_GAIN, now + MICRO_FADE_SEC);
      this.isBuffering = false;
      this.updateMediaSession(track);
    } catch (err) {
      if (seq !== this.loadSeq || isBenignPlayInterruption(err)) {
        return;
      }
      this.isBuffering = false;
      if (this.isUnsupportedMediaError(err) && this.scheduleUnsupportedRetry(track)) return;
      const reason = await this.diagnoseStreamFailure(streamUrl, err);
      this.callbacks.onPlaybackError(track, reason);
    }
  }

  public togglePlay(fallbackTrack?: Track | null): void {
    if (this.isDirectMode()) {
      if (!this.directFallbackTrack || !this.directAudio.src) {
        if (fallbackTrack) void this.loadAndPlay(fallbackTrack);
        return;
      }
      if (this.directAudio.paused) {
        this.playStartWallMs = Date.now();
        void this.directAudio.play().catch((err) => {
          if (isBenignPlayInterruption(err)) return;
          if (this.directFallbackTrack) {
            if (this.isUnsupportedMediaError(err) && this.scheduleUnsupportedRetry(this.directFallbackTrack)) {
              return;
            }
            this.callbacks.onPlaybackError(this.directFallbackTrack, String(err));
          }
        });
      } else {
        this.directAudio.pause();
      }
      return;
    }

    void this.ensureGraphAndUnlockGesture();
    const active = this.getActiveDeck();
    if (!active) return;

    if (!active.loadedTrack || !active.audio.src) {
      if (fallbackTrack) {
        void this.loadAndPlay(fallbackTrack);
      }
      return;
    }

    this.clearMicroTimers();

    if (active.audio.paused) {
      this.playStartWallMs = Date.now();
      this.isBuffering = true;
      if (this.ctx && !this.transitionInProgress) {
        const now = this.ctx.currentTime;
        holdParam(active.gain.gain, now);
        active.gain.gain.setValueAtTime(MIN_GAIN, now);
      }
      void active.audio.play().then(
        () => {
          this.isBuffering = false;
          if (this.ctx && !this.transitionInProgress) {
            const now = this.ctx.currentTime;
            holdParam(active.gain.gain, now);
            active.gain.gain.linearRampToValueAtTime(DECK_NOMINAL_GAIN, now + MICRO_FADE_SEC);
          }
        },
        async (err) => {
          if (isBenignPlayInterruption(err)) return;
          this.isBuffering = false;
          if (active.loadedTrack && this.isUnsupportedMediaError(err) && this.scheduleUnsupportedRetry(active.loadedTrack)) {
            return;
          }
          const reason = await this.diagnoseStreamFailure(active.audio.src, err);
          if (active.loadedTrack) {
            this.callbacks.onPlaybackError(active.loadedTrack, reason);
          }
        }
      );
    } else {
      this.isBuffering = false;
      if (this.ctx && !this.transitionInProgress) {
        const now = this.ctx.currentTime;
        holdParam(active.gain.gain, now);
        active.gain.gain.linearRampToValueAtTime(MIN_GAIN, now + MICRO_FADE_SEC);
        this.pauseMicroTimer = setTimeout(() => {
          this.pauseMicroTimer = null;
          active.audio.pause();
        }, Math.round(MICRO_FADE_SEC * 1000) + 6);
      } else {
        active.audio.pause();
        if (this.transitionInProgress) {
          this.getInactiveDeck()?.audio.pause();
        }
      }
    }
  }

  public seek(sec: number): void {
    if (this.isDirectMode()) {
      const maxDur = Number.isFinite(this.directAudio.duration) ? this.directAudio.duration : sec + 1;
      this.directAudio.currentTime = Math.max(0, Math.min(maxDur - 0.1, sec));
      return;
    }

    const active = this.getActiveDeck();
    if (!active || !active.audio.src) return;
    if (this.transitionInProgress || this.transitionLaunching) {
      this.cancelInFlightTransition();
    }
    this.clearMicroTimers();

    const maxDur = Number.isFinite(active.audio.duration) ? active.audio.duration : sec + 1;
    const targetSec = Math.max(0, Math.min(maxDur - 0.1, sec));
    active.lowRmsTicks = 0;

    if (this.ctx && !active.audio.paused) {
      const now = this.ctx.currentTime;
      holdParam(active.gain.gain, now);
      active.gain.gain.linearRampToValueAtTime(MIN_GAIN, now + 0.025);
      this.seekMicroTimer = setTimeout(() => {
        this.seekMicroTimer = null;
        active.audio.currentTime = targetSec;
        if (this.ctx) {
          const t1 = this.ctx.currentTime;
          holdParam(active.gain.gain, t1);
          active.gain.gain.linearRampToValueAtTime(DECK_NOMINAL_GAIN, t1 + MICRO_FADE_SEC);
        }
      }, 28);
    } else {
      active.audio.currentTime = targetSec;
    }
  }

  private resolveSafeTransition(
    fromTrack: Track,
    toTrack: Track,
    raw: TransitionConfig | null
  ): TransitionConfig {
    const harm = getHarmonicCompatibility(fromTrack.camelotKey, toTrack.camelotKey);
    if (!raw || (raw.preset === 'Auto' && !raw.recipe)) {
      return createPresetTransition('live', fromTrack, toTrack, 'Auto');
    }
    if (harm.label === 'Clash Risk' && raw.eqMode === 'center_bass_swap') {
      return createPresetTransition('live', fromTrack, toTrack, 'Velvet Wash');
    }
    return raw;
  }

  /**
   * Immediately updates in-engine loadedTrack pointers when background Web Worker PCM analysis
   * finishes (~3-5s into playback), so the currently playing song uses its exact smartCueOut!
   */
  public syncTrackAnalysis(streamId: string, analysis: TrackAnalysis): void {
    const patch = (deck: DeckChain | null) => {
      if (!deck?.loadedTrack) return;
      if (deck.loadedTrack.streamId === streamId || deck.loadedTrack.id === streamId) {
        deck.loadedTrack = {
          ...deck.loadedTrack,
          bpm: analysis.bpm,
          camelotKey: analysis.camelotKey,
          cueIn: analysis.cueIn,
          cueOut: analysis.cueOut,
          realEnd: analysis.realEnd,
          bpmConfidence: analysis.bpmConfidence,
          energy: analysis.energy,
          analyzed: true,
        };
      }
    };
    patch(this.deckA);
    patch(this.deckB);
  }

  private sampleDeckPreFaderRms(deck: DeckChain): number {
    deck.meter.getFloatTimeDomainData(this.meterTimeBuf);
    let sum = 0;
    for (let i = 0; i < this.meterTimeBuf.length; i += 2) {
      const s = this.meterTimeBuf[i] ?? 0;
      sum += s * s;
    }
    return Math.sqrt(sum / (this.meterTimeBuf.length / 2));
  }

  private getEffectiveCueOut(track: Track | null, decodedDur: number): number {
    if (track?.analyzed && track.cueOut && track.cueOut <= decodedDur) {
      const analyzedFloor = track.realEnd
        ? cueOutGuardFloor(decodedDur, track.realEnd)
        : decodedDur > 90
          ? Math.max(decodedDur * 0.80, decodedDur - 34)
          : decodedDur * 0.74;
      if (track.cueOut >= analyzedFloor) {
        return Math.min(decodedDur - 0.25, track.cueOut);
      }
    }
    // Unanalyzed fallback tailored to song length & softness (never waits until dead -2.0s end!)
    const floor = cueOutGuardFloor(decodedDur);
    const combined = `${track?.title ?? ''} ${track?.artist ?? ''}`.toLowerCase();
    const isSoft =
      /lofi|lo-fi|ballad|acoustic|chill|ost|piano|slow|buồn|mưa/.test(combined) ||
      (track?.bpm !== undefined && track.bpm < 96);
    const pad = decodedDur > 150 ? (isSoft ? 7.6 : 6.6) : decodedDur > 90 ? 5.2 : 1.8;
    return Math.max(floor, decodedDur - pad);
  }

  private computeTriggerPoint(
    fromTrack: Track | null,
    toTrack: Track | null,
    decodedDur: number,
    cfg: TransitionConfig
  ): number {
    const cueOut = this.getEffectiveCueOut(fromTrack, decodedDur);
    const guard = transitionGuardFloor(decodedDur, fromTrack?.realEnd);
    const latestSafe = Math.max(3, decodedDur - Math.min(cfg.overlapSeconds, 6) - 0.5);
    let trigger = Math.max(3, guard, cueOut - cfg.overlapSeconds);
    trigger = Math.min(trigger, Math.max(guard, latestSafe));

    if (
      cfg.snapToBeat &&
      fromTrack &&
      toTrack &&
      fromTrack.analyzed &&
      (fromTrack.bpmConfidence ?? 0) >= 0.52 &&
      camelotWheelDistance(fromTrack.camelotKey, toTrack.camelotKey) <= 2.0
    ) {
      const beatSec = 60 / Math.max(65, Math.min(180, fromTrack.bpm || 120));
      const barSec = beatSec * 4;
      const anchor = fromTrack.beatOffset ?? fromTrack.cueIn ?? 0;
      const nearestBar = anchor + Math.round((trigger - anchor) / barSec) * barSec;
      const nudge = nearestBar - trigger;
      if (Math.abs(nudge) <= 1.5 && nearestBar >= guard && nearestBar < decodedDur - 1.5) {
        trigger = nearestBar;
      }
    }

    return trigger;
  }

  public jumpToTransitionPreview(): boolean {
    const active = this.getActiveDeck();
    if (!active || !active.loadedTrack || !active.audio.src) return false;

    const nextCtx = this.callbacks.getNextContext();
    if (!nextCtx.nextTrack) return false;

    const cfg = this.resolveSafeTransition(active.loadedTrack, nextCtx.nextTrack, nextCtx.transition);

    const decodedDur =
      Number.isFinite(active.audio.duration) && active.audio.duration > 0
        ? active.audio.duration
        : active.loadedTrack.duration || 0;
    if (decodedDur < 12) return false;

    const triggerPoint = this.computeTriggerPoint(active.loadedTrack, nextCtx.nextTrack, decodedDur, cfg);
    const previewSeek = Math.max(0, triggerPoint - 4.5);

    void this.prebufferIncomingTrack(nextCtx.nextTrack);
    this.seek(previewSeek);
    if (active.audio.paused) {
      this.togglePlay();
    }
    return true;
  }

  public setVolume(vol: number): void {
    this.currentVolume = Math.max(0, Math.min(1, vol));
    this.directAudio.volume = this.currentVolume;
    if (this.ctx && this.masterVolumeGain) {
      const now = this.ctx.currentTime;
      holdParam(this.masterVolumeGain.gain, now);
      this.masterVolumeGain.gain.setTargetAtTime(this.currentVolume, now, 0.025);
    }
  }

  public fadeOutAndPause(durationSec = 3.5): void {
    if (this.sleepFadeTimer) {
      clearTimeout(this.sleepFadeTimer);
      this.sleepFadeTimer = null;
    }
    if (this.isDirectMode() || !this.ctx || !this.masterVolumeGain) {
      this.directAudio.pause();
      this.getActiveDeck()?.audio.pause();
      return;
    }
    const now = this.ctx.currentTime;
    holdParam(this.masterVolumeGain.gain, now);
    this.masterVolumeGain.gain.linearRampToValueAtTime(MIN_GAIN, now + durationSec);
    this.sleepFadeTimer = setTimeout(() => {
      this.sleepFadeTimer = null;
      this.getActiveDeck()?.audio.pause();
      this.getInactiveDeck()?.audio.pause();
      if (this.ctx && this.masterVolumeGain) {
        const t1 = this.ctx.currentTime;
        holdParam(this.masterVolumeGain.gain, t1);
        this.masterVolumeGain.gain.setValueAtTime(this.currentVolume, t1);
      }
    }, durationSec * 1000 + 80);
  }

  public syncDsp(dsp: DspState): void {
    const prevDirect = Boolean(this.currentDsp?.directAudioFallback);
    const nextDirect = Boolean(dsp.directAudioFallback);
    this.currentDsp = dsp;

    if (prevDirect !== nextDirect) {
      const currentPos = prevDirect
        ? this.directAudio.currentTime
        : (this.getActiveDeck()?.audio.currentTime ?? 0);
      const track = prevDirect ? this.directFallbackTrack : (this.getActiveDeck()?.loadedTrack ?? null);
      const wasPlaying = prevDirect
        ? !this.directAudio.paused
        : Boolean(this.getActiveDeck() && !this.getActiveDeck()!.audio.paused);

      if (track && wasPlaying) {
        void this.loadAndPlay(track).then(() => {
          if (currentPos > 0.5) this.seek(currentPos);
        });
      }
    }

    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    const k = Math.max(0, Math.min(1, dsp.karaokeLevel));
    if (this.dryGain) {
      holdParam(this.dryGain.gain, now);
      this.dryGain.gain.setTargetAtTime(1 - k, now, 0.035);
    }
    if (this.karaokeWetGain) {
      holdParam(this.karaokeWetGain.gain, now);
      this.karaokeWetGain.gain.setTargetAtTime(k, now, 0.035);
    }

    // 1. Preamp + 10-Band EQ + Headphone AutoEq Compensation (with anti-ducking headroom guard)
    const eqActive = dsp.eqEnabled !== false;
    const rawPreampDb = eqActive ? Math.max(-12, Math.min(12, dsp.preampDb ?? 0)) : 0;

    const autoEqKey: AutoEqHeadphoneId = dsp.autoEqProfile ?? 'none';
    const autoEqOffsets = AUTOEQ_HEADPHONE_CURVES[autoEqKey]?.gains ?? AUTOEQ_HEADPHONE_CURVES.none.gains;

    let maxPositiveBandBoostDb = 0;
    const targetBandGainsDb: number[] = [];

    this.masterEqNodes.forEach((node, i) => {
      const userDb = eqActive ? (dsp.eqBands[i] ?? 0) : 0;
      const autoDb = eqActive ? (autoEqOffsets[i] ?? 0) : 0;
      const totalDb = Math.max(-15, Math.min(15, userDb + autoDb));
      if (totalDb > maxPositiveBandBoostDb) maxPositiveBandBoostDb = totalDb;
      targetBandGainsDb.push(totalDb);
      holdParam(node.gain, now);
      node.gain.setTargetAtTime(totalDb, now, 0.024);
    });

    // Gentle headroom trim only when extreme positive EQ + preamp would slam the limiter (> +6 dB)
    const combinedPeakDb = rawPreampDb + maxPositiveBandBoostDb * 0.65;
    const headroomTrimDb = combinedPeakDb > 6.0 ? (combinedPeakDb - 6.0) * 0.48 : 0;
    const effectivePreampDb = rawPreampDb - headroomTrimDb;
    const preampLinear = Math.pow(10, effectivePreampDb / 20);
    if (this.preampGain) {
      holdParam(this.preampGain.gain, now);
      this.preampGain.gain.setTargetAtTime(preampLinear, now, 0.024);
    }

    // 2. Master 4-Space Studio Reverb (Room / Hall / Plate / Cathedral + Slowed+Reverb)
    const reverbOn = Boolean(dsp.reverbEnabled || dsp.slowedReverb);
    const targetSpace: ReverbSpacePreset = dsp.reverbPreset ?? 'hall';
    if (reverbOn && targetSpace !== this.activeReverbSpace) {
      try {
        this.swapMasterReverbConvolver(this.ctx, targetSpace);
      } catch {
        // Fallback smoothly if audio graph busy
      }
    }
    if (this.masterRevLp) {
      const lpHz = { room: 7400, hall: 7800, plate: 9000, cathedral: 7000 }[targetSpace];
      holdParam(this.masterRevLp.frequency, now);
      this.masterRevLp.frequency.setTargetAtTime(lpHz, now, 0.04);
    }

    if (this.lastMasterEqOut && this.masterReverbSend) {
      if (reverbOn && !this.masterReverbConnected) {
        this.lastMasterEqOut.connect(this.masterReverbSend);
        this.masterReverbConnected = true;
      } else if (!reverbOn && this.masterReverbConnected) {
        try {
          this.lastMasterEqOut.disconnect(this.masterReverbSend);
        } catch {
          // ignore
        }
        this.masterReverbConnected = false;
      }
    }

    const userRevMix = Math.max(0, Math.min(1, dsp.reverbMix ?? 0.35));
    const rawRevMix = dsp.reverbEnabled
      ? dsp.slowedReverb
        ? Math.max(userRevMix, 0.42)
        : userRevMix
      : dsp.slowedReverb
        ? 0.45
        : 0;
    const safeRevWet = 0.68 * Math.sin(rawRevMix * Math.PI / 2);
    const revDryTrim = 1 - 0.15 * rawRevMix;

    if (this.masterReverbWet) {
      holdParam(this.masterReverbWet.gain, now);
      this.masterReverbWet.gain.setTargetAtTime(safeRevWet, now, 0.045);
    }
    if (this.postReverbDryGain) {
      holdParam(this.postReverbDryGain.gain, now);
      this.postReverbDryGain.gain.setTargetAtTime(revDryTrim, now, 0.045);
    }

    // 3. Master Studio Delay (Slapback / Quarter / Dub — lazily connected!)
    const delayOn = Boolean(dsp.delayEnabled);
    if (this.lastMasterEqOut && this.masterDelaySend) {
      if (delayOn && !this.masterDelayConnected) {
        this.lastMasterEqOut.connect(this.masterDelaySend);
        this.masterDelayConnected = true;
      } else if (!delayOn && this.masterDelayConnected) {
        try {
          this.lastMasterEqOut.disconnect(this.masterDelaySend);
        } catch {
          // ignore
        }
        this.masterDelayConnected = false;
      }
    }
    const delaySec = Math.max(0.04, Math.min(1.2, (dsp.delayTimeMs ?? 400) / 1000));
    const isDubDelay = (dsp.delayPreset ?? 'quarter') === 'dub';
    if (this.masterDelayL) {
      holdParam(this.masterDelayL.delayTime, now);
      this.masterDelayL.delayTime.setTargetAtTime(delaySec, now, 0.035);
    }
    if (this.masterDelayR) {
      holdParam(this.masterDelayR.delayTime, now);
      this.masterDelayR.delayTime.setTargetAtTime(isDubDelay ? delaySec * 0.75 : delaySec, now, 0.035);
    }
    const delayFb = Math.max(0, Math.min(0.82, dsp.delayFeedback ?? 0.45));
    if (this.masterDelayFbL) {
      holdParam(this.masterDelayFbL.gain, now);
      this.masterDelayFbL.gain.setTargetAtTime(delayFb, now, 0.035);
    }
    if (this.masterDelayFbR) {
      holdParam(this.masterDelayFbR.gain, now);
      this.masterDelayFbR.gain.setTargetAtTime(delayFb, now, 0.035);
    }
    const delayMix = delayOn ? Math.max(0, Math.min(0.8, dsp.delayMix ?? 0.23)) : 0;
    if (this.masterDelaySend) {
      holdParam(this.masterDelaySend.gain, now);
      this.masterDelaySend.gain.setTargetAtTime(delayOn ? 1 : 0, now, 0.035);
    }
    if (this.masterDelayWet) {
      holdParam(this.masterDelayWet.gain, now);
      this.masterDelayWet.gain.setTargetAtTime(delayMix * 0.62, now, 0.04);
    }

    if (!this.transitionInProgress) {
      if (this.deckA) this.applyBaseSpeedToElement(this.deckA.audio);
      if (this.deckB) this.applyBaseSpeedToElement(this.deckB.audio);
    }
    this.applyBaseSpeedToElement(this.directAudio);

    // 4. Audio-Thread Native 8D Spatial Orbit (Left->Right / Right->Left, 3s..30s revolution)
    // Runs on Web Audio C++ render thread — immune to background tab throttling!
    const period8D = Math.max(3, Math.min(30, dsp.spatial8DPeriodSec ?? 10));
    const freq8D = 1 / period8D;
    const dirSign8D = dsp.spatial8DDirection === 'rtl' ? -1 : 1;
    this.spatialPanLfo?.frequency.setTargetAtTime(freq8D, now, 0.05);
    this.spatialShadowLfo?.frequency.setTargetAtTime(freq8D, now, 0.05);
    this.spatialPanDepthGain?.gain.setTargetAtTime(dsp.spatial8D ? 0.92 * dirSign8D : 0, now, 0.06);
    this.spatialShadowDepthGain?.gain.setTargetAtTime(dsp.spatial8D ? 1.9 : 0, now, 0.06);
    if (!dsp.spatial8D) {
      this.spatialPanner?.pan.setTargetAtTime(0, now, 0.06);
      this.spatialPresenceShelf?.gain.setTargetAtTime(0, now, 0.06);
    }

    if (!this.transitionInProgress) {
      this.normalizerWetGain?.gain.setTargetAtTime(dsp.loudnessNormalization ? 1 : 0, now, 0.05);
      this.normalizerBypassGain?.gain.setTargetAtTime(dsp.loudnessNormalization ? 0 : 1, now, 0.05);
    }

    // 5. Studio Modulation & Crossfeed FX (Chorus / Flanger / Crossfeed)
    const chorusOn = Boolean(dsp.chorusEnabled);
    const chorusMix = Math.max(0, Math.min(1, dsp.chorusMix ?? 0.4));
    this.chorusWetGain?.gain.setTargetAtTime(
      chorusOn ? Math.sin(chorusMix * Math.PI * 0.5) * 0.6 : 0,
      now,
      0.05
    );
    const flangerOn = Boolean(dsp.flangerEnabled);
    const flangerMix = Math.max(0, Math.min(1, dsp.flangerMix ?? 0.35));
    this.flangerWetGain?.gain.setTargetAtTime(
      flangerOn ? Math.sin(flangerMix * Math.PI * 0.5) * 0.6 : 0,
      now,
      0.05
    );
    const crossOn = Boolean(dsp.crossfeedEnabled);
    const crossMix = Math.max(0, Math.min(1, dsp.crossfeedMix ?? 0.5));
    this.fxDryGain?.gain.setTargetAtTime(crossOn ? 0 : 1, now, 0.04);
    this.crossfeedOutGain?.gain.setTargetAtTime(crossOn ? 1 : 0, now, 0.04);
    this.crossfeedCrossL?.gain.setTargetAtTime(crossOn ? crossMix * 0.5 : 0, now, 0.04);
    this.crossfeedCrossR?.gain.setTargetAtTime(crossOn ? crossMix * 0.5 : 0, now, 0.04);

    this.ambientEngine?.setLevels(dsp.ambient);
  }

  /**
   * Pre-loads Deck B >= 18-24 seconds ahead of `smartCueOut`, parks it at `cueIn` while paused,
   * and lets Chromium pre-decode its PCM ringbuffer to `readyState >= 3` (`HAVE_FUTURE_DATA`).
   */
  private prebufferIncomingTrack(nextTrack: Track): Promise<void> {
    if (this.isDirectMode()) return Promise.resolve();
    const incoming = this.getInactiveDeck();
    if (!incoming) return Promise.resolve();
    if (this.prebufferedNextTrackId === nextTrack.id && this.prebufferPromise) {
      return this.prebufferPromise;
    }

    this.prebufferedNextTrackId = nextTrack.id;
    this.prebufferPromise = (async () => {
      const url = await this.resolveStreamUrlFn(nextTrack);
      incoming.loadedTrack = nextTrack;
      incoming.audio.preload = 'auto';
      const absUrl = new URL(url, window.location.origin).href;
      if (incoming.audio.src !== absUrl) {
        incoming.audio.src = url;
        incoming.audio.load();
      }
      await this.waitForFutureDataReady(incoming.audio, 3200);
      const cueOffset = Math.max(0, nextTrack.cueIn ?? 0);
      if (cueOffset > 0.15 && incoming.audio.readyState >= 1 && incoming.audio.paused) {
        try {
          incoming.audio.currentTime = cueOffset;
          await this.waitForFutureDataReady(incoming.audio, 1800);
        } catch {
          // ignore
        }
      }
    })();

    return this.prebufferPromise;
  }

  private cancelInFlightTransition(): void {
    this.mixSeq++;
    if (this.transitionEndTimer) {
      clearTimeout(this.transitionEndTimer);
      this.transitionEndTimer = null;
    }
    this.stopDreamscapePad();
    this.transitionInProgress = false;
    this.transitionLaunching = false;
    this.transitionHeld = false;
    this.manualMixProgress = null;
    this.staticIncomingBeatmatchActive = false;
    this.transitionDurationSec = 0;
    this.activeRecipe = null;
    this.outgoingTransitionTrack = null;
    this.incomingTransitionTrack = null;
    this.setTransitionCompressorBypass(false);
    const active = this.getActiveDeck();
    const inactive = this.getInactiveDeck();
    if (active) this.resetDeckAutomation(active, DECK_NOMINAL_GAIN, false, 0.04);
    if (inactive) {
      inactive.audio.pause();
      this.resetDeckAutomation(inactive, 0, false, 0);
    }
  }

  private buildClickMixTransitionConfig(
    fromTrack: Track,
    toTrack: Track,
    style: ClickMixStyle
  ): TransitionConfig {
    const harm = getHarmonicCompatibility(fromTrack.camelotKey, toTrack.camelotKey);
    const cueInOffset = Number(Math.max(0, Math.min(12, toTrack.cueIn ?? 0)).toFixed(2));

    if (style === 'silk') {
      const base = createPresetTransition('click-live', fromTrack, toTrack, 'Velvet Wash');
      return { ...base, overlapSeconds: 2.6, snapToBeat: false, offsetSeconds: cueInOffset };
    }
    if (style === 'club') {
      const preset = harm.label === 'Clash Risk' ? 'Air-Bridge' : 'Liquid Morph';
      const base = createPresetTransition('click-live', fromTrack, toTrack, preset);
      return { ...base, overlapSeconds: 4.2, snapToBeat: false, offsetSeconds: cueInOffset };
    }
    if (style === 'dub') {
      const base = createPresetTransition('click-live', fromTrack, toTrack, 'Cosmic Dub');
      return { ...base, overlapSeconds: 3.2, snapToBeat: false, offsetSeconds: cueInOffset };
    }
    if (style === 'vinyl') {
      const base = createPresetTransition('click-live', fromTrack, toTrack, 'Vinyl Brake');
      return { ...base, overlapSeconds: 2.1, snapToBeat: false, offsetSeconds: cueInOffset };
    }

    // 'auto' — Smart Harmonic Click-Mix (snappy 2.8s - 4.0s live blend)
    const auto = createPresetTransition('click-live', fromTrack, toTrack, 'Auto');
    const snappyOverlap = Number(
      Math.min(4.0, Math.max(2.8, auto.overlapSeconds * 0.7)).toFixed(1)
    );
    return {
      ...auto,
      overlapSeconds: snappyOverlap,
      snapToBeat: false,
      offsetSeconds: cueInOffset,
    };
  }

  /**
   * Instant On-Click Live DJ Mix: seamlessly blends the song currently playing into `targetTrack`
   * using Dual-Deck Alchemy DSP + Dual-Avatar Vinyl Choreography (supports rapid mid-mix retargeting!).
   */
  public async mixToTrackNow(
    targetTrack: Track,
    opts?: { style?: ClickMixStyle; hotDrop?: boolean }
  ): Promise<boolean> {
    this.clearMicroTimers();
    const style = opts?.style ?? 'auto';
    if (style === 'off' || !this.canLiveMixNow()) {
      await this.loadAndPlay(targetTrack);
      return false;
    }

    await this.ensureGraphAndUnlockGesture();
    if (!this.ctx) {
      await this.loadAndPlay(targetTrack);
      return false;
    }

    this.loadSeq++;
    const token = ++this.mixSeq;

    // Smoothly handle mid-mix retargeting if user clicks another song while a mix is already running!
    if (this.transitionInProgress || this.transitionLaunching) {
      if (this.transitionEndTimer) {
        clearTimeout(this.transitionEndTimer);
        this.transitionEndTimer = null;
      }
      this.stopDreamscapePad();
      const snap = this.getLiveTransitionSnapshot();
      const curActive = this.getActiveDeck();
      const curInactive = this.getInactiveDeck();

      if (this.transitionInProgress && snap.progress >= 0.48 && curActive && curInactive?.loadedTrack) {
        // Incoming deck is already dominant -> promote it to become the new outgoing deck!
        this.flushTrackHistory(curActive.loadedTrack);
        curActive.audio.pause();
        this.resetDeckAutomation(curActive, 0, false, 0);
        this.resetDeckAutomation(curInactive, DECK_NOMINAL_GAIN, false, 0.045);
        this.activeDeckId = curInactive.id;
        this.playStartWallMs = Date.now();
        this.callbacks.onPromoteMidMix?.(curInactive.loadedTrack);
      } else {
        if (curInactive) {
          curInactive.audio.pause();
          this.resetDeckAutomation(curInactive, 0, false, 0);
        }
        if (curActive) {
          this.resetDeckAutomation(curActive, DECK_NOMINAL_GAIN, false, 0.045);
        }
      }

      this.transitionInProgress = false;
      this.transitionLaunching = false;
      this.transitionHeld = false;
      this.manualMixProgress = null;
      this.staticIncomingBeatmatchActive = false;
      this.transitionDurationSec = 0;
    }

    const outgoing = this.getActiveDeck();
    const incoming = this.getInactiveDeck();
    if (!outgoing || !incoming || !outgoing.loadedTrack) {
      await this.loadAndPlay(targetTrack);
      return false;
    }

    if (outgoing.loadedTrack.id === targetTrack.id) {
      return false;
    }

    const cfg = this.buildClickMixTransitionConfig(outgoing.loadedTrack, targetTrack, style);
    const recipe = inferRecipe(cfg);

    // Mount DualCoverFusionStage in 0ms while Deck B buffers!
    this.outgoingTransitionTrack = outgoing.loadedTrack;
    this.incomingTransitionTrack = targetTrack;
    this.activeRecipe = recipe;
    this.transitionLaunching = true;
    this.emitTelemetryNow();

    await this.executeDeckTransition(outgoing, incoming, targetTrack, cfg, false, {
      hotDrop: Boolean(opts?.hotDrop),
      preAnnouncedToken: token,
    });
    return true;
  }

  /**
   * Live Hardware-Style Manual Crossfader Scrubbing (0.0 = 100% Deck A, 1.0 = 100% Deck B).
   */
  public setManualTransitionMix(ratio: number): void {
    if (!this.transitionInProgress || !this.ctx) return;
    const outgoing = this.getActiveDeck();
    const incoming = this.getInactiveDeck();
    if (!outgoing || !incoming) return;

    if (this.transitionEndTimer) {
      clearTimeout(this.transitionEndTimer);
      this.transitionEndTimer = null;
    }

    const p = Math.max(0.01, Math.min(0.99, ratio));
    this.transitionHeld = true;
    this.manualMixProgress = p;

    const now = this.ctx.currentTime;
    const gainA = Math.max(
      MIN_GAIN,
      DECK_NOMINAL_GAIN * Math.pow(Math.cos((p * Math.PI) / 2), 1.28)
    );
    const gainB = Math.max(
      MIN_GAIN,
      DECK_NOMINAL_GAIN * Math.pow(Math.sin((p * Math.PI) / 2), 1.28)
    );

    holdParam(outgoing.gain.gain, now);
    holdParam(incoming.gain.gain, now);
    outgoing.gain.gain.setTargetAtTime(gainA, now, 0.022);
    incoming.gain.gain.setTargetAtTime(gainB, now, 0.022);

    // Clean sub-bass balance so dual-deck manual hold never muddies low-end
    holdParam(outgoing.eqLow.gain, now);
    holdParam(incoming.eqLow.gain, now);
    outgoing.eqLow.gain.setTargetAtTime(-10 * p, now, 0.03);
    incoming.eqLow.gain.setTargetAtTime(-10 * (1 - p), now, 0.03);
  }

  /**
   * "Hold Mashup ∞": Freezes both songs playing together in a balanced harmonic mashup,
   * or smoothly releases & finishes blending into Song B over 1.9s when toggled off!
   */
  public toggleTransitionHold(): boolean {
    if (!this.transitionInProgress || !this.ctx) return false;
    const outgoing = this.getActiveDeck();
    const incoming = this.getInactiveDeck();
    if (!outgoing || !incoming) return false;

    if (!this.transitionHeld) {
      const snap = this.getLiveTransitionSnapshot();
      const mashupPoint = Math.max(0.38, Math.min(0.62, snap.progress));
      this.setManualTransitionMix(mashupPoint);
      this.emitTelemetryNow();
      return true;
    }

    // Release hold -> glide cleanly from current manualMixProgress to 100% Song B over 1.9s!
    const startP = this.manualMixProgress ?? 0.5;
    const releaseDur = Math.max(0.7, (1 - startP) * 2.6);
    const now = this.ctx.currentTime;
    const t0 = now + 0.02;

    this.transitionHeld = false;
    this.manualMixProgress = null;
    this.transitionDurationSec = releaseDur / Math.max(0.08, 1 - startP);
    this.transitionStartCtxTime = t0 - startP * this.transitionDurationSec;

    const outStart = Math.max(MIN_GAIN, holdParam(outgoing.gain.gain, now));
    const inStart = Math.max(MIN_GAIN, holdParam(incoming.gain.gain, now));
    holdParam(outgoing.eqLow.gain, now);
    holdParam(incoming.eqLow.gain, now);

    outgoing.gain.gain.setValueCurveAtTime(
      makeCurve(CURVE_POINTS, (u) =>
        Math.max(MIN_GAIN, outStart * Math.pow(Math.cos(smoothStep(u) * (Math.PI / 2)), 1.25))
      ),
      t0,
      releaseDur
    );
    incoming.gain.gain.setValueCurveAtTime(
      makeCurve(CURVE_POINTS, (u) =>
        Math.max(MIN_GAIN, inStart + (DECK_NOMINAL_GAIN - inStart) * smoothStep(u))
      ),
      t0,
      releaseDur
    );
    incoming.eqLow.gain.linearRampToValueAtTime(0, t0 + releaseDur * 0.7);

    const nextTrack = this.incomingTransitionTrack ?? incoming.loadedTrack;
    if (nextTrack) {
      this.scheduleTransitionCompletion(outgoing, incoming, nextTrack, false, releaseDur * 1000 + 45);
    }
    this.emitTelemetryNow();
    return false;
  }

  /**
   * "Drop Now ⚡": Completes the active transition into Song B immediately with a 220ms click-free drop!
   */
  public completeTransitionNow(): void {
    if (!this.transitionInProgress || !this.ctx) return;
    const outgoing = this.getActiveDeck();
    const incoming = this.getInactiveDeck();
    const nextTrack = this.incomingTransitionTrack ?? incoming?.loadedTrack;
    if (!outgoing || !incoming || !nextTrack) return;

    if (this.transitionEndTimer) {
      clearTimeout(this.transitionEndTimer);
      this.transitionEndTimer = null;
    }

    this.transitionHeld = false;
    const startP = this.getLiveTransitionSnapshot().progress;
    const dropDur = 0.22;
    const now = this.ctx.currentTime;
    this.manualMixProgress = null;
    this.transitionDurationSec = dropDur / Math.max(0.08, 1 - startP);
    this.transitionStartCtxTime = now - startP * this.transitionDurationSec;

    holdParam(outgoing.gain.gain, now);
    holdParam(incoming.gain.gain, now);
    outgoing.gain.gain.linearRampToValueAtTime(MIN_GAIN, now + dropDur);
    incoming.gain.gain.linearRampToValueAtTime(DECK_NOMINAL_GAIN, now + dropDur);

    holdParam(incoming.eqLow.gain, now);
    incoming.eqLow.gain.linearRampToValueAtTime(0, now + dropDur);
    holdParam(incoming.hpFilter.frequency, now);
    incoming.hpFilter.frequency.exponentialRampToValueAtTime(20, now + dropDur);

    this.scheduleTransitionCompletion(outgoing, incoming, nextTrack, false, dropDur * 1000 + 35);
    this.emitTelemetryNow();
  }

  /**
   * Live Performance FX Pads on the Fusion Portal ('dub' | 'air' | 'velvet').
   */
  public triggerLiveTransitionFx(fx: 'dub' | 'air' | 'velvet'): void {
    if (!this.transitionInProgress || !this.ctx) return;
    const outgoing = this.getActiveDeck();
    if (!outgoing) return;
    const now = this.ctx.currentTime;

    if (fx === 'dub') {
      const outBpm = outgoing.loadedTrack?.bpm || 120;
      const dotted = Math.max(0.18, Math.min(1.0, (60 / Math.max(70, outBpm)) * 0.75));
      outgoing.dubDelayL.delayTime.setValueAtTime(dotted, now);
      outgoing.dubDelayR.delayTime.setValueAtTime(dotted, now);
      holdParam(outgoing.dubSend.gain, now);
      outgoing.dubSend.gain.linearRampToValueAtTime(0.18, now + 0.08);
      outgoing.dubSend.gain.linearRampToValueAtTime(0, now + 1.6);
    } else if (fx === 'air') {
      holdParam(outgoing.hpFilter.frequency, now);
      outgoing.hpFilter.Q.setValueAtTime(0.707, now);
      outgoing.hpFilter.frequency.exponentialRampToValueAtTime(380, now + 0.55);
      holdParam(outgoing.reverbSend.gain, now);
      outgoing.reverbSend.gain.linearRampToValueAtTime(0.14, now + 0.12);
      outgoing.reverbSend.gain.linearRampToValueAtTime(0, now + 1.5);
    } else if (fx === 'velvet') {
      holdParam(outgoing.lpFilter.frequency, now);
      outgoing.lpFilter.Q.setValueAtTime(0.707, now);
      outgoing.lpFilter.frequency.exponentialRampToValueAtTime(3200, now + 0.55);
      holdParam(outgoing.shimmerSend.gain, now);
      outgoing.shimmerSend.gain.linearRampToValueAtTime(0.16, now + 0.12);
      outgoing.shimmerSend.gain.linearRampToValueAtTime(0, now + 1.6);
    }
  }

  private scheduleTransitionCompletion(
    outgoing: DeckChain,
    incoming: DeckChain,
    nextTrack: Track,
    isAudition: boolean,
    delayMs: number
  ): void {
    if (this.transitionEndTimer) {
      clearTimeout(this.transitionEndTimer);
    }
    const token = this.mixSeq;
    this.transitionEndTimer = setTimeout(() => {
      if (token !== this.mixSeq || this.transitionHeld) return;
      this.transitionEndTimer = null;
      this.stopDreamscapePad();
      outgoing.audio.pause();
      this.resetDeckAutomation(outgoing, 0, false, 0);
      this.resetDeckAutomation(
        incoming,
        DECK_NOMINAL_GAIN,
        this.staticIncomingBeatmatchActive,
        0.04
      );
      this.setTransitionCompressorBypass(false);

      if (isAudition) {
        this.auditionMode = false;
        this.transitionInProgress = false;
        this.transitionHeld = false;
        this.manualMixProgress = null;
        this.staticIncomingBeatmatchActive = false;
        this.transitionDurationSec = 0;
        this.activeRecipe = null;
        this.outgoingTransitionTrack = null;
        this.incomingTransitionTrack = null;
        incoming.audio.pause();
        this.applyBaseSpeedToElement(incoming.audio);
        this.emitTelemetryNow();
        return;
      }

      this.flushTrackHistory(outgoing.loadedTrack);
      this.activeDeckId = incoming.id;
      incoming.peakRms = 0.14;
      incoming.lowRmsTicks = 0;
      this.transitionInProgress = false;
      this.transitionHeld = false;
      this.manualMixProgress = null;
      this.staticIncomingBeatmatchActive = false;
      this.transitionDurationSec = 0;
      this.activeRecipe = null;
      this.outgoingTransitionTrack = null;
      this.incomingTransitionTrack = null;
      this.prebufferedNextTrackId = null;
      this.prebufferPromise = null;
      this.playStartWallMs = Date.now();
      this.updateMediaSession(nextTrack);
      this.callbacks.onAdvanceQueue(nextTrack, incoming.audio.currentTime || 0);
      this.emitTelemetryNow();
    }, delayMs);
  }

  private async executeDeckTransition(
    outgoing: DeckChain,
    incoming: DeckChain,
    nextTrack: Track,
    rawCfg: TransitionConfig,
    isAudition = false,
    extra?: { hotDrop?: boolean; preAnnouncedToken?: number }
  ): Promise<void> {
    const preAnnounced = extra?.preAnnouncedToken !== undefined;
    if (!this.ctx || this.transitionInProgress || (!preAnnounced && this.transitionLaunching)) {
      return;
    }
    const token = extra?.preAnnouncedToken ?? ++this.mixSeq;
    this.transitionLaunching = true;

    const cfg = outgoing.loadedTrack
      ? this.resolveSafeTransition(outgoing.loadedTrack, nextTrack, rawCfg)
      : rawCfg;
    const recipe = inferRecipe(cfg);
    this.activeRecipe = recipe;
    this.outgoingTransitionTrack = outgoing.loadedTrack;
    this.incomingTransitionTrack = nextTrack;

    const url = await this.resolveStreamUrlFn(nextTrack);
    if (token !== this.mixSeq || !this.transitionLaunching || !this.ctx) return;

    incoming.loadedTrack = nextTrack;
    incoming.audio.preload = 'auto';
    const absUrl = new URL(url, window.location.origin).href;
    if (incoming.audio.src !== absUrl) {
      incoming.audio.src = url;
      incoming.audio.load();
    }

    // Pre-Buffer Gate: wait for Deck B to reach readyState >= 3 (`HAVE_FUTURE_DATA`)
    await this.waitForFutureDataReady(incoming.audio, preAnnounced ? 2200 : 3200);
    if (token !== this.mixSeq || !this.transitionLaunching || !this.ctx) return;

    const overlap = Math.max(2.0, Math.min(24, cfg.overlapSeconds || 5));
    const baseCueIn = Math.max(0, cfg.offsetSeconds > 0 ? cfg.offsetSeconds : (nextTrack.cueIn ?? 0));
    const inDur =
      Number.isFinite(incoming.audio.duration) && incoming.audio.duration > 0
        ? incoming.audio.duration
        : nextTrack.duration || 0;
    const inStartOffset =
      extra?.hotDrop && inDur > 75
        ? Math.min(28, Math.max(baseCueIn + 12, Number((inDur * 0.18).toFixed(2))))
        : baseCueIn;

    // Only seek if not already parked near inStartOffset during prebuffer (preserves warm PCM ringbuffer!)
    if (incoming.audio.readyState >= 1 && Math.abs(incoming.audio.currentTime - inStartOffset) > 0.35) {
      try {
        incoming.audio.currentTime = inStartOffset;
      } catch {
        // ignore
      }
      await this.waitForFutureDataReady(incoming.audio, 1200);
    }
    if (token !== this.mixSeq || !this.transitionLaunching || !this.ctx) return;

    const outBpm = outgoing.loadedTrack?.bpm || 120;
    const inBpm = nextTrack.bpm || 120;
    const relDelta = Math.abs(outBpm - inBpm) / Math.max(60, outBpm);

    // STRICT ZERO-CRACKLE TIMESTRETCH RULE:
    // Keep playbackRate = 1.0 locked by default. Never modulate rates dynamically mid-fade.
    let staticIncomingBeatmatch = false;
    if (
      cfg.beatmatch &&
      relDelta <= 0.03 &&
      !this.currentDsp?.slowedReverb &&
      !this.currentDsp?.nightcore &&
      Math.abs((this.currentDsp?.playbackRate ?? 1) - 1) < 0.005
    ) {
      staticIncomingBeatmatch = true;
      incoming.audio.preservesPitch = true;
      incoming.audio.playbackRate = Math.max(0.97, Math.min(1.03, outBpm / inBpm));
    } else {
      this.applyBaseSpeedToElement(incoming.audio);
    }

    // Instant silent reset (glideSec = 0 => zero pending ramps that could collide with curves!)
    this.resetDeckAutomation(incoming, MIN_GAIN, staticIncomingBeatmatch, 0);

    // Bypass normalizer compressor during dual-deck overlap so Deck B bass never modulates Deck A vocals!
    this.setTransitionCompressorBypass(true);

    try {
      await incoming.audio.play();
    } catch (err) {
      // A newer switch/load already owns the decks — never cancel its state from a stale attempt.
      if (token !== this.mixSeq) {
        return;
      }
      this.transitionLaunching = false;
      this.cancelInFlightTransition();
      if (!this.ctx || isBenignPlayInterruption(err)) {
        this.emitTelemetryNow();
        return;
      }
      const seqAfterCancel = this.mixSeq;
      const reason = await this.diagnoseStreamFailure(url, err);
      if (seqAfterCancel !== this.mixSeq) return;
      this.callbacks.onPlaybackError(nextTrack, reason);
      this.emitTelemetryNow();
      return;
    }

    if (token !== this.mixSeq) {
      // Superseded by a newer transition — it now owns the incoming deck.
      return;
    }
    if (!this.ctx || !this.transitionLaunching) {
      incoming.audio.pause();
      return;
    }

    this.transitionLaunching = false;
    this.transitionInProgress = true;
    this.transitionHeld = false;
    this.manualMixProgress = null;
    this.staticIncomingBeatmatchActive = staticIncomingBeatmatch;
    this.activeRecipe = recipe;
    this.outgoingTransitionTrack = outgoing.loadedTrack;
    this.incomingTransitionTrack = nextTrack;

    const now = this.ctx.currentTime;
    const outStartGain = Math.max(MIN_GAIN, Math.min(DECK_NOMINAL_GAIN, holdParam(outgoing.gain.gain, now)));
    incoming.gain.gain.cancelScheduledValues(0);
    incoming.gain.gain.setValueAtTime(MIN_GAIN, now);

    const t0 = now + 0.025;
    this.transitionStartCtxTime = t0;
    this.transitionDurationSec = overlap;
    const N = CURVE_POINTS;
    const G = DECK_NOMINAL_GAIN;

    // =========================================================================
    // 1. STUDIO -4.2dB MIDPOINT S-CURVE CROSSFADE (Zero Clipping & Zero Loudness Dip!)
    // =========================================================================
    let outVolCurve: Float32Array;
    let inVolCurve: Float32Array;

    if (cfg.fxMode === 'vinyl_brake') {
      const dropFrac = Math.min(0.68, 0.95 / overlap);
      outVolCurve = makeCurve(N, (p) => {
        if (p >= dropFrac) return MIN_GAIN;
        return Math.max(
          MIN_GAIN,
          outStartGain * Math.pow(Math.cos(smoothStep(p / dropFrac) * (Math.PI / 2)), 1.25)
        );
      });
      inVolCurve = makeCurve(N, (p) => {
        const entry = dropFrac * 0.62;
        if (p < entry) return MIN_GAIN;
        const local = Math.min(1, (p - entry) / Math.max(0.1, 1 - entry));
        return Math.max(MIN_GAIN, G * Math.pow(Math.sin(smoothStep(local) * (Math.PI / 2)), 1.2));
      });
    } else if (recipe === 'velvet_ethereal_wash') {
      outVolCurve = makeCurve(N, (p) =>
        Math.max(MIN_GAIN, outStartGain * Math.pow(Math.cos(smoothStep(p) * (Math.PI / 2)), 1.32))
      );
      inVolCurve = makeCurve(N, (p) =>
        Math.max(MIN_GAIN, G * Math.pow(Math.sin(smoothStep(p) * (Math.PI / 2)), 1.28))
      );
    } else if (cfg.volumeCurve === 'linear') {
      outVolCurve = makeCurve(N, (p) => Math.max(MIN_GAIN, outStartGain * (1 - smoothStep(p))));
      inVolCurve = makeCurve(N, (p) => Math.max(MIN_GAIN, G * smoothStep(p)));
    } else if (cfg.volumeCurve === 'fast_cut') {
      outVolCurve = makeCurve(N, (p) =>
        p < 0.3
          ? outStartGain
          : p > 0.76
            ? MIN_GAIN
            : Math.max(
                MIN_GAIN,
                outStartGain * Math.pow(Math.cos(smoothStep((p - 0.3) / 0.46) * (Math.PI / 2)), 1.25)
              )
      );
      inVolCurve = makeCurve(N, (p) =>
        p < 0.3
          ? Math.max(MIN_GAIN, G * Math.pow(Math.sin(smoothStep(p / 0.3) * (Math.PI / 2)), 1.25))
          : G
      );
    } else if (cfg.volumeCurve === 'full_overlap') {
      outVolCurve = makeCurve(N, (p) =>
        p < 0.5
          ? outStartGain
          : Math.max(
              MIN_GAIN,
              outStartGain * Math.pow(Math.cos(smoothStep((p - 0.5) / 0.5) * (Math.PI / 2)), 1.28)
            )
      );
      inVolCurve = makeCurve(N, (p) =>
        p < 0.5
          ? Math.max(MIN_GAIN, G * Math.pow(Math.sin(smoothStep(p / 0.5) * (Math.PI / 2)), 1.28))
          : G
      );
    } else {
      // Studio -4.2 dB Midpoint S-Curve Window (Pioneer/Xone hybrid equal-power law)
      outVolCurve = makeCurve(N, (p) =>
        Math.max(MIN_GAIN, outStartGain * Math.pow(Math.cos(smoothStep(p) * (Math.PI / 2)), 1.28))
      );
      inVolCurve = makeCurve(N, (p) =>
        Math.max(MIN_GAIN, G * Math.pow(Math.sin(smoothStep(p) * (Math.PI / 2)), 1.28))
      );
    }

    outgoing.gain.gain.setValueCurveAtTime(outVolCurve, t0, overlap);
    incoming.gain.gain.setValueCurveAtTime(inVolCurve, t0, overlap);

    // =========================================================================
    // 2. SUBTLE HARMONIC SUB-BASS HANDOFF (<= 110 Hz, -10 dB — zero vocal hollowing)
    // =========================================================================
    holdParam(outgoing.eqLow.gain, now);
    incoming.eqLow.gain.cancelScheduledValues(0);
    incoming.eqLow.gain.setValueAtTime(0, now);

    if (cfg.eqMode === 'center_bass_swap') {
      outgoing.eqLow.frequency.setValueAtTime(110, now);
      incoming.eqLow.frequency.setValueAtTime(110, now);
      const outLow = makeCurve(N, (p) => {
        if (p < 0.34) return 0;
        if (p > 0.66) return -10;
        return -10 * smoothStep((p - 0.34) / 0.32);
      });
      const inLow = makeCurve(N, (p) => {
        if (p < 0.34) return -10;
        if (p > 0.66) return 0;
        return -10 * (1 - smoothStep((p - 0.34) / 0.32));
      });
      outgoing.eqLow.gain.setValueCurveAtTime(outLow, t0, overlap);
      incoming.eqLow.gain.setValueCurveAtTime(inLow, t0, overlap);
    } else if (cfg.eqMode === 'smooth_bass_fade') {
      outgoing.eqLow.gain.setValueCurveAtTime(makeCurve(N, (p) => -9 * smoothStep(p)), t0, overlap);
      incoming.eqLow.gain.setValueCurveAtTime(makeCurve(N, (p) => -9 * (1 - smoothStep(p))), t0, overlap);
    } else if (cfg.eqMode === 'high_mid_blend') {
      holdParam(outgoing.eqMid.gain, now);
      incoming.eqHigh.gain.cancelScheduledValues(0);
      incoming.eqHigh.gain.setValueAtTime(0, now);
      outgoing.eqMid.gain.setValueCurveAtTime(makeCurve(N, (p) => -5 * smoothStep(p)), t0, overlap);
      incoming.eqHigh.gain.setValueCurveAtTime(makeCurve(N, (p) => -6 * (1 - smoothStep(p))), t0, overlap);
    }

    // =========================================================================
    // 3. BUTTERWORTH-SMOOTH DEDICATED FILTER GLIDES (Q = 0.707, zero .type flips!)
    // =========================================================================
    if (cfg.fxMode === 'vinyl_brake') {
      holdParam(outgoing.lpFilter.frequency, now);
      outgoing.lpFilter.Q.setValueAtTime(0.707, now);
      outgoing.lpFilter.frequency.setValueAtTime(18000, t0);
      outgoing.lpFilter.frequency.exponentialRampToValueAtTime(180, t0 + Math.min(overlap, 0.9));
    } else if (cfg.filterMode === 'low_pass_out') {
      // Velvet Ethereal Wash: natural warm low-pass glide 18 kHz -> 4.5 kHz (Q = 0.707)
      const targetLpHz = recipe === 'dreamscape_ambient_bridge' ? 4000 : 4500;
      holdParam(outgoing.lpFilter.frequency, now);
      outgoing.lpFilter.Q.setValueAtTime(0.707, now);
      outgoing.lpFilter.frequency.setValueAtTime(18000, t0);
      outgoing.lpFilter.frequency.exponentialRampToValueAtTime(targetLpHz, t0 + overlap);
    } else if (cfg.filterMode === 'high_pass_in') {
      incoming.hpFilter.frequency.cancelScheduledValues(0);
      incoming.hpFilter.Q.setValueAtTime(0.707, now);
      incoming.hpFilter.frequency.setValueAtTime(580, t0);
      incoming.hpFilter.frequency.exponentialRampToValueAtTime(20, t0 + overlap * 0.85);
    } else if (cfg.filterMode === 'band_sweep') {
      holdParam(outgoing.hpFilter.frequency, now);
      outgoing.hpFilter.Q.setValueAtTime(0.707, now);
      outgoing.hpFilter.frequency.setValueAtTime(20, t0);
      outgoing.hpFilter.frequency.exponentialRampToValueAtTime(300, t0 + overlap);
    }

    // =========================================================================
    // 4. WHISPER-SILKY SCHROEDER-DIFFUSED SPATIAL FX (ALL WET SENDS <= 0.18)
    // =========================================================================
    if (cfg.fxMode === 'shimmer_wash') {
      holdParam(outgoing.shimmerSend.gain, now);
      outgoing.shimmerSend.gain.setValueCurveAtTime(
        makeCurve(N, (p) => Math.min(MAX_REVERB_WET, 0.15 * Math.sin(smoothStep(p) * Math.PI))),
        t0,
        overlap
      );
    } else if (cfg.fxMode === 'ping_pong_dub') {
      const beatSec = 60 / Math.max(70, Math.min(175, outBpm));
      const dottedEighth = Math.max(0.18, Math.min(1.05, beatSec * 0.75));
      holdParam(outgoing.dubSend.gain, now);
      outgoing.dubDelayL.delayTime.setValueAtTime(dottedEighth, t0);
      outgoing.dubDelayR.delayTime.setValueAtTime(dottedEighth, t0);
      outgoing.dubFeedbackL.gain.setValueAtTime(0.34, t0);
      outgoing.dubFeedbackR.gain.setValueAtTime(0.34, t0);
      outgoing.dubSend.gain.setValueCurveAtTime(
        makeCurve(N, (p) => (p < 0.65 ? Math.sin((p / 0.65) * Math.PI) * 0.18 : 0)),
        t0,
        overlap
      );
    } else if (cfg.fxMode === 'reverb_wash') {
      const peakWet = Math.min(MAX_REVERB_WET, recipe === 'air_bridge_lift' ? 0.13 : 0.16);
      holdParam(outgoing.reverbSend.gain, now);
      outgoing.reverbSend.gain.setValueCurveAtTime(
        makeCurve(N, (p) => Math.sin(p * Math.PI) * peakWet),
        t0,
        overlap
      );
    } else if (cfg.fxMode === 'echo_out') {
      const beatSec = 60 / Math.max(70, outBpm);
      holdParam(outgoing.delaySend.gain, now);
      outgoing.delayNode.delayTime.setValueAtTime(Math.min(1.1, beatSec * 0.5), t0);
      outgoing.delaySend.gain.setValueCurveAtTime(
        makeCurve(N, (p) => Math.sin(p * Math.PI) * 0.18),
        t0,
        overlap
      );
    } else if (cfg.fxMode === 'dreamscape_pad') {
      this.triggerDreamscapePad(nextTrack.camelotKey ?? outgoing.loadedTrack?.camelotKey, t0, overlap);
      holdParam(outgoing.shimmerSend.gain, now);
      outgoing.shimmerSend.gain.setValueCurveAtTime(
        makeCurve(N, (p) => Math.min(MAX_REVERB_WET, Math.sin(p * Math.PI) * 0.13)),
        t0,
        overlap
      );
    }

    // Immediately notify store once that transition has begun so DualCoverFusionStage mounts
    this.emitTelemetryNow();

    this.scheduleTransitionCompletion(outgoing, incoming, nextTrack, isAudition, overlap * 1000 + 50);
  }

  public async auditionTransition(
    fromTrack: Track,
    toTrack: Track,
    config: TransitionConfig
  ): Promise<void> {
    await this.ensureGraphAndUnlockGesture();
    this.cancelInFlightTransition();
    this.auditionMode = true;

    const deckA = this.deckA!;
    const deckB = this.deckB!;
    this.activeDeckId = 'A';

    const urlA = await this.resolveStreamUrlFn(fromTrack);
    deckA.loadedTrack = fromTrack;
    deckA.audio.src = urlA;
    deckA.audio.load();

    await this.waitForFutureDataReady(deckA.audio, 2400);

    const durA =
      Number.isFinite(deckA.audio.duration) && deckA.audio.duration > 0
        ? deckA.audio.duration
        : fromTrack.duration || 48;
    const safeCfg = this.resolveSafeTransition(fromTrack, toTrack, config);
    const triggerA = this.computeTriggerPoint(fromTrack, toTrack, durA, safeCfg);
    const leadIn = 2.5;
    const startPos = Math.max(0, triggerA - leadIn);

    void this.prebufferIncomingTrack(toTrack);

    this.resetDeckAutomation(deckA, MIN_GAIN, false, 0);
    this.resetDeckAutomation(deckB, 0, false, 0);
    deckA.audio.currentTime = startPos;
    await deckA.audio.play();
    if (this.ctx) {
      const now = this.ctx.currentTime;
      holdParam(deckA.gain.gain, now);
      deckA.gain.gain.linearRampToValueAtTime(DECK_NOMINAL_GAIN, now + MICRO_FADE_SEC);
    }

    this.transitionEndTimer = setTimeout(() => {
      if (!this.auditionMode) return;
      void this.executeDeckTransition(deckA, deckB, toTrack, safeCfg, true);
    }, leadIn * 1000);
  }

  public stopAudition(): void {
    if (!this.auditionMode) return;
    this.auditionMode = false;
    this.cancelInFlightTransition();
    this.deckA?.audio.pause();
    this.deckB?.audio.pause();
  }

  public getActiveCurrentTime(): number {
    if (this.isDirectMode()) {
      return this.directAudio.currentTime || 0;
    }
    if (this.transitionInProgress) {
      const incoming = this.getInactiveDeck();
      if (incoming && !incoming.audio.paused && incoming.audio.currentTime > 1.5) {
        return incoming.audio.currentTime;
      }
    }
    return this.getActiveDeck()?.audio.currentTime ?? 0;
  }

  public getTrackPlaybackTime(id: string): number | null {
    if (this.isDirectMode()) return this.directFallbackTrack?.id === id ? this.directAudio.currentTime : null;
    if (this.auditionMode) return null;
    const active = this.getActiveDeck();
    if (active?.loadedTrack?.id === id) return active.audio.currentTime;
    const other = this.getInactiveDeck();
    if ((this.transitionInProgress || this.transitionLaunching) && other?.loadedTrack?.id === id && !other.audio.paused) {
      return other.audio.currentTime;
    }
    return null;
  }

  public getFrequencyData(): Uint8Array {
    if (!this.analyser) return this.fftData;
    this.analyser.getByteFrequencyData(this.fftData);
    return this.fftData;
  }

  /**
   * High-resolution 10-band post-DSP spectrum (0..1 per ISO octave band: 31Hz..16kHz).
   * Only runs FFT when called (e.g. while Equalizer modal is open).
   */
  public getTenBandSpectrum(): Float32Array {
    if (!this.spectrumAnalyser || !this.ctx) {
      this.tenBandLevels.fill(0);
      return this.tenBandLevels;
    }
    this.spectrumAnalyser.getByteFrequencyData(this.spectrumBins);
    const sr = this.ctx.sampleRate || 48000;
    const binHz = sr / this.spectrumAnalyser.fftSize;
    const nBins = this.spectrumBins.length;

    for (let i = 0; i < EQ_FREQUENCIES.length; i++) {
      const center = EQ_FREQUENCIES[i]!;
      const loHz = i === 0 ? 20 : center * 0.707;
      const hiHz = i === EQ_FREQUENCIES.length - 1 ? 20000 : center * 1.414;
      const b0 = Math.max(1, Math.min(nBins - 1, Math.floor(loHz / binHz)));
      const b1 = Math.max(b0, Math.min(nBins - 1, Math.ceil(hiHz / binHz)));
      let sum = 0;
      let count = 0;
      for (let b = b0; b <= b1; b++) {
        sum += this.spectrumBins[b] ?? 0;
        count++;
      }
      this.tenBandLevels[i] = count > 0 ? sum / (count * 255) : 0;
    }
    return this.tenBandLevels;
  }

  /**
   * Returns live Web Audio DSP node state & real-time post-DSP band energies for diagnostics & UI metering.
   */
  public getDspDiagnostics(): {
    ctxState: string;
    directMode: boolean;
    preampGain: number;
    eqBandGainsDb: number[];
    reverbConnected: boolean;
    activeReverbSpace: ReverbSpacePreset;
    reverbBufferDurationSec: number;
    reverbWetGain: number;
    reverbDryGain: number;
    reverbLpHz: number;
    delayConnected: boolean;
    delayWetGain: number;
  } {
    return {
      ctxState: this.ctx?.state ?? 'uninitialized',
      directMode: this.isDirectMode(),
      preampGain: this.preampGain?.gain.value ?? 1,
      eqBandGainsDb: this.masterEqNodes.map((n) => Number(n.gain.value.toFixed(2))),
      reverbConnected: this.masterReverbConnected,
      activeReverbSpace: this.activeReverbSpace,
      reverbBufferDurationSec: Number((this.masterReverbConvolver?.buffer?.duration ?? 0).toFixed(2)),
      reverbWetGain: Number((this.masterReverbWet?.gain.value ?? 0).toFixed(4)),
      reverbDryGain: Number((this.postReverbDryGain?.gain.value ?? 1).toFixed(4)),
      reverbLpHz: Math.round(this.masterRevLp?.frequency.value ?? 0),
      delayConnected: this.masterDelayConnected,
      delayWetGain: Number((this.masterDelayWet?.gain.value ?? 0).toFixed(4)),
    };
  }

  public getBassEnergy(): number {
    if (!this.analyser) return 0;
    this.analyser.getByteFrequencyData(this.fftData);
    let sum = 0;
    const bins = Math.min(10, this.fftData.length);
    for (let i = 0; i < bins; i++) {
      sum += this.fftData[i] ?? 0;
    }
    return sum / (bins * 255);
  }

  // Lock screens (especially iOS) only render real raster images at their true URL/MIME type.
  // The in-app /api/cover proxy may return SVG, so unwrap it and use the upstream JPEG/PNG directly.
  private buildMediaSessionArtwork(coverUrl?: string | null): MediaImage[] {
    if (!coverUrl) return [];
    let raw = coverUrl.trim();
    if (!raw) return [];
    try {
      const parsed = new URL(raw, window.location.href);
      if (parsed.pathname === '/api/cover' || parsed.pathname === '/api/cover/') {
        const inner = parsed.searchParams.get('url');
        if (!inner) return [];
        raw = inner;
      } else if (parsed.pathname.startsWith('/api/cover/')) {
        return [];
      }
    } catch {
      return [];
    }
    if (raw.startsWith('data:') || raw.startsWith('blob:') || /\.svg(\?|$)/i.test(raw)) return [];
    let absolute: string;
    try {
      absolute = new URL(raw, window.location.href).href;
    } catch {
      return [];
    }
    if (!/^https?:/i.test(absolute)) return [];
    const yt =
      /^https?:\/\/i\d*\.ytimg\.com\/vi(?:_webp)?\/([^/]+)\//i.exec(absolute) ||
      /^https?:\/\/img\.youtube\.com\/vi\/([^/]+)\//i.exec(absolute) ||
      /^https?:\/\/i\d*\.ytimg\.com\/vi\/([^/]+)\//i.exec(absolute);
    if (yt) {
      const id = yt[1];
      return [
        { src: `https://i.ytimg.com/vi/${id}/hq720.jpg`, sizes: '1280x720', type: 'image/jpeg' },
        { src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' },
        { src: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, sizes: '320x180', type: 'image/jpeg' },
      ];
    }
    const type = /\.png(\?|$)/i.test(absolute)
      ? 'image/png'
      : /\.webp(\?|$)/i.test(absolute)
        ? 'image/webp'
        : 'image/jpeg';
    const size = /\/600x600bb\./i.test(absolute)
      ? '600x600'
      : /ab67616d0000b273/i.test(absolute)
        ? '640x640'
        : /ab67616d00001e02/i.test(absolute)
          ? '300x300'
          : /ab67616d00004851/i.test(absolute)
            ? '64x64'
            : '';
    return [size ? { src: absolute, sizes: size, type } : { src: absolute, type }];
  }

  private updateMediaSession(track: Track): void {
    if (!('mediaSession' in navigator)) return;
    try {
      const artwork = this.buildMediaSessionArtwork(track.coverUrl);
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album,
        artwork,
      });
    } catch {
      // ignore
    }
  }

  public bindMediaSessionHandlers(handlers: {
    onPlay: () => void;
    onPause: () => void;
    onPrev: () => void;
    onNext: () => void;
    onSeek: (sec: number) => void;
  }): void {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', handlers.onPlay);
      navigator.mediaSession.setActionHandler('pause', handlers.onPause);
      navigator.mediaSession.setActionHandler('previoustrack', handlers.onPrev);
      navigator.mediaSession.setActionHandler('nexttrack', handlers.onNext);
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          handlers.onSeek(details.seekTime);
        }
      });
    } catch {
      // ignore
    }
  }

  private emitTelemetryNow(upcomingOverride?: TransitionConfig | null): void {
    if (this.isDirectMode()) {
      const cur = this.directAudio.currentTime || 0;
      const dur =
        Number.isFinite(this.directAudio.duration) && this.directAudio.duration > 0
          ? this.directAudio.duration
          : this.directFallbackTrack?.duration || 0;
      const isPlaying =
        !this.directAudio.paused && !this.directAudio.ended && this.directAudio.readyState >= 2;
      this.callbacks.onTelemetry({
        currentTime: cur,
        duration: dur,
        isPlaying,
        isBuffering: this.isBuffering,
        activeDeck: 'A',
        isTransitioning: false,
        transitionHeld: false,
        transitionProgress: 0,
        activeRecipe: null,
        outgoingTrack: null,
        incomingTrack: null,
        upcomingTransition: null,
      });
      return;
    }

    const active = this.getActiveDeck();
    if (!active) return;
    const cur = active.audio.currentTime || 0;
    const decodedDur =
      Number.isFinite(active.audio.duration) && active.audio.duration > 0
        ? active.audio.duration
        : 0;
    const dur = decodedDur || active.loadedTrack?.duration || 0;
    const isTrulyPlaying =
      (!active.audio.paused && !active.audio.ended && active.audio.readyState >= 2) ||
      this.transitionInProgress ||
      this.transitionLaunching;

    const snap = this.getLiveTransitionSnapshot();
    this.callbacks.onTelemetry({
      currentTime: cur,
      duration: dur,
      isPlaying: isTrulyPlaying,
      isBuffering: this.isBuffering,
      activeDeck: this.activeDeckId,
      isTransitioning: this.transitionInProgress || this.transitionLaunching,
      transitionHeld: this.transitionHeld,
      transitionProgress: snap.progress,
      activeRecipe: this.activeRecipe,
      outgoingTrack: this.outgoingTransitionTrack,
      incomingTrack: this.incomingTransitionTrack,
      upcomingTransition: upcomingOverride ?? null,
    });
  }

  private startTelemetryLoop(): void {
    let lastSchedulerTick = 0;
    let lastStoreTick = 0;
    let prevIsPlaying = false;
    let prevIsTransitioning = false;
    let prevIsBuffering = false;

    const runSchedulerStep = (ts: number) => {
      // High-accuracy scheduler runs strictly at ~12.5 Hz (every 80ms) both in foreground (rAF)
      // AND in background tabs (unthrottled Web Worker heartbeat) so DJ crossfades, A-B Loop,
      // SponsorBlock auto-skip, and timers NEVER freeze when switching browser tabs!
      if (ts - lastSchedulerTick < 80) return;
      lastSchedulerTick = ts;

      if (this.auditionMode) return;

      if (this.isDirectMode()) {
        if (ts - lastStoreTick >= 250) {
          lastStoreTick = ts;
          this.emitTelemetryNow();
        }
        return;
      }

      const active = this.getActiveDeck();
      if (!active) return;

      const cur = active.audio.currentTime || 0;
      const decodedDur =
        Number.isFinite(active.audio.duration) && active.audio.duration > 0
          ? active.audio.duration
          : 0;
      const isTrulyPlaying =
        (!active.audio.paused && !active.audio.ended && active.audio.readyState >= 2) ||
        this.transitionInProgress;

      // Track song body peak RMS (15%..80%) so real-time fade-out sensor adapts to each track's mastering level
      let liveRms = 0;
      if (isTrulyPlaying && !this.transitionInProgress && decodedDur > 30) {
        liveRms = this.sampleDeckPreFaderRms(active);
        if (cur > decodedDur * 0.15 && cur < decodedDur * 0.80 && liveRms > active.peakRms) {
          active.peakRms = Math.min(0.65, liveRms);
        }
      }

      const nextCtx = this.callbacks.getNextContext();
      const activeTrackKey = active.loadedTrack?.id || active.loadedTrack?.streamId || null;
      if (activeTrackKey !== this.lastTrackedTrackKey) {
        this.lastTrackedTrackKey = activeTrackKey;
        this.skippedSponsorKeys.clear();
      }

      // 1. Seamless A-B Section Loop Trainer ([A -> B])
      const ab = nextCtx.abLoop;
      const abActive = Boolean(ab && ab.end !== null && ab.end > ab.start + 0.5);
      if (
        isTrulyPlaying &&
        !this.transitionInProgress &&
        !this.transitionLaunching &&
        ab &&
        ab.end !== null &&
        ab.end > ab.start + 0.5
      ) {
        if (cur >= ab.end - 0.06 && Date.now() - this.lastLoopSeekWallMs > 280) {
          this.lastLoopSeekWallMs = Date.now();
          this.seek(ab.start);
          return;
        }
      }

      // 2. SponsorBlock Non-Music / Intro / Skit Auto-Skip
      if (
        isTrulyPlaying &&
        !abActive &&
        !this.transitionInProgress &&
        !this.transitionLaunching &&
        nextCtx.sponsorBlockEnabled &&
        nextCtx.sponsorSegments &&
        nextCtx.sponsorSegments.length > 0 &&
        activeTrackKey
      ) {
        for (const seg of nextCtx.sponsorSegments) {
          if (cur >= seg.start && cur < seg.end - 0.65) {
            const skipKey = `${activeTrackKey}:${seg.start.toFixed(1)}-${seg.end.toFixed(1)}`;
            if (!this.skippedSponsorKeys.has(skipKey)) {
              this.skippedSponsorKeys.add(skipKey);
              const isOutroSegment = decodedDur > 25 && seg.end >= decodedDur - 3.5;
              if (isOutroSegment && nextCtx.nextTrack && nextCtx.mixMode && active.loadedTrack) {
                const incoming = this.getInactiveDeck();
                if (incoming) {
                  const outroCfg = this.resolveSafeTransition(
                    active.loadedTrack,
                    nextCtx.nextTrack,
                    nextCtx.transition
                  );
                  this.callbacks.onSponsorSkipped?.(seg);
                  void this.executeDeckTransition(
                    active,
                    incoming,
                    nextCtx.nextTrack,
                    outroCfg,
                    false
                  );
                  return;
                }
              }
              const targetSec =
                decodedDur > 0 ? Math.min(decodedDur - 0.4, seg.end + 0.05) : seg.end + 0.05;
              this.seek(targetSec);
              this.callbacks.onSponsorSkipped?.(seg);
              return;
            }
          }
        }
      }

      const effectiveTransition =
        !abActive && nextCtx.mixMode && nextCtx.nextTrack && active.loadedTrack
          ? this.resolveSafeTransition(active.loadedTrack, nextCtx.nextTrack, nextCtx.transition)
          : null;

      this.nearTransitionWindow = false;

      if (
        isTrulyPlaying &&
        !this.transitionInProgress &&
        !this.transitionLaunching &&
        nextCtx.nextTrack &&
        effectiveTransition &&
        cur > 1.5 &&
        decodedDur > effectiveTransition.overlapSeconds + 6
      ) {
        const triggerPoint = this.computeTriggerPoint(
          active.loadedTrack,
          nextCtx.nextTrack,
          decodedDur,
          effectiveTransition
        );
        const remainingToTrigger = triggerPoint - cur;
        const cueOut = this.getEffectiveCueOut(active.loadedTrack, decodedDur);
        const remainingToCueOut = cueOut - cur;

        if (remainingToTrigger <= 30 || cur >= decodedDur * 0.78) {
          this.nearTransitionWindow = true;
        }

        // Pre-load Deck B early (at 76% of song or 26s before trigger) so even early fade-out tracks are 100% ready!
        if (
          (remainingToCueOut <= 28 || remainingToTrigger <= 24 || (decodedDur > 55 && cur >= decodedDur * 0.76)) &&
          remainingToTrigger > -2
        ) {
          void this.prebufferIncomingTrack(nextCtx.nextTrack);
        }

        // Real-Time Musical Fade-Out Sensor (strictly in final 20% / last 28s so mid-song bridges are 100% protected):
        // If Track A genuinely fades below 24% (-12 dB) of its body peak for >= ~560ms, launch mix immediately
        // while warm musical tail is still audible — NEVER wait for dead silence!
        let liveFadeDetected = false;
        const fadeZoneStart = Math.max(decodedDur * 0.80, decodedDur - 28);
        if (decodedDur > 55 && cur >= fadeZoneStart) {
          const fadeFloor = Math.max(0.020, Math.min(0.052, (active.peakRms || 0.16) * 0.24));
          if (liveRms < fadeFloor) {
            active.lowRmsTicks += 1;
          } else if (liveRms > fadeFloor * 1.25) {
            active.lowRmsTicks = Math.max(0, active.lowRmsTicks - 2);
          }
          if (active.lowRmsTicks >= 7) {
            liveFadeDetected = true;
          }
        } else {
          active.lowRmsTicks = 0;
        }

        if ((remainingToTrigger <= 0.16 || liveFadeDetected) && !nextCtx.sleepEndOfTrack) {
          const incoming = this.getInactiveDeck();
          if (incoming) {
            const alreadyPrebuffered = incoming.loadedTrack?.id === nextCtx.nextTrack.id;
            if (
              !alreadyPrebuffered ||
              incoming.audio.readyState >= 3 ||
              remainingToCueOut <= 1.2 ||
              liveFadeDetected
            ) {
              active.lowRmsTicks = 0;
              void this.executeDeckTransition(
                active,
                incoming,
                nextCtx.nextTrack,
                effectiveTransition,
                false
              );
            }
          }
        }
      }

      const stateChanged =
        prevIsPlaying !== isTrulyPlaying ||
        prevIsTransitioning !== this.transitionInProgress ||
        prevIsBuffering !== this.isBuffering;

      if (stateChanged || ts - lastStoreTick >= 250) {
        lastStoreTick = ts;
        prevIsPlaying = isTrulyPlaying;
        prevIsTransitioning = this.transitionInProgress;
        prevIsBuffering = this.isBuffering;
        this.emitTelemetryNow(effectiveTransition);
      }
    };

    const rafLoop = (ts: number) => {
      this.rafId = requestAnimationFrame(rafLoop);
      runSchedulerStep(ts);
    };
    this.rafId = requestAnimationFrame(rafLoop);

    // Unthrottled background Web Worker heartbeat keeps scheduler alive at 10 Hz when tab is hidden
    try {
      if (typeof Worker !== 'undefined') {
        const blob = new Blob(['setInterval(function(){postMessage(0);},100);'], {
          type: 'application/javascript',
        });
        this.bgHeartbeatUrl = URL.createObjectURL(blob);
        this.bgHeartbeatWorker = new Worker(this.bgHeartbeatUrl);
        this.bgHeartbeatWorker.onmessage = () => {
          if (typeof document !== 'undefined' && document.hidden) {
            runSchedulerStep(performance.now());
          }
        };
      }
    } catch {
      // Fallback if Worker CSP restricted
    }
  }

  public destroy(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.bgHeartbeatWorker) {
      this.bgHeartbeatWorker.terminate();
      this.bgHeartbeatWorker = null;
    }
    if (this.bgHeartbeatUrl) {
      URL.revokeObjectURL(this.bgHeartbeatUrl);
      this.bgHeartbeatUrl = null;
    }
    try {
      this.spatialPanLfo?.stop();
      this.spatialShadowLfo?.stop();
    } catch {
      // ignore
    }
    this.clearMicroTimers();
    this.cancelInFlightTransition();
    this.directAudio.pause();
    this.deckA?.audio.pause();
    this.deckB?.audio.pause();
    void this.ctx?.close();
  }
}
