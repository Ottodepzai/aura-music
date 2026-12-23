import { Brain, Clock, Moon, Plus, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { useAuraStore } from '../store/useAuraStore';
import { tx } from '../utils/i18n';

function formatTimerClock(endsAt: number, nowMs: number): string {
  const sec = Math.max(0, Math.ceil((endsAt - nowMs) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const TimersPopover: React.FC = () => {
  const {
    timersPopoverOpen,
    setTimersPopoverOpen,
    sleepTimerEndsAt,
    sleepEndOfTrack,
    focusTimerEndsAt,
    focusModeLabel,
    setSleepTimerMinutes,
    setFocusTimerMinutes,
    extendActiveTimerMinutes,
    showToast,
    language,
  } = useAuraStore();

  const popoverRef = useRef<HTMLDivElement>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [customSleepMins, setCustomSleepMins] = useState('20');

  // Monitor timer completion + live countdown clock
  useEffect(() => {
    if (!sleepTimerEndsAt && !focusTimerEndsAt) return;
    setNowMs(Date.now());
    const id = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (sleepTimerEndsAt && now >= sleepTimerEndsAt) {
        getGlobalAudioEngine()?.fadeOutAndPause(3.5);
        useAuraStore.setState({
          sleepTimerEndsAt: null,
          sleepEndOfTrack: false,
          isPlaying: false,
        });
        showToast(
          tx(
            useAuraStore.getState().language,
            'Đã hết giờ hẹn ngủ — đang giảm dần âm lượng 3.5s',
            'Sleep timer reached — fading out audio gently'
          )
        );
      }
      if (focusTimerEndsAt && now >= focusTimerEndsAt) {
        const lang = useAuraStore.getState().language;
        const nextMode = focusModeLabel === 'Focus' ? 'Break' : 'Focus';
        const nextMins = nextMode === 'Break' ? 5 : 25;
        useAuraStore.getState().setFocusTimerMinutes(nextMins, nextMode);
        const doneLabel =
          focusModeLabel === 'Focus'
            ? tx(lang, 'Phiên Tập trung', 'Focus')
            : tx(lang, 'Giờ Nghỉ', 'Break');
        const nextLabel =
          nextMode === 'Focus'
            ? tx(lang, 'Tập trung', 'Focus')
            : tx(lang, 'Nghỉ ngơi', 'Break');
        showToast(
          tx(
            lang,
            `Hoàn thành ${doneLabel}! Chuyển sang ${nextMins} phút ${nextLabel}.`,
            `${focusModeLabel} complete! Starting ${nextMins}m ${nextMode}.`
          )
        );
      }
    }, 1000);
    return () => clearInterval(id);
  }, [sleepTimerEndsAt, focusTimerEndsAt, focusModeLabel, showToast]);

  // Escape & outside-click dismissal
  useEffect(() => {
    if (!timersPopoverOpen) return;
    setNowMs(Date.now());
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTimersPopoverOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (target.closest('[data-testid="topbar-timers-btn"]')) return;
      setTimersPopoverOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onEsc);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [timersPopoverOpen, setTimersPopoverOpen]);

  if (!timersPopoverOpen) return null;

  const handleCustomSleepSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(customSleepMins, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 240) {
      showToast(
        tx(
          language,
          'Vui lòng nhập số phút từ 1 đến 240',
          'Please enter minutes between 1 and 240'
        )
      );
      return;
    }
    setSleepTimerMinutes(parsed, false);
  };

  return (
    <div
      ref={popoverRef}
      data-testid="timers-popover"
      className="fixed top-15 right-4 z-40 w-84 bg-[#18181C] border border-white/12 rounded-2xl shadow-2xl p-4 select-none"
    >
      <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
        <span className="text-xs font-bold text-white flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-amber-300" />
          {tx(language, 'Hẹn giờ ngủ & Pomodoro', 'Focus Pomodoro & Sleep Timer')}
        </span>
        <button
          type="button"
          onClick={() => setTimersPopoverOpen(false)}
          className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Pomodoro Focus Timer */}
      <div className="mt-3">
        <div className="text-[11px] font-semibold text-zinc-300 flex items-center justify-between mb-2">
          <span className="inline-flex items-center gap-1.5">
            <Brain className="w-3.5 h-3.5 text-[#1DB954]" />
            {tx(language, 'Phiên Tập trung Pomodoro', 'Focus Session Timer')}
          </span>
          {focusTimerEndsAt && (
            <span className="font-mono-dsp text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300">
              {focusModeLabel === 'Focus'
                ? tx(language, 'Tập trung', 'Focus')
                : tx(language, 'Nghỉ', 'Break')}{' '}
              • {formatTimerClock(focusTimerEndsAt, nowMs)}
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => setFocusTimerMinutes(25, 'Focus')}
            className="py-1.5 rounded-lg bg-[#242429] hover:bg-[#2f2f36] text-xs font-semibold text-white transition"
          >
            {tx(language, '25p Tập trung', '25m Focus')}
          </button>
          <button
            type="button"
            onClick={() => setFocusTimerMinutes(50, 'Focus')}
            className="py-1.5 rounded-lg bg-[#242429] hover:bg-[#2f2f36] text-xs font-semibold text-white transition"
          >
            {tx(language, '50p Sâu', '50m Deep')}
          </button>
          <button
            type="button"
            onClick={() => setFocusTimerMinutes(5, 'Break')}
            className="py-1.5 rounded-lg bg-[#242429] hover:bg-[#2f2f36] text-xs font-semibold text-emerald-300 transition"
          >
            {tx(language, '5p Nghỉ', '5m Break')}
          </button>
        </div>
        {focusTimerEndsAt && (
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => extendActiveTimerMinutes(5, 'focus')}
                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-semibold text-emerald-300 transition"
              >
                <Plus className="w-3 h-3" /> 5m
              </button>
              <button
                type="button"
                onClick={() => extendActiveTimerMinutes(10, 'focus')}
                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-semibold text-emerald-300 transition"
              >
                <Plus className="w-3 h-3" /> 10m
              </button>
            </div>
            <button
              type="button"
              onClick={() => setFocusTimerMinutes(null)}
              className="text-[11px] text-rose-400 hover:underline"
            >
              {tx(language, 'Hủy Pomodoro', 'Cancel Focus')}
            </button>
          </div>
        )}
      </div>

      {/* Sleep Timer with Smooth End-of-Track Fade-Out */}
      <div className="mt-4 pt-3 border-t border-white/8">
        <div className="text-[11px] font-semibold text-zinc-300 flex items-center justify-between mb-2">
          <span className="inline-flex items-center gap-1.5">
            <Moon className="w-3.5 h-3.5 text-amber-300" />
            {tx(language, 'Hẹn giờ tắt nhạc (Fade 3.5s)', 'Sleep Timer (3.5s Fade-Out)')}
          </span>
          {sleepTimerEndsAt && (
            <span className="font-mono-dsp text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300">
              {formatTimerClock(sleepTimerEndsAt, nowMs)}
            </span>
          )}
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {[15, 30, 45, 60].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setSleepTimerMinutes(m, false)}
              className="py-1.5 rounded-lg bg-[#242429] hover:bg-[#2f2f36] text-xs font-semibold text-zinc-200 transition"
            >
              {m}m
            </button>
          ))}
        </div>

        <form onSubmit={handleCustomSleepSubmit} className="mt-2 flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            max={240}
            value={customSleepMins}
            onChange={(e) => setCustomSleepMins(e.target.value)}
            aria-label={tx(language, 'Số phút hẹn ngủ tùy chỉnh', 'Custom sleep minutes')}
            placeholder={tx(language, 'Phút (1–240)', 'Min (1–240)')}
            className="flex-1 h-7 px-2.5 rounded-lg bg-[#121216] border border-white/10 text-xs text-white outline-none focus:border-amber-400/60"
          />
          <button
            type="submit"
            className="h-7 px-2.5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-[11px] font-semibold text-amber-200 transition"
          >
            {tx(language, 'Đặt phút', 'Set min')}
          </button>
        </form>

        <button
          type="button"
          onClick={() => setSleepTimerMinutes(null, true)}
          className={`mt-2 w-full py-1.5 rounded-lg text-xs font-semibold border transition ${
            sleepEndOfTrack
              ? 'bg-amber-500/20 border-amber-400 text-amber-300'
              : 'bg-[#242429] hover:bg-[#2f2f36] border-white/8 text-zinc-200'
          }`}
        >
          {tx(language, 'Tắt khi hết bài hiện tại', 'End of Current Track')}
        </button>

        {(sleepTimerEndsAt || sleepEndOfTrack) && (
          <div className="mt-2 flex items-center justify-between gap-2">
            {sleepTimerEndsAt ? (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => extendActiveTimerMinutes(5, 'sleep')}
                  className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-semibold text-amber-300 transition"
                >
                  <Plus className="w-3 h-3" /> 5m
                </button>
                <button
                  type="button"
                  onClick={() => extendActiveTimerMinutes(10, 'sleep')}
                  className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-semibold text-amber-300 transition"
                >
                  <Plus className="w-3 h-3" /> 10m
                </button>
              </div>
            ) : (
              <span className="text-[11px] text-amber-300/85">
                {tx(language, 'Đang chờ hết bài', 'Stops after current song')}
              </span>
            )}
            <button
              type="button"
              onClick={() => setSleepTimerMinutes(null, false)}
              className="text-[11px] text-rose-400 hover:underline"
            >
              {tx(language, 'Tắt hẹn giờ ngủ', 'Turn Off Sleep Timer')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
