import type { ReverbSpacePreset } from '@auramix/shared';

const spaces = {
  room:      { seconds: 0.86, tapsMs: [12, 23, 36, 49],        onsetMs: 30, cutoff: 7400, tailGain: 0.43 },
  plate:     { seconds: 1.72, tapsMs: [19, 32, 48, 68],        onsetMs: 37, cutoff: 9000, tailGain: 0.61 },
  hall:      { seconds: 2.25, tapsMs: [32, 52, 76, 105],       onsetMs: 61, cutoff: 7800, tailGain: 0.55 },
  cathedral: { seconds: 3.85, tapsMs: [46, 75, 108, 142, 181], onsetMs: 91, cutoff: 7000, tailGain: 0.57 },
} satisfies Record<ReverbSpacePreset, object>;

export function createReverbImpulse(ctx: BaseAudioContext, space: ReverbSpacePreset): AudioBuffer {
  const { seconds, tapsMs, onsetMs, cutoff, tailGain } = spaces[space];
  const rate = ctx.sampleRate;
  const length = Math.ceil(rate * seconds);
  const buffer = ctx.createBuffer(2, length, rate);
  const onset = Math.round(rate * onsetMs / 1000);
  const decay = Math.pow(0.001, 1 / (length - onset));
  const bassCoeff = 1 - Math.exp(-2 * Math.PI * 420 / rate);
  const brightCoeff = 1 - Math.exp(-2 * Math.PI * cutoff / rate);
  const darkCoeff = 1 - Math.exp(-2 * Math.PI * 2600 / rate);

  for (let channel = 0; channel < 2; channel++) {
    const ir = buffer.getChannelData(channel);
    let seed = channel === 0 ? 0x13579bdf : 0x2468ace1;
    let bass = 0, bright = 0, dark = 0, energy = 0, envelope = 1;
    for (let i = onset; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 0x80000000 - 1;
      bass += bassCoeff * (noise - bass);
      bright += brightCoeff * (noise - bass - bright);
      dark += darkCoeff * (bright - dark);
      const attack = Math.min(1, (i - onset) / (0.022 * rate));
      const sample = attack * envelope * (dark + envelope * (bright - dark));
      ir[i] = sample;
      energy += sample * sample;
      envelope *= decay;
    }
    // Set late-field energy separately so early echoes remain audible at every sample rate.
    const scale = tailGain / Math.sqrt(energy || 1);
    for (let i = onset; i < length; i++) ir[i] = ir[i]! * scale;
    tapsMs.forEach((ms, index) => {
      const offset = channel === 0 ? 0 : [2.7, -3.1, 4.3, -2.2, 5.1][index]!;
      const frame = Math.round(rate * (ms + offset) / 1000);
      ir[frame] = ir[frame]! + 0.54 * Math.pow(0.73, index);
    });
  }
  return buffer;
}
