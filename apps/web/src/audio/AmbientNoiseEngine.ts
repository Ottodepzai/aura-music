import type { AmbientChannelLevels } from '@auramix/shared';

interface ChannelNodes {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/**
 * Generates seamless 8-second procedural studio ambient textures (Soft Rain, Vinyl Crackle,
 * Late-Night Cafe, Studio White Noise) routed into the master Web Audio output.
 */
export class AmbientNoiseEngine {
  private ctx: AudioContext;
  private output: GainNode;
  private channels: Partial<Record<keyof AmbientChannelLevels, ChannelNodes>> = {};
  private started = false;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.output = ctx.createGain();
    this.output.gain.value = 0.65;
    this.output.connect(destination);
  }

  private ensureStarted(): void {
    if (this.started) return;
    this.started = true;

    this.channels.rain = this.buildRainChannel();
    this.channels.vinyl = this.buildVinylChannel();
    this.channels.cafe = this.buildCafeChannel();
    this.channels.whiteNoise = this.buildWhiteNoiseChannel();
  }

  private createLoopBuffer(seconds: number, fill: (L: Float32Array, R: Float32Array, sr: number) => void): AudioBuffer {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * seconds);
    const buf = this.ctx.createBuffer(2, len, sr);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    fill(L, R, sr);

    // Crossfade loop seam (first/last 2048 samples) so loops never click
    const fade = Math.min(2048, Math.floor(len * 0.05));
    for (let i = 0; i < fade; i++) {
      const a = i / fade;
      L[i] = L[i]! * a + L[len - fade + i]! * (1 - a);
      R[i] = R[i]! * a + R[len - fade + i]! * (1 - a);
    }
    return buf;
  }

  private buildRainChannel(): ChannelNodes {
    const buf = this.createLoopBuffer(7, (L, R, sr) => {
      let b0L = 0, b1L = 0, b2L = 0;
      let b0R = 0, b1R = 0, b2R = 0;
      for (let i = 0; i < L.length; i++) {
        const wL = Math.random() * 2 - 1;
        const wR = Math.random() * 2 - 1;
        b0L = 0.997 * b0L + wL * 0.029;
        b1L = 0.985 * b1L + wL * 0.032;
        b2L = 0.950 * b2L + wL * 0.048;
        b0R = 0.997 * b0R + wR * 0.029;
        b1R = 0.985 * b1R + wR * 0.032;
        b2R = 0.950 * b2R + wR * 0.048;

        // Subtle raindrop patters
        const drop = Math.random() > 0.9994 ? (Math.random() * 0.35) : 0;
        const swell = 0.82 + 0.18 * Math.sin((2 * Math.PI * i) / (sr * 7));
        L[i] = (b0L + b1L + b2L + drop) * 0.45 * swell;
        R[i] = (b0R + b1R + b2R + drop * 0.8) * 0.45 * swell;
      }
    });

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3400;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.output);
    src.start();
    return { source: src, gain };
  }

  private buildVinylChannel(): ChannelNodes {
    const buf = this.createLoopBuffer(6, (L, R) => {
      let hissL = 0;
      let hissR = 0;
      for (let i = 0; i < L.length; i++) {
        hissL = 0.82 * hissL + (Math.random() * 2 - 1) * 0.025;
        hissR = 0.82 * hissR + (Math.random() * 2 - 1) * 0.025;
        const crackleL = Math.random() > 0.9988 ? (Math.random() * 2 - 1) * 0.42 : 0;
        const crackleR = Math.random() > 0.9988 ? (Math.random() * 2 - 1) * 0.42 : 0;
        const dust = Math.random() > 0.994 ? (Math.random() * 2 - 1) * 0.07 : 0;
        L[i] = hissL + crackleL + dust;
        R[i] = hissR + crackleR + dust;
      }
    });

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 550;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.output);
    src.start();
    return { source: src, gain };
  }

  private buildCafeChannel(): ChannelNodes {
    const buf = this.createLoopBuffer(8, (L, R, sr) => {
      let brownL = 0;
      let brownR = 0;
      for (let i = 0; i < L.length; i++) {
        const t = i / sr;
        brownL = (brownL + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        brownR = (brownR + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        // Organic murmur syllabic cadence
        const modA = 0.55 + 0.45 * Math.sin(2 * Math.PI * 1.7 * t) * Math.sin(2 * Math.PI * 0.43 * t);
        const modB = 0.55 + 0.45 * Math.cos(2 * Math.PI * 2.1 * t) * Math.sin(2 * Math.PI * 0.31 * t);
        const clink = Math.random() > 0.99985 ? Math.sin(2 * Math.PI * 2650 * t) * 0.14 : 0;
        L[i] = brownL * 2.2 * modA + clink;
        R[i] = brownR * 2.2 * modB + clink * 0.7;
      }
    });

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 520;
    bp.Q.value = 0.75;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.output);
    src.start();
    return { source: src, gain };
  }

  private buildWhiteNoiseChannel(): ChannelNodes {
    const buf = this.createLoopBuffer(5, (L, R) => {
      let lastL = 0;
      let lastR = 0;
      for (let i = 0; i < L.length; i++) {
        const wL = (Math.random() * 2 - 1) * 0.16;
        const wR = (Math.random() * 2 - 1) * 0.16;
        lastL = 0.65 * lastL + 0.35 * wL;
        lastR = 0.65 * lastR + 0.35 * wR;
        L[i] = lastL;
        R[i] = lastR;
      }
    });

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 6200;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    src.connect(lp);
    lp.connect(gain);
    gain.connect(this.output);
    src.start();
    return { source: src, gain };
  }

  public setLevels(levels: AmbientChannelLevels): void {
    const anyActive = Object.values(levels).some((v) => v > 0.005);
    if (!anyActive && !this.started) return;

    this.ensureStarted();
    const now = this.ctx.currentTime;
    (Object.keys(levels) as Array<keyof AmbientChannelLevels>).forEach((key) => {
      const ch = this.channels[key];
      if (ch) {
        ch.gain.gain.setTargetAtTime(levels[key] * 0.55, now, 0.08);
      }
    });
  }
}
