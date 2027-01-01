import type {
  AutoEqHeadphoneId,
  DelayCharacterPreset,
  DiscordPresenceStatus,
  EqPresetName,
  ReverbSpacePreset,
} from '@auramix/shared';
import {
  AudioLines,
  CloudRain,
  Coffee,
  Disc3,
  Headphones,
  MicOff,
  Radio,
  RefreshCw,
  Sliders,
  Sparkles,
  Timer,
  Volume2,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { AUTOEQ_HEADPHONE_CURVES } from '../audio/DualDeckAudioEngine';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { EQ_PRESETS, useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';
import { formatDuration } from './CamelotPill';

const FREQ_LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'] as const;

/** Sleek Studio Noir Switch matching Images 2, 3, 4, 5 */
const StudioToggle: React.FC<{
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  testId?: string;
}> = ({ checked, disabled = false, onChange, testId }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    data-testid={testId}
    onClick={() => {
      if (!disabled) onChange(!checked);
    }}
    className={`w-12 h-6 rounded-full transition-colors duration-200 relative shrink-0 border ${
      checked ? 'bg-white border-white' : 'bg-[#18181C] border-white/30'
    } ${disabled ? 'opacity-45 cursor-not-allowed' : ''}`}
  >
    <span
      className={`absolute left-0.5 top-0.5 w-4.5 h-4.5 rounded-full transition-transform duration-200 ${
        checked ? 'translate-x-6 bg-[#0E0E12]' : 'translate-x-0 bg-white'
      }`}
    />
  </button>
);

/** SimpMusic-inspired Thick White Pill Bar + Crisp Vertical Bar Thumb Slider (Images 2, 3, 4, 5) */
const StudioPillSlider: React.FC<{
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  readout: string;
  minLabel?: string;
  maxLabel?: string;
  onChange: (val: number) => void;
}> = ({ value, min, max, step = 0.01, disabled = false, readout, minLabel, maxLabel, onChange }) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const pct = Math.max(0, Math.min(100, ((value - min) / Math.max(0.0001, max - min)) * 100));

  const updateFromClientX = (clientX: number) => {
    if (disabled || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Number(Math.max(min, Math.min(max, snapped)).toFixed(4)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    updateFromClientX(e.clientX);
  };

  return (
    <div className={disabled ? 'opacity-45 pointer-events-none' : ''}>
      <div className="flex items-center gap-4">
        <div
          ref={trackRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          className="relative flex-1 h-7 flex items-center cursor-ew-resize select-none touch-none"
        >
          {/* Left White Active Pill */}
          <div
            style={{ width: `calc(${pct}% - 5px)` }}
            className="h-2.5 rounded-full bg-white shrink-0 transition-[width] duration-75"
          />
          {/* Crisp Vertical White Bar Thumb */}
          <span
            style={{ left: `${pct}%` }}
            className="absolute -translate-x-1/2 w-[3px] h-6 rounded-full bg-white shadow-[0_0_10px_rgba(255,255,255,0.7)]"
          />
          {/* Right Matte Dark Unfilled Track + End Dot */}
          <div
            style={{ width: `calc(${100 - pct}% - 5px)` }}
            className="ml-auto h-2.5 rounded-full bg-[#3A3A40] relative flex items-center justify-end pr-1.5"
          >
            <span className="w-1 h-1 rounded-full bg-white/75" />
          </div>
        </div>

        <span className="w-14 text-right text-xs font-mono-dsp text-zinc-300 shrink-0">
          {readout}
        </span>
      </div>

      {(minLabel || maxLabel) && (
        <div className="flex items-center justify-between pr-18 text-[11px] text-zinc-400 mt-0.5">
          <span>{minLabel}</span>
          <span>{maxLabel}</span>
        </div>
      )}
    </div>
  );
};

export const DspVibePopover: React.FC = () => {
  const {
    dspPopoverOpen,
    setDspPopoverOpen,
    dsp,
    updateDsp,
    setEqPreset,
    setEqBand,
    setAmbientLevel,
    currentTrack,
    incomingTrack,
    isPlaying,
    isTransitioning,
    currentTime,
    duration,
    discordRpcEnabled,
    setDiscordRpcEnabled,
    discordClientId,
    setDiscordClientId,
    discordStatus,
    setDiscordStatus,
    showToast,
    language,
  } = useAuraStore(
    useShallow((s) => ({
      dspPopoverOpen: s.dspPopoverOpen,
      setDspPopoverOpen: s.setDspPopoverOpen,
      dsp: s.dsp,
      updateDsp: s.updateDsp,
      setEqPreset: s.setEqPreset,
      setEqBand: s.setEqBand,
      setAmbientLevel: s.setAmbientLevel,
      currentTrack: s.currentTrack,
      incomingTrack: s.incomingTrack,
      isPlaying: s.isPlaying,
      isTransitioning: s.isTransitioning,
      currentTime: s.currentTime,
      duration: s.duration,
      discordRpcEnabled: s.discordRpcEnabled,
      setDiscordRpcEnabled: s.setDiscordRpcEnabled,
      discordClientId: s.discordClientId,
      setDiscordClientId: s.setDiscordClientId,
      discordStatus: s.discordStatus,
      setDiscordStatus: s.setDiscordStatus,
      showToast: s.showToast,
      language: s.language,
    }))
  );

  const [activeTab, setActiveTab] = useState<'fx' | 'discord'>('fx');
  const [draggingBandIdx, setDraggingBandIdx] = useState<number | null>(null);
  const [reconnectingRpc, setReconnectingRpc] = useState(false);
  const eqSvgRef = useRef<SVGSVGElement>(null);
  const eqSpectrumBarRefs = useRef<Array<SVGRectElement | null>>([]);

  useEffect(() => {
    if (!dspPopoverOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDspPopoverOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [dspPopoverOpen, setDspPopoverOpen]);

  // Zero-React-rerender 30fps post-DSP 10-band spectrum visualizer behind the EQ curve
  useEffect(() => {
    if (!dspPopoverOpen || activeTab !== 'fx') return;
    let raf = 0;
    let lastTs = 0;
    const baseBottom = 164 - 20;
    const maxBarH = 164 - 40;

    const tick = (ts: number) => {
      raf = requestAnimationFrame(tick);
      if (ts - lastTs < 33) return;
      lastTs = ts;
      const eng = getGlobalAudioEngine();
      if (!eng) return;
      const levels = eng.getTenBandSpectrum();
      for (let i = 0; i < 10; i++) {
        const rect = eqSpectrumBarRefs.current[i];
        if (!rect) continue;
        const lv = Math.max(0, Math.min(1, levels[i] ?? 0));
        const h = Math.max(2, lv * maxBarH * 0.92);
        rect.setAttribute('y', (baseBottom - h).toFixed(1));
        rect.setAttribute('height', h.toFixed(1));
        rect.setAttribute('opacity', (0.12 + lv * 0.34).toFixed(2));
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dspPopoverOpen, activeTab]);

  if (!dspPopoverOpen) return null;

  const presets = Object.keys(EQ_PRESETS) as EqPresetName[];
  const autoEqList = Object.entries(AUTOEQ_HEADPHONE_CURVES) as Array<
    [AutoEqHeadphoneId, { name: string; gains: readonly number[] }]
  >;

  const eqEnabled = dsp.eqEnabled !== false;
  const preampDb = dsp.preampDb ?? 0;
  const autoEqProfile = dsp.autoEqProfile ?? 'none';
  const reverbEnabled = Boolean(dsp.reverbEnabled);
  const reverbPreset: ReverbSpacePreset = dsp.reverbPreset ?? 'hall';
  const reverbMix = dsp.reverbMix ?? 0.35;
  const delayEnabled = Boolean(dsp.delayEnabled);
  const delayPreset: DelayCharacterPreset = dsp.delayPreset ?? 'quarter';
  const delayTimeMs = dsp.delayTimeMs ?? 400;
  const delayFeedback = dsp.delayFeedback ?? 0.45;
  const delayMix = dsp.delayMix ?? 0.23;
  const dir8D = dsp.spatial8DDirection ?? 'ltr';
  const period8D = dsp.spatial8DPeriodSec ?? 10;
  const chorusEnabled = Boolean(dsp.chorusEnabled);
  const chorusMix = dsp.chorusMix ?? 0.4;
  const flangerEnabled = Boolean(dsp.flangerEnabled);
  const flangerMix = dsp.flangerMix ?? 0.35;
  const crossfeedEnabled = Boolean(dsp.crossfeedEnabled);
  const crossfeedMix = dsp.crossfeedMix ?? 0.5;

  const VIBE_PRESETS: Array<{
    id: string;
    label: string;
    patch: Partial<typeof dsp>;
  }> = [
    {
      id: 'dry',
      label: tx(language, 'Studio khô', 'Studio Dry'),
      patch: {
        reverbEnabled: false,
        delayEnabled: false,
        spatial8D: false,
        chorusEnabled: false,
        flangerEnabled: false,
        crossfeedEnabled: false,
        slowedReverb: false,
        nightcore: false,
      },
    },
    {
      id: 'dreamy',
      label: tx(language, 'Mơ màng', 'Dreamy Hall'),
      patch: {
        reverbEnabled: true,
        reverbPreset: 'hall',
        reverbMix: 0.42,
        delayEnabled: true,
        delayPreset: 'quarter',
        delayTimeMs: 400,
        delayFeedback: 0.4,
        delayMix: 0.18,
        chorusEnabled: true,
        chorusMix: 0.4,
        flangerEnabled: false,
        crossfeedEnabled: false,
        spatial8D: false,
        slowedReverb: false,
        nightcore: false,
      },
    },
    {
      id: 'orbit',
      label: tx(language, 'Vũ trụ 8D', '8D Orbit'),
      patch: {
        spatial8D: true,
        reverbEnabled: true,
        reverbPreset: 'plate',
        reverbMix: 0.22,
        delayEnabled: false,
        chorusEnabled: false,
        flangerEnabled: false,
        crossfeedEnabled: false,
        slowedReverb: false,
        nightcore: false,
      },
    },
    {
      id: 'lofi',
      label: tx(language, 'Lo-fi chill', 'Lo-fi Chill'),
      patch: {
        slowedReverb: true,
        reverbEnabled: true,
        reverbPreset: 'room',
        reverbMix: 0.28,
        delayEnabled: true,
        delayPreset: 'slapback',
        delayTimeMs: 115,
        delayFeedback: 0.18,
        delayMix: 0.2,
        crossfeedEnabled: true,
        crossfeedMix: 0.6,
        chorusEnabled: false,
        flangerEnabled: false,
        spatial8D: false,
        nightcore: false,
      },
    },
    {
      id: 'wide',
      label: tx(language, 'Sân khấu rộng', 'Concert Wide'),
      patch: {
        crossfeedEnabled: true,
        crossfeedMix: 0.7,
        reverbEnabled: true,
        reverbPreset: 'cathedral',
        reverbMix: 0.18,
        chorusEnabled: true,
        chorusMix: 0.25,
        flangerEnabled: false,
        delayEnabled: false,
        spatial8D: false,
        slowedReverb: false,
        nightcore: false,
      },
    },
    {
      id: 'flange',
      label: tx(language, 'Retro Flange', 'Retro Flange'),
      patch: {
        flangerEnabled: true,
        flangerMix: 0.4,
        chorusEnabled: false,
        reverbEnabled: true,
        reverbPreset: 'plate',
        reverbMix: 0.2,
        delayEnabled: false,
        crossfeedEnabled: false,
        spatial8D: false,
        slowedReverb: false,
        nightcore: false,
      },
    },
  ];

  // Interactive 10-band SVG Curve geometry (width 640, height 164, paddingX 36, paddingY 20)
  const W = 640;
  const H = 164;
  const padX = 36;
  const padY = 20;
  const usableW = W - padX * 2;
  const usableH = H - padY * 2;

  const autoEqOffsets =
    AUTOEQ_HEADPHONE_CURVES[autoEqProfile]?.gains ?? AUTOEQ_HEADPHONE_CURVES.none.gains;

  const points = FREQ_LABELS.map((_, idx) => {
    const val = Math.max(-12, Math.min(12, dsp.eqBands[idx] ?? 0));
    const totalVal = Math.max(-15, Math.min(15, val + (autoEqOffsets[idx] ?? 0)));
    const clampedTotal = Math.max(-12, Math.min(12, totalVal));
    const x = padX + (idx / 9) * usableW;
    const y = padY + ((12 - val) / 24) * usableH;
    const totalY = padY + ((12 - clampedTotal) / 24) * usableH;
    return { x, y, val, totalVal, totalY };
  });

  const polylineD = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(' ');
  const compositePolylineD = points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)},${pt.totalY.toFixed(1)}`)
    .join(' ');
  const areaD = `${polylineD} L ${points[9]!.x.toFixed(1)},${H - padY} L ${points[0]!.x.toFixed(1)},${H - padY} Z`;

  const resolveNearestBandFromClientX = (clientX: number): number => {
    if (!eqSvgRef.current) return 0;
    const rect = eqSvgRef.current.getBoundingClientRect();
    const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * W;
    const idx = Math.round(((relX - padX) / usableW) * 9);
    return Math.max(0, Math.min(9, idx));
  };

  const updateEqFromPointer = (bandIdx: number, clientY: number) => {
    if (!eqSvgRef.current) return;
    const rect = eqSvgRef.current.getBoundingClientRect();
    const relY = ((clientY - rect.top) / Math.max(1, rect.height)) * H;
    const clampedY = Math.max(padY, Math.min(H - padY, relY));
    const db = 12 - ((clampedY - padY) / usableH) * 24;
    setEqBand(bandIdx, Math.round(db * 2) / 2);
  };

  const applyDelayCharacter = (preset: DelayCharacterPreset) => {
    if (preset === 'slapback') {
      updateDsp({ delayEnabled: true, delayPreset: 'slapback', delayTimeMs: 115, delayFeedback: 0.18, delayMix: 0.2 });
    } else if (preset === 'quarter') {
      updateDsp({ delayEnabled: true, delayPreset: 'quarter', delayTimeMs: 400, delayFeedback: 0.45, delayMix: 0.23 });
    } else {
      updateDsp({ delayEnabled: true, delayPreset: 'dub', delayTimeMs: 380, delayFeedback: 0.58, delayMix: 0.28 });
    }
  };

  const handleReconnectDiscord = async () => {
    setReconnectingRpc(true);
    try {
      const resp = await fetch('/api/discord/reconnect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: discordClientId.trim() || undefined }),
      });
      if (resp.ok) {
        const st = (await resp.json()) as DiscordPresenceStatus;
        setDiscordStatus(st);
        showToast(st.statusMessage);
      }
    } catch {
      showToast('Could not reach local Discord RPC bridge');
    } finally {
      setReconnectingRpc(false);
    }
  };

  const effDur = Math.max(1, duration || currentTrack?.duration || 1);
  const rpcPct = Math.min(100, Math.max(0, (currentTime / effDur) * 100));

  return (
    <div
      data-testid="studio-fx-modal"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5 select-none"
      onClick={() => setDspPopoverOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-[min(780px,calc(100vw-16px))] max-h-[90dvh] bg-[#0E0E12] border border-white/10 rounded-3xl shadow-[0_32px_90px_-12px_rgba(0,0,0,0.95)] flex flex-col overflow-hidden"
      >
        {/* Top Studio Bar */}
        <div className="px-4 sm:px-5 py-4 border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/[0.07] border border-white/10 flex items-center justify-center shrink-0">
              <Sliders className="w-4.5 h-4.5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-white leading-tight truncate">
                {tx(
                  language,
                  'Bàn Hiệu Ứng DSP, 8D Spatial & Discord Rich Presence',
                  'Playback FX, 8D Spatial & Discord Rich Presence'
                )}
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                {tx(
                  language,
                  'EQ 10 dải, AutoEq tai nghe, âm thanh xoay 8D, Reverb 4 không gian, Delay & Discord IPC',
                  'Studio 10-band curve, AutoEq, 8D head-shadow rotation, 4-space Reverb, Delay & Discord IPC'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex p-1 rounded-xl bg-[#18181E] border border-white/[0.07]">
              <button
                type="button"
                data-testid="fx-tab-audio"
                onClick={() => setActiveTab('fx')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                  activeTab === 'fx' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {tx(language, 'Âm thanh & 8D', 'Playback & 8D FX')}
              </button>
              <button
                type="button"
                data-testid="fx-tab-discord"
                onClick={() => setActiveTab('discord')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                  activeTab === 'discord' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    discordStatus?.connected
                      ? 'bg-emerald-500'
                      : discordRpcEnabled
                        ? 'bg-indigo-400'
                        : 'bg-zinc-500'
                  }`}
                />
                <span>Discord RPC</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setDspPopoverOpen(false)}
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.14] flex items-center justify-center text-zinc-300 hover:text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeTab === 'fx' ? (
            <>
              <div className="text-[11px] font-mono-dsp uppercase tracking-widest text-zinc-400">
                PLAYBACK
              </div>

              {/* Quick Vibe Presets */}
              <section className="space-y-2" data-testid="fx-vibe-presets">
                <div className="text-xs text-zinc-400">
                  {tx(language, 'Vibe nhanh — áp dụng nhiều hiệu ứng cùng lúc', 'Quick vibes — apply several effects at once')}
                </div>
                <div className="flex flex-wrap gap-2">
                  {VIBE_PRESETS.map((vibe) => (
                    <button
                      key={vibe.id}
                      type="button"
                      data-testid={`vibe-preset-${vibe.id}`}
                      onClick={() => {
                        updateDsp(vibe.patch);
                        showToast(
                          tx(
                            language,
                            `Đã áp dụng vibe "${vibe.label}"`,
                            `Applied vibe "${vibe.label}"`
                          )
                        );
                      }}
                      className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/[0.06] hover:bg-white text-zinc-200 hover:text-black border border-white/10 hover:border-white transition inline-flex items-center gap-1.5"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{vibe.label}</span>
                    </button>
                  ))}
                </div>
              </section>

              {/* 1. EQUALIZER CARD (Image 5 10-Band Connected Curve + AutoEq + Preamp) */}
              <section className="space-y-3" data-testid="fx-card-equalizer">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <AudioLines className="w-5 h-5 text-zinc-200 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-white">Equalizer</div>
                      <div className="text-xs text-zinc-400">
                        {tx(
                          language,
                          'Tinh chỉnh sắc thái âm thanh với đường cong 10 dải tần',
                          'Shape the sound with a ten-band curve'
                        )}
                      </div>
                    </div>
                  </div>
                  <StudioToggle
                    checked={eqEnabled}
                    onChange={(v) => updateDsp({ eqEnabled: v })}
                    testId="toggle-eq-btn"
                  />
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-[#19191D] border border-white/[0.06] space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="flex items-center gap-3">
                      <span className="text-zinc-400 w-14 shrink-0">
                        {tx(language, 'Cấu hình', 'Presets')}
                      </span>
                      <select
                        data-testid="eq-preset-select"
                        value={dsp.eqPreset}
                        disabled={!eqEnabled}
                        onChange={(e) => setEqPreset(e.target.value as EqPresetName)}
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[#24242A] border border-white/10 text-white font-semibold outline-none"
                      >
                        {presets.map((p) => (
                          <option key={p} value={p} className="bg-[#19191D]">
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="text-zinc-400 w-14 shrink-0">AutoEq</span>
                      <select
                        data-testid="eq-autoeq-select"
                        value={autoEqProfile}
                        disabled={!eqEnabled}
                        onChange={(e) =>
                          updateDsp({
                            eqEnabled: true,
                            autoEqProfile: e.target.value as AutoEqHeadphoneId,
                          })
                        }
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[#24242A] border border-white/10 text-white font-semibold outline-none"
                      >
                        {autoEqList.map(([id, meta]) => (
                          <option key={id} value={id} className="bg-[#19191D]">
                            {id === 'none'
                              ? tx(language, 'Chọn tai nghe (Tắt)', meta.name)
                              : meta.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <div className="text-xs text-zinc-400 mb-1">Preamp</div>
                    <StudioPillSlider
                      value={preampDb}
                      min={-12}
                      max={12}
                      step={0.5}
                      disabled={!eqEnabled}
                      readout={`${preampDb > 0 ? '+' : ''}${preampDb.toFixed(1).replace(/\.0$/, '')} dB`}
                      onChange={(val) => updateDsp({ eqEnabled: true, preampDb: val })}
                    />
                  </div>

                  {/* Interactive 10-Band Connected Curve SVG + Real-Time Spectrum Backdrop */}
                  <div className={!eqEnabled ? 'opacity-40 pointer-events-none' : ''}>
                    <svg
                      ref={eqSvgRef}
                      data-testid="eq-10band-svg"
                      viewBox={`0 0 ${W} ${H}`}
                      onPointerDown={(e) => {
                        if (!eqEnabled) return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        const idx = resolveNearestBandFromClientX(e.clientX);
                        setDraggingBandIdx(idx);
                        updateEqFromPointer(idx, e.clientY);
                      }}
                      onPointerMove={(e) => {
                        if (draggingBandIdx !== null) {
                          updateEqFromPointer(draggingBandIdx, e.clientY);
                        }
                      }}
                      onPointerUp={(e) => {
                        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                          e.currentTarget.releasePointerCapture(e.pointerId);
                        }
                        setDraggingBandIdx(null);
                      }}
                      onPointerCancel={() => setDraggingBandIdx(null)}
                      onLostPointerCapture={() => setDraggingBandIdx(null)}
                      onDoubleClick={(e) => {
                        if (!eqEnabled) return;
                        const idx = resolveNearestBandFromClientX(e.clientX);
                        setEqBand(idx, 0);
                      }}
                      className="w-full h-40 overflow-visible select-none touch-none cursor-ns-resize"
                    >
                      <defs>
                        <linearGradient id="eqAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
                          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.02" />
                        </linearGradient>
                        <linearGradient id="eqSpecBarGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.85" />
                          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.18" />
                        </linearGradient>
                      </defs>

                      <text x="0" y={padY + 4} fill="#9CA3AF" fontSize="10">
                        +12dB
                      </text>
                      <text x="2" y={H / 2 + 3} fill="#71717A" fontSize="9.5">
                        0dB
                      </text>
                      <text x="0" y={H - padY + 3} fill="#9CA3AF" fontSize="10">
                        -12dB
                      </text>

                      {/* Live Post-DSP Spectrum Pillars + Vertical Band Guides */}
                      {points.map((pt, idx) => (
                        <g key={FREQ_LABELS[idx]}>
                          <rect
                            ref={(el) => {
                              eqSpectrumBarRefs.current[idx] = el;
                            }}
                            x={pt.x - 11}
                            y={H - padY - 2}
                            width="22"
                            height="2"
                            rx="4"
                            fill="url(#eqSpecBarGrad)"
                            opacity="0.12"
                            className="pointer-events-none"
                          />
                          <line
                            x1={pt.x}
                            y1={padY}
                            x2={pt.x}
                            y2={H - padY}
                            stroke={
                              draggingBandIdx === idx
                                ? 'rgba(255,255,255,0.35)'
                                : 'rgba(255,255,255,0.09)'
                            }
                            strokeWidth={draggingBandIdx === idx ? '1.5' : '1'}
                          />
                          <text
                            x={pt.x}
                            y={H - 2}
                            textAnchor="middle"
                            fill={draggingBandIdx === idx ? '#FFFFFF' : '#A1A1AA'}
                            fontWeight={draggingBandIdx === idx ? '700' : '400'}
                            fontSize="10.5"
                          >
                            {FREQ_LABELS[idx]}
                          </text>
                        </g>
                      ))}

                      {/* 0 dB Center Line */}
                      <line
                        x1={padX}
                        y1={H / 2}
                        x2={W - padX}
                        y2={H / 2}
                        stroke="rgba(255,255,255,0.14)"
                        strokeDasharray="3 3"
                      />

                      {/* AutoEq Composite Target Curve (visible when a headphone profile is active) */}
                      {autoEqProfile !== 'none' && (
                        <path
                          d={compositePolylineD}
                          fill="none"
                          stroke="#38BDF8"
                          strokeWidth="1.6"
                          strokeDasharray="4 3"
                          opacity="0.82"
                        />
                      )}

                      {/* Filled Area + Connected White Curve */}
                      <path d={areaD} fill="url(#eqAreaGrad)" />
                      <path
                        d={polylineD}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2.3"
                        strokeLinejoin="round"
                      />

                      {/* 10 Draggable White Nodes + Live dB Readout Labels */}
                      {points.map((pt, idx) => {
                        const isDragging = draggingBandIdx === idx;
                        const showLabel = isDragging || Math.abs(pt.val) >= 0.5;
                        const labelY = pt.y < padY + 18 ? pt.y + 18 : pt.y - 10;
                        return (
                          <g key={`node-${idx}`} className="pointer-events-none">
                            {isDragging && (
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r="11"
                                fill="rgba(255,255,255,0.18)"
                              />
                            )}
                            <circle
                              data-testid={`eq-band-dot-${idx}`}
                              cx={pt.x}
                              cy={pt.y}
                              r={isDragging ? '6.8' : '5.5'}
                              fill="#FFFFFF"
                            />
                            {showLabel && (
                              <text
                                x={pt.x}
                                y={labelY}
                                textAnchor="middle"
                                fill={isDragging ? '#38BDF8' : '#E4E4E7'}
                                fontSize={isDragging ? '10.5' : '9'}
                                fontWeight="700"
                              >
                                {pt.val > 0 ? `+${pt.val.toFixed(1).replace(/\.0$/, '')}` : pt.val.toFixed(1).replace(/\.0$/, '')}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-500">
                      {tx(
                        language,
                        'Kéo thả cột tần số để chỉnh (-12dB..+12dB) • Nhấp đúp cột để về 0dB',
                        'Drag any frequency column (-12dB..+12dB) • Double-click band to zero'
                      )}
                    </span>
                    <button
                      type="button"
                      data-testid="eq-reset-btn"
                      onClick={() => {
                        setEqPreset('Flat');
                        updateDsp({ eqEnabled: true, preampDb: 0, autoEqProfile: 'none' });
                      }}
                      className="px-4 py-1.5 rounded-full border border-white/15 hover:bg-white/10 text-xs font-semibold text-white shrink-0 transition"
                    >
                      {tx(language, 'Đặt lại', 'Reset')}
                    </button>
                  </div>
                </div>
              </section>

              {/* 2. 8D AUDIO CARD (Image 2: Left -> Right | Right -> Left + 3s..30s Time per revolution) */}
              <section className="space-y-3 pt-2 border-t border-white/[0.06]" data-testid="fx-card-8d">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Headphones className="w-5 h-5 text-zinc-200 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-white">8D Audio</div>
                      <div className="text-xs text-zinc-400">
                        {tx(
                          language,
                          'Âm thanh vòm xoay quanh đầu (hoạt động cả khi chạy nền). Nghe hay nhất với tai nghe.',
                          'Rotating stereo sound (stays active in background). Best with headphones.'
                        )}
                      </div>
                    </div>
                  </div>
                  <StudioToggle
                    checked={dsp.spatial8D}
                    onChange={(v) => updateDsp({ spatial8D: v })}
                    testId="toggle-8d-btn"
                  />
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-[#19191D] border border-white/[0.06] space-y-3.5">
                  <div>
                    <div className="text-xs text-zinc-400 mb-2">
                      {tx(language, 'Hướng xoay âm thanh', 'Rotation direction')}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => updateDsp({ spatial8D: true, spatial8DDirection: 'ltr' })}
                        className={`px-4 py-1.5 rounded-full text-xs font-bold border transition ${
                          dir8D === 'ltr'
                            ? 'bg-white text-black border-white'
                            : 'bg-transparent border-white/15 text-zinc-300 hover:text-white'
                        }`}
                      >
                        {tx(language, 'Trái → Phải', 'Left → Right')}
                      </button>
                      <button
                        type="button"
                        onClick={() => updateDsp({ spatial8D: true, spatial8DDirection: 'rtl' })}
                        className={`px-4 py-1.5 rounded-full text-xs font-bold border transition ${
                          dir8D === 'rtl'
                            ? 'bg-white text-black border-white'
                            : 'bg-transparent border-white/15 text-zinc-300 hover:text-white'
                        }`}
                      >
                        {tx(language, 'Phải → Trái', 'Right → Left')}
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="text-xs text-zinc-400 mb-1">
                      {tx(language, 'Thời gian mỗi vòng xoay', 'Time per revolution')}
                    </div>
                    <StudioPillSlider
                      value={period8D}
                      min={3}
                      max={30}
                      step={1}
                      readout={`${Math.round(period8D)} s`}
                      minLabel="3 s"
                      maxLabel="30 s"
                      onChange={(val) => updateDsp({ spatial8D: true, spatial8DPeriodSec: val })}
                    />
                  </div>
                </div>
              </section>

              {/* 2b. CHORUS CARD */}
              <section className="space-y-3 pt-2 border-t border-white/[0.06]" data-testid="fx-card-chorus">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <AudioLines className="w-5 h-5 text-zinc-200 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-white flex items-center gap-2">
                        <span>Chorus</span>
                        {chorusEnabled && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/25 text-[10px] font-mono-dsp text-emerald-300 uppercase">
                            {Math.round(chorusMix * 100)}%
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-400">
                        {tx(
                          language,
                          'Làm dày và mở rộng giọng hát bằng hai dải delay điều chế lệch pha',
                          'Thicken vocals with two detuned, modulated stereo delay lines'
                        )}
                      </div>
                    </div>
                  </div>
                  <StudioToggle
                    checked={chorusEnabled}
                    onChange={(v) =>
                      updateDsp({
                        chorusEnabled: v,
                        ...(v && chorusMix <= 0.01 ? { chorusMix: 0.4 } : {}),
                      })
                    }
                    testId="toggle-chorus-btn"
                  />
                </div>
                <div className="p-4 sm:p-5 rounded-2xl bg-[#19191D] border border-white/[0.06]">
                  <div className="text-xs text-zinc-400 mb-1">
                    {tx(language, 'Độ sâu (Mix)', 'Depth (Mix)')}
                  </div>
                  <StudioPillSlider
                    value={Math.round(chorusMix * 100)}
                    min={0}
                    max={100}
                    step={1}
                    readout={`${Math.round(chorusMix * 100)} %`}
                    onChange={(pct) =>
                      updateDsp({ chorusEnabled: pct > 0, chorusMix: pct / 100 })
                    }
                  />
                </div>
              </section>

              {/* 2c. FLANGER CARD */}
              <section className="space-y-3 pt-2 border-t border-white/[0.06]" data-testid="fx-card-flanger">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Waves className="w-5 h-5 text-zinc-200 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-white flex items-center gap-2">
                        <span>Flanger</span>
                        {flangerEnabled && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/25 text-[10px] font-mono-dsp text-emerald-300 uppercase">
                            {Math.round(flangerMix * 100)}%
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-400">
                        {tx(
                          language,
                          'Hiệu ứng quét kim loại kinh điển với vòng phản hồi ngắn',
                          'Classic jet-plane sweep with a short feedback comb'
                        )}
                      </div>
                    </div>
                  </div>
                  <StudioToggle
                    checked={flangerEnabled}
                    onChange={(v) =>
                      updateDsp({
                        flangerEnabled: v,
                        ...(v && flangerMix <= 0.01 ? { flangerMix: 0.35 } : {}),
                      })
                    }
                    testId="toggle-flanger-btn"
                  />
                </div>
                <div className="p-4 sm:p-5 rounded-2xl bg-[#19191D] border border-white/[0.06]">
                  <div className="text-xs text-zinc-400 mb-1">
                    {tx(language, 'Độ sâu (Mix)', 'Depth (Mix)')}
                  </div>
                  <StudioPillSlider
                    value={Math.round(flangerMix * 100)}
                    min={0}
                    max={100}
                    step={1}
                    readout={`${Math.round(flangerMix * 100)} %`}
                    onChange={(pct) =>
                      updateDsp({ flangerEnabled: pct > 0, flangerMix: pct / 100 })
                    }
                  />
                </div>
              </section>

              {/* 2d. CROSSFEED CARD */}
              <section className="space-y-3 pt-2 border-t border-white/[0.06]" data-testid="fx-card-crossfeed">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Headphones className="w-5 h-5 text-zinc-200 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-white flex items-center gap-2">
                        <span>Crossfeed</span>
                        {crossfeedEnabled && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/25 text-[10px] font-mono-dsp text-emerald-300 uppercase">
                            {Math.round(crossfeedMix * 100)}%
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-400">
                        {tx(
                          language,
                          'Trộn nhẹ kênh trái/phải như loa thật — đỡ mệt tai khi nghe tai nghe lâu',
                          'Blend left/right like real speakers — less listening fatigue on headphones'
                        )}
                      </div>
                    </div>
                  </div>
                  <StudioToggle
                    checked={crossfeedEnabled}
                    onChange={(v) =>
                      updateDsp({
                        crossfeedEnabled: v,
                        ...(v && crossfeedMix <= 0.01 ? { crossfeedMix: 0.5 } : {}),
                      })
                    }
                    testId="toggle-crossfeed-btn"
                  />
                </div>
                <div className="p-4 sm:p-5 rounded-2xl bg-[#19191D] border border-white/[0.06]">
                  <div className="text-xs text-zinc-400 mb-1">
                    {tx(language, 'Mức trộn chéo', 'Crossfeed amount')}
                  </div>
                  <StudioPillSlider
                    value={Math.round(crossfeedMix * 100)}
                    min={0}
                    max={100}
                    step={1}
                    readout={`${Math.round(crossfeedMix * 100)} %`}
                    onChange={(pct) =>
                      updateDsp({ crossfeedEnabled: pct > 0, crossfeedMix: pct / 100 })
                    }
                  />
                </div>
              </section>

              {/* 3. REVERB CARD (Image 3: Room | Hall | Plate | Cathedral + Mix %) */}
              <section className="space-y-3 pt-2 border-t border-white/[0.06]" data-testid="fx-card-reverb">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Radio className="w-5 h-5 text-zinc-200 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-white flex items-center gap-2">
                        <span>Reverb</span>
                        {reverbEnabled && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/25 text-[10px] font-mono-dsp text-emerald-300 uppercase">
                            {reverbPreset} • {Math.round(reverbMix * 100)}%
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-400">
                        {tx(
                          language,
                          'Tái tạo không gian âm học Phòng thu, Thính phòng, Plate hoặc Nhà thờ lớn',
                          'Place the music in a room, hall, plate or cathedral'
                        )}
                      </div>
                    </div>
                  </div>
                  <StudioToggle
                    checked={reverbEnabled}
                    onChange={(v) =>
                      updateDsp({
                        reverbEnabled: v,
                        ...(v && reverbMix <= 0.01 ? { reverbMix: 0.36 } : {}),
                      })
                    }
                    testId="toggle-reverb-btn"
                  />
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-[#19191D] border border-white/[0.06] space-y-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'room', label: 'Room', decay: '0.86s' },
                        { id: 'hall', label: 'Hall', decay: '2.25s' },
                        { id: 'plate', label: 'Plate', decay: '1.72s' },
                        { id: 'cathedral', label: 'Cathedral', decay: '3.85s' },
                      ] as Array<{ id: ReverbSpacePreset; label: string; decay: string }>
                    ).map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        data-testid={`reverb-space-${sp.id}`}
                        onClick={() =>
                          updateDsp({
                            reverbEnabled: true,
                            reverbPreset: sp.id,
                            ...(reverbMix <= 0.01 ? { reverbMix: 0.36 } : {}),
                          })
                        }
                        className={`px-4 py-1.5 rounded-full text-xs font-bold border transition inline-flex items-center gap-1.5 ${
                          reverbPreset === sp.id
                            ? 'bg-white text-black border-white'
                            : 'bg-transparent border-white/15 text-zinc-300 hover:text-white'
                        }`}
                      >
                        <span>{sp.label}</span>
                        <span
                          className={`text-[10px] font-mono-dsp ${
                            reverbPreset === sp.id ? 'text-black/65' : 'text-zinc-500'
                          }`}
                        >
                          {sp.decay}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div>
                    <div className="text-xs text-zinc-400 mb-1">Mix</div>
                    <StudioPillSlider
                      value={Math.round(reverbMix * 100)}
                      min={0}
                      max={100}
                      step={1}
                      readout={`${Math.round(reverbMix * 100)} %`}
                      onChange={(pct) => updateDsp({ reverbEnabled: pct > 0, reverbMix: pct / 100 })}
                    />
                  </div>
                </div>
              </section>

              {/* 4. DELAY CARD (Image 4: Slapback | Quarter | Dub + Time / Feedback / Mix) */}
              <section className="space-y-3 pt-2 border-t border-white/[0.06]" data-testid="fx-card-delay">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <Timer className="w-5 h-5 text-zinc-200 shrink-0" />
                    <div>
                      <div className="text-sm font-bold text-white">Delay</div>
                      <div className="text-xs text-zinc-400">
                        {tx(
                          language,
                          'Hiệu ứng vang vọng lặp lại theo nhịp không gian',
                          'Echo the sound with a repeating delay'
                        )}
                      </div>
                    </div>
                  </div>
                  <StudioToggle
                    checked={delayEnabled}
                    onChange={(v) =>
                      updateDsp({
                        delayEnabled: v,
                        ...(v && delayMix <= 0.01 ? { delayMix: 0.23 } : {}),
                      })
                    }
                    testId="toggle-delay-btn"
                  />
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-[#19191D] border border-white/[0.06] space-y-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { id: 'slapback', label: 'Slapback' },
                        { id: 'quarter', label: 'Quarter' },
                        { id: 'dub', label: 'Dub' },
                      ] as Array<{ id: DelayCharacterPreset; label: string }>
                    ).map((dp) => (
                      <button
                        key={dp.id}
                        type="button"
                        onClick={() => applyDelayCharacter(dp.id)}
                        className={`px-4 py-1.5 rounded-full text-xs font-bold border transition ${
                          delayPreset === dp.id && delayEnabled
                            ? 'bg-white text-black border-white'
                            : 'bg-transparent border-white/15 text-zinc-300 hover:text-white'
                        }`}
                      >
                        {dp.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <div className="text-xs text-zinc-400 mb-1">Time</div>
                    <StudioPillSlider
                      value={delayTimeMs}
                      min={40}
                      max={1200}
                      step={5}
                      readout={`${Math.round(delayTimeMs)} ms`}
                      onChange={(ms) => updateDsp({ delayEnabled: true, delayTimeMs: ms })}
                    />
                  </div>

                  <div>
                    <div className="text-xs text-zinc-400 mb-1">Feedback</div>
                    <StudioPillSlider
                      value={Math.round(delayFeedback * 100)}
                      min={0}
                      max={85}
                      step={1}
                      readout={`${Math.round(delayFeedback * 100)} %`}
                      onChange={(pct) => updateDsp({ delayEnabled: true, delayFeedback: pct / 100 })}
                    />
                  </div>

                  <div>
                    <div className="text-xs text-zinc-400 mb-1">Mix</div>
                    <StudioPillSlider
                      value={Math.round(delayMix * 100)}
                      min={0}
                      max={80}
                      step={1}
                      readout={`${Math.round(delayMix * 100)} %`}
                      onChange={(pct) => updateDsp({ delayEnabled: pct > 0, delayMix: pct / 100 })}
                    />
                  </div>
                </div>
              </section>

              {/* 5. VIBE SPEED, VOCAL KARAOKE & AMBIENT TEXTURES */}
              <section className="space-y-3 pt-2 border-t border-white/[0.06]">
                <div className="text-xs font-bold text-white">
                  Speed, Karaoke &amp; Ambient Soundscapes
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => updateDsp({ slowedReverb: !dsp.slowedReverb, nightcore: false })}
                    className={`p-3 rounded-2xl border text-left transition ${
                      dsp.slowedReverb
                        ? 'bg-white text-black border-white'
                        : 'bg-[#19191D] hover:bg-[#222228] border-white/[0.06] text-zinc-200'
                    }`}
                  >
                    <Sparkles className="w-4 h-4 mb-1" />
                    <div className="text-xs font-bold">Slowed + Reverb</div>
                    <div className="text-[10.5px] opacity-75">0.85x Analog Tape</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => updateDsp({ nightcore: !dsp.nightcore, slowedReverb: false })}
                    className={`p-3 rounded-2xl border text-left transition ${
                      dsp.nightcore
                        ? 'bg-white text-black border-white'
                        : 'bg-[#19191D] hover:bg-[#222228] border-white/[0.06] text-zinc-200'
                    }`}
                  >
                    <Zap className="w-4 h-4 mb-1" />
                    <div className="text-xs font-bold">Nightcore</div>
                    <div className="text-[10.5px] opacity-75">1.20x Pitch Shift</div>
                  </button>

                  <button
                    type="button"
                    onClick={() => updateDsp({ loudnessNormalization: !dsp.loudnessNormalization })}
                    className={`p-3 rounded-2xl border text-left transition ${
                      dsp.loudnessNormalization
                        ? 'bg-white/14 text-white border-white/25'
                        : 'bg-[#19191D] hover:bg-[#222228] border-white/[0.06] text-zinc-400'
                    }`}
                  >
                    <Volume2 className="w-4 h-4 mb-1" />
                    <div className="text-xs font-bold">Loudness Glue</div>
                    <div className="text-[10.5px] opacity-75">
                      {dsp.loudnessNormalization ? 'Active' : 'Bypassed'}
                    </div>
                  </button>
                </div>

                {/* Custom Playback Speed (0.75x - 1.50x) & Pitch Lock */}
                <div
                  data-testid="dsp-custom-speed-card"
                  className="p-4 rounded-2xl bg-[#19191D] border border-white/[0.06] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-white">
                        <Timer className="w-3.5 h-3.5 text-teal-300" />
                        <span>
                          {tx(
                            language,
                            'Tốc độ phát tùy chỉnh & Khóa tông giọng',
                            'Custom Playback Speed & Pitch Lock'
                          )}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        {dsp.slowedReverb || dsp.nightcore
                          ? tx(
                              language,
                              'Chế độ Slowed / Nightcore đang dùng hiệu ứng băng từ (tự động đổi cao độ)',
                              'Slowed / Nightcore uses analog tape pitch shift — adjust slider to switch to custom speed'
                            )
                          : tx(
                              language,
                              'Chỉnh tốc độ 0.75× – 1.50× giữ nguyên giọng ca sĩ hoặc hiệu ứng đĩa than',
                              'Fine-tune tempo 0.75× – 1.50× with vocal pitch preservation or analog vinyl pitch'
                            )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold text-zinc-300">
                        {tx(language, 'Giữ tông giọng (Pitch Lock)', 'Pitch Lock')}
                      </span>
                      <StudioToggle
                        testId="dsp-pitch-lock-toggle"
                        checked={!dsp.slowedReverb && !dsp.nightcore && dsp.preservePitch !== false}
                        disabled={Boolean(dsp.slowedReverb || dsp.nightcore)}
                        onChange={(next) => updateDsp({ preservePitch: next })}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[0.8, 0.9, 1.0, 1.1, 1.25, 1.5].map((rate) => {
                      const activeRate = dsp.slowedReverb
                        ? 0.85
                        : dsp.nightcore
                          ? 1.2
                          : (dsp.playbackRate ?? 1.0);
                      const isActive =
                        !dsp.slowedReverb &&
                        !dsp.nightcore &&
                        Math.abs(activeRate - rate) < 0.005;
                      return (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => updateDsp({ playbackRate: rate })}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono-dsp font-semibold border transition ${
                            isActive
                              ? 'bg-white text-black border-white'
                              : 'bg-[#222228] hover:bg-[#2b2b33] border-white/[0.08] text-zinc-300'
                          }`}
                        >
                          {rate.toFixed(rate === 1.25 ? 2 : 1)}×
                        </button>
                      );
                    })}
                  </div>

                  <StudioPillSlider
                    value={Math.round(
                      (dsp.slowedReverb
                        ? 0.85
                        : dsp.nightcore
                          ? 1.2
                          : (dsp.playbackRate ?? 1.0)) * 100
                    )}
                    min={75}
                    max={150}
                    step={5}
                    minLabel="0.75×"
                    maxLabel="1.50×"
                    readout={`${(
                      dsp.slowedReverb
                        ? 0.85
                        : dsp.nightcore
                          ? 1.2
                          : (dsp.playbackRate ?? 1.0)
                    ).toFixed(2)}×`}
                    onChange={(pct) => updateDsp({ playbackRate: Number((pct / 100).toFixed(2)) })}
                  />
                </div>

                <div className="p-4 rounded-2xl bg-[#19191D] border border-white/[0.06] space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-white">
                    <MicOff className="w-3.5 h-3.5 text-amber-300" />
                    <span>Karaoke Vocal Reduction (Mid-Side)</span>
                  </div>
                  <StudioPillSlider
                    value={Math.round(dsp.karaokeLevel * 100)}
                    min={0}
                    max={100}
                    step={1}
                    readout={`${Math.round(dsp.karaokeLevel * 100)} %`}
                    onChange={(pct) => updateDsp({ karaokeLevel: pct / 100 })}
                  />

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                    {[
                      { key: 'rain' as const, label: 'Rain', icon: <CloudRain className="w-3.5 h-3.5 text-sky-400" /> },
                      { key: 'vinyl' as const, label: 'Vinyl', icon: <Disc3 className="w-3.5 h-3.5 text-amber-400" /> },
                      { key: 'cafe' as const, label: 'Cafe', icon: <Coffee className="w-3.5 h-3.5 text-orange-300" /> },
                      { key: 'whiteNoise' as const, label: 'Focus Air', icon: <Waves className="w-3.5 h-3.5 text-emerald-300" /> },
                    ].map((ch) => (
                      <div key={ch.key} className="p-2.5 rounded-xl bg-[#222228]">
                        <div className="flex items-center justify-between text-[11px] text-zinc-200 mb-1.5">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            {ch.icon} {ch.label}
                          </span>
                          <span className="font-mono-dsp text-[10px] text-zinc-400">
                            {Math.round(dsp.ambient[ch.key] * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.01}
                          value={dsp.ambient[ch.key]}
                          onChange={(e) => setAmbientLevel(ch.key, Number.parseFloat(e.target.value))}
                          className="aura-slider w-full"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            </>
          ) : (
            /* DISCORD RICH PRESENCE STUDIO TAB */
            <div className="space-y-4" data-testid="discord-rpc-panel">
              <div className="p-4 sm:p-5 rounded-2xl bg-[#19191D] border border-white/[0.07] flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <span>Discord Rich Presence (Local IPC)</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono-dsp ${
                        discordStatus?.connected
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-indigo-500/20 text-indigo-300'
                      }`}
                    >
                      {discordStatus?.connected ? 'CONNECTED' : 'LIVE PREVIEW / STANDBY'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {tx(
                      language,
                      'Tự động hiển thị bài hát đang nghe, ảnh bìa album, thanh thời gian thực và trạng thái DJ Mixing lên hồ sơ Discord Desktop của bạn.',
                      'Automatically broadcasts your active song, album artwork, real-time progress bar, and DJ Mixing state to your Discord Desktop profile.'
                    )}
                  </p>
                </div>

                <StudioToggle
                  checked={discordRpcEnabled}
                  onChange={(v) => setDiscordRpcEnabled(v)}
                  testId="toggle-discord-rpc-btn"
                />
              </div>

              {/* Authentic Discord Profile Rich Presence Live Preview Card */}
              <div className="p-5 rounded-2xl bg-[#111214] border border-[#2B2D31] shadow-2xl max-w-md mx-auto">
                <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-[#B5BAC1] mb-3">
                  <span>Listening to AuraMix</span>
                  <span className="text-[10px] font-mono-dsp text-indigo-400">
                    {discordStatus?.discordUser ? `@${discordStatus.discordUser}` : 'Discord Profile'}
                  </span>
                </div>

                <div className="flex items-center gap-3.5">
                  <div className="relative w-20 h-20 rounded-xl overflow-hidden bg-[#1E1F22] shrink-0 border border-white/10">
                    {currentTrack?.coverUrl ? (
                      <img
                        src={currentTrack.coverUrl}
                        alt={currentTrack.title}
                        onError={(e) => {
                          const img = e.currentTarget;
                          const fallbackSvg = `/api/cover/artwork?title=${encodeURIComponent(currentTrack.title)}&artist=${encodeURIComponent(currentTrack.artist)}`;
                          if (!img.dataset.retriedProxy && /^https?:\/\//i.test(currentTrack.coverUrl)) {
                            img.dataset.retriedProxy = '1';
                            img.src = `/api/cover?url=${encodeURIComponent(currentTrack.coverUrl)}&square=1`;
                          } else if (img.dataset.retriedSvg !== '1') {
                            img.dataset.retriedSvg = '1';
                            img.src = fallbackSvg;
                          }
                        }}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Disc3 className="w-7 h-7 text-zinc-500" />
                      </div>
                    )}
                    <span className="absolute bottom-1 right-1 px-1.5 py-[1px] rounded bg-[#5865F2] text-[8.5px] font-bold text-white shadow">
                      {isTransitioning ? 'MIX' : isPlaying ? 'LIVE' : 'IDLE'}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-white truncate">
                      {currentTrack?.title || 'AuraMix Studio Noir'}
                    </div>
                    <div className="text-xs text-[#DBDEE1] truncate mt-0.5">
                      {isTransitioning && incomingTrack
                        ? `by ${currentTrack?.artist} • Mixing → ${incomingTrack.title}`
                        : currentTrack
                          ? `by ${currentTrack.artist} • ${Math.round(currentTrack.bpm || 120)} BPM [${currentTrack.camelotKey}]`
                          : 'Waiting for playback...'}
                    </div>
                    <div className="text-[11px] text-[#949BA4] truncate mt-0.5">
                      {currentTrack?.album || 'Dual-Deck Spatial Audio'}
                    </div>

                    {/* Discord Elapsed / End Progress Bar */}
                    <div className="mt-2.5 flex items-center gap-2">
                      <span className="text-[10px] font-mono-dsp text-[#B5BAC1]">
                        {formatDuration(currentTime)}
                      </span>
                      <div className="flex-1 h-1 rounded-full bg-[#2B2D31] overflow-hidden">
                        <div
                          style={{ width: `${rpcPct}%` }}
                          className="h-full rounded-full bg-white transition-[width] duration-300"
                        />
                      </div>
                      <span className="text-[10px] font-mono-dsp text-[#B5BAC1]">
                        {formatDuration(effDur)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-3.5 pt-2.5 border-t border-[#2B2D31] flex items-center justify-between text-[11px] text-[#949BA4]">
                  <span className="truncate">
                    {discordStatus?.statusMessage || 'Ready to broadcast over local Discord IPC pipe'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleReconnectDiscord()}
                    disabled={reconnectingRpc}
                    className="px-2.5 py-1 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] text-white font-semibold text-[11px] inline-flex items-center gap-1 shrink-0 transition"
                  >
                    <RefreshCw className={`w-3 h-3 ${reconnectingRpc ? 'animate-spin' : ''}`} />
                    <span>Reconnect</span>
                  </button>
                </div>
              </div>

              {/* Optional Custom Discord Application Client ID */}
              <div className="p-4 rounded-2xl bg-[#19191D] border border-white/[0.06] space-y-2">
                <label className="block text-xs font-semibold text-zinc-200">
                  Custom Discord Application Client ID (Optional)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={discordClientId}
                    onChange={(e) => setDiscordClientId(e.target.value)}
                    placeholder="Default AuraMix Client ID active (or paste your Discord App ID)"
                    className="flex-1 h-8.5 px-3 rounded-xl bg-[#24242A] border border-white/10 text-xs text-white placeholder-zinc-500 outline-none focus:border-white/30"
                  />
                  <button
                    type="button"
                    onClick={() => void handleReconnectDiscord()}
                    className="h-8.5 px-3.5 rounded-xl bg-white text-black text-xs font-bold hover:bg-zinc-200 transition"
                  >
                    Apply
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
