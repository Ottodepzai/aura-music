import { Brain, Moon, X } from 'lucide-react';
import React, { useEffect } from 'react';
import { getGlobalAudioEngine } from '../audio/engineSingleton';
import { useAuraStore } from '../store/useAuraStore';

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
    showToast,
  } = useAuraStore();

  // Monitor timer completion
  useEffect(() => {
    if (!sleepTimerEndsAt && !focusTimerEndsAt) return;
    const id = setInterval(() => {
      const now = Date.now();
      if (sleepTimerEndsAt && now >= sleepTimerEndsAt) {
        getGlobalAudioEngine()?.fadeOutAndPause(3.5);
        useAuraStore.setState({ sleepTimerEndsAt: null, isPlaying: false });
        showToast('Sleep timer reached — fading out audio gently');
      }
      if (focusTimerEndsAt && now >= focusTimerEndsAt) {
        const nextMode = focusModeLabel === 'Focus' ? 'Break' : 'Focus';
        const nextMins = nextMode === 'Break' ? 5 : 25;
        useAuraStore.getState().setFocusTimerMinutes(nextMins, nextMode);
        showToast(`${focusModeLabel} complete! Starting ${nextMins}m ${nextMode}.`);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [sleepTimerEndsAt, focusTimerEndsAt, focusModeLabel, showToast]);

  useEffect(() => {
    if (!timersPopoverOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTimersPopoverOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [timersPopoverOpen, setTimersPopoverOpen]);

  if (!timersPopoverOpen) return null;

  return (
    <div className="fixed top-15 right-4 z-40 w-80 bg-[#181818] border border-white/12 rounded-2xl shadow-2xl p-4 select-none">
      <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
        <span className="text-xs font-bold text-white">Focus Pomodoro & Sleep Timer</span>
        <button
          onClick={() => setTimersPopoverOpen(false)}
          className="p-1 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Pomodoro Focus Timer */}
      <div className="mt-3">
        <div className="text-[11px] font-semibold text-zinc-300 flex items-center gap-1.5 mb-2">
          <Brain className="w-3.5 h-3.5 text-[#1DB954]" /> Focus Session Timer
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <button
            onClick={() => setFocusTimerMinutes(25, 'Focus')}
            className="py-1.5 rounded-lg bg-[#242424] hover:bg-[#2f2f2f] text-xs font-semibold text-white"
          >
            25m Focus
          </button>
          <button
            onClick={() => setFocusTimerMinutes(50, 'Focus')}
            className="py-1.5 rounded-lg bg-[#242424] hover:bg-[#2f2f2f] text-xs font-semibold text-white"
          >
            50m Deep
          </button>
          <button
            onClick={() => setFocusTimerMinutes(5, 'Break')}
            className="py-1.5 rounded-lg bg-[#242424] hover:bg-[#2f2f2f] text-xs font-semibold text-emerald-300"
          >
            5m Break
          </button>
        </div>
        {focusTimerEndsAt && (
          <button
            onClick={() => setFocusTimerMinutes(null)}
            className="mt-1.5 text-[11px] text-rose-400 hover:underline"
          >
            Cancel Focus Timer
          </button>
        )}
      </div>

      {/* Sleep Timer with Smooth End-of-Track Fade-Out */}
      <div className="mt-4 pt-3 border-t border-white/8">
        <div className="text-[11px] font-semibold text-zinc-300 flex items-center gap-1.5 mb-2">
          <Moon className="w-3.5 h-3.5 text-amber-300" /> Sleep Timer (Smooth 3.5s Fade-Out)
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {[15, 30, 45, 60].map((m) => (
            <button
              key={m}
              onClick={() => setSleepTimerMinutes(m, false)}
              className="py-1.5 rounded-lg bg-[#242424] hover:bg-[#2f2f2f] text-xs font-semibold text-zinc-200"
            >
              {m}m
            </button>
          ))}
        </div>
        <button
          onClick={() => setSleepTimerMinutes(null, true)}
          className={`mt-2 w-full py-1.5 rounded-lg text-xs font-semibold border transition ${
            sleepEndOfTrack
              ? 'bg-amber-500/20 border-amber-400 text-amber-300'
              : 'bg-[#242424] hover:bg-[#2f2f2f] border-white/8 text-zinc-200'
          }`}
        >
          End of Current Track
        </button>

        {(sleepTimerEndsAt || sleepEndOfTrack) && (
          <button
            onClick={() => setSleepTimerMinutes(null, false)}
            className="mt-1.5 text-[11px] text-rose-400 hover:underline block"
          >
            Turn Off Sleep Timer
          </button>
        )}
      </div>
    </div>
  );
};
