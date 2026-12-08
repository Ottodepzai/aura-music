import type { CamelotKey, LyricLine, Track } from '@auramix/shared';

export interface DemoTrackSpec {
  id: string;
  title: string;
  artist: string;
  album: string;
  bpm: number;
  camelotKey: CamelotKey;
  duration: number;
  rootHz: number;
  isMajor: boolean;
  palette: [string, string, string];
  lyrics: LyricLine[];
}

export const DEMO_TRACKS: DemoTrackSpec[] = [
  {
    id: 'demo:velvet-horizon',
    title: 'Velvet Horizon (Original Club Mix)',
    artist: 'AURA // KINETIC',
    album: 'Nocturne Sessions Vol. 1',
    bpm: 122,
    camelotKey: '8A', // A Minor
    duration: 48,
    rootHz: 220.0,
    isMajor: false,
    palette: ['#1DB954', '#0F172A', '#7C3AED'],
    lyrics: [
      { startTime: 0, endTime: 7.8, text: 'City lights dissolve beneath the amber glass', translation: 'Ánh đèn thành phố tan dưới lớp kính hổ phách' },
      { startTime: 7.8, endTime: 15.7, text: 'Every heartbeat locking to the midnight bass', translation: 'Mỗi nhịp tim hòa cùng tiếng bass nửa đêm' },
      { startTime: 15.7, endTime: 23.6, text: 'Hold the frequency until the shadows fade', translation: 'Giữ trọn tần số cho đến khi bóng tối phai mờ' },
      { startTime: 23.6, endTime: 31.5, text: 'Riding waves of velvet through the neon haze', translation: 'Lướt trên làn sóng nhung giữa màn sương neon' },
      { startTime: 31.5, endTime: 39.3, text: 'Weightless in the echo where the synthlines glow', translation: 'Không trọng lực trong tiếng vọng nơi synth bừng sáng' },
      { startTime: 39.3, endTime: 48.0, text: 'Let the velvet horizon pull us into flow', translation: 'Để chân trời nhung cuốn ta vào dòng chảy' },
    ],
  },
  {
    id: 'demo:solar-cascade',
    title: 'Solar Cascade',
    artist: 'Lumina & Solis',
    album: 'Harmonic Continuum',
    bpm: 124,
    camelotKey: '8B', // C Major (Relative major of 8A)
    duration: 48,
    rootHz: 261.63,
    isMajor: true,
    palette: ['#E263ED', '#1E1B4B', '#38BDF8'],
    lyrics: [
      { startTime: 0, endTime: 7.7, text: 'Golden static rising on the morning wire', translation: 'Tia sáng vàng dâng lên trên đường dây ban mai' },
      { startTime: 7.7, endTime: 15.5, text: 'Turn the filter open let the chords climb higher', translation: 'Mở rộng bộ lọc để hợp âm bay cao hơn' },
      { startTime: 15.5, endTime: 23.2, text: 'Two decks breathing in a single frame of time', translation: 'Hai bàn xoay cùng thở trong một khung thời gian' },
      { startTime: 23.2, endTime: 31.0, text: 'Solar cascade shimmering across the skyline', translation: 'Thác ánh dương lấp lánh ngang đường chân trời' },
      { startTime: 31.0, endTime: 38.7, text: 'Every transition seamless in the ultraviolet air', translation: 'Mọi chuyển đoạn mượt mà trong không gian cực tím' },
      { startTime: 38.7, endTime: 48.0, text: 'Drifting past the zenith without weight or care', translation: 'Trôi qua thiên đỉnh chẳng chút âu lo' },
    ],
  },
  {
    id: 'demo:emerald-pulse',
    title: 'Emerald Pulse (Afterhours Edit)',
    artist: 'NoxVektor',
    album: 'Subterranean Echoes',
    bpm: 126,
    camelotKey: '9A', // E Minor (+1 step from 8A)
    duration: 48,
    rootHz: 164.81,
    isMajor: false,
    palette: ['#10B981', '#090D16', '#3B82F6'],
    lyrics: [
      { startTime: 0, endTime: 7.6, text: 'Subterranean sub-bass rolling through the floor', translation: 'Âm trầm sâu thẳm cuộn trào dưới mặt sàn' },
      { startTime: 7.6, endTime: 15.2, text: 'Swap the low end cleanly at the center core', translation: 'Hoán đổi dải trầm gọn gàng ngay điểm giữa' },
      { startTime: 15.2, endTime: 22.8, text: 'Emerald laser cutting through the silver smoke', translation: 'Tia laser ngọc lục bảo xuyên qua làn khói bạc' },
      { startTime: 22.8, endTime: 30.5, text: 'Every transient sharper than the words we spoke', translation: 'Mỗi nhịp gõ sắc nét hơn cả lời ta nói' },
      { startTime: 30.5, endTime: 38.1, text: 'Stay inside the groove until the dawn arrives', translation: 'Ở lại trong nhịp điệu cho tới khi bình minh lên' },
      { startTime: 38.1, endTime: 48.0, text: 'Emerald pulse electric where the night survives', translation: 'Nhịp đập ngọc lục bảo rực điện giữa màn đêm' },
    ],
  },
  {
    id: 'demo:obsidian-drift',
    title: 'Obsidian Drift',
    artist: 'Kairo Vance',
    album: 'Monolith EP',
    bpm: 128,
    camelotKey: '10A', // B Minor (+1 step from 9A)
    duration: 48,
    rootHz: 246.94,
    isMajor: false,
    palette: ['#638AFF', '#0B0F19', '#F43F5E'],
    lyrics: [
      { startTime: 0, endTime: 7.5, text: 'Mirrors made of obsidian reflect the strobe', translation: 'Mặt gương hắc diện thạch phản chiếu ánh đèn chớp' },
      { startTime: 7.5, endTime: 15.0, text: 'Signal travelling faster all around the globe', translation: 'Tín hiệu lan truyền nhanh hơn khắp địa cầu' },
      { startTime: 15.0, endTime: 22.5, text: 'One twenty eight locked tight on the phase', translation: 'Một hai tám khóa chặt từng pha nhịp' },
      { startTime: 22.5, endTime: 30.0, text: 'Echoes trailing outward in an endless maze', translation: 'Tiếng vọng ngân dài trong mê cung bất tận' },
      { startTime: 30.0, endTime: 37.5, text: 'Feel the tension building right before the drop', translation: 'Cảm nhận cao trào dâng lên ngay trước cú drop' },
      { startTime: 37.5, endTime: 48.0, text: 'Obsidian drift in motion never gonna stop', translation: 'Dòng trôi hắc diện thạch chuyển động không ngừng' },
    ],
  },
  {
    id: 'demo:kyoto-rainlines',
    title: 'Kyoto Rainlines (Lo-Fi Midnight)',
    artist: 'Sora Takahashi',
    album: 'Paper Lantern Tapes',
    bpm: 118,
    camelotKey: '7A', // D Minor (-1 step from 8A)
    duration: 48,
    rootHz: 293.66,
    isMajor: false,
    palette: ['#FF75A0', '#18181B', '#F59E0B'],
    lyrics: [
      { startTime: 0, endTime: 8.1, text: '真夜中の雨がネオンを濡らす', translation: 'Midnight rain wets the neon signs' },
      { startTime: 8.1, endTime: 16.2, text: '静かなビートが心に響く', translation: 'A quiet beat resonates in the heart' },
      { startTime: 16.2, endTime: 24.4, text: '遠い記憶をレコードに乗せて', translation: 'Placing distant memories onto the vinyl record' },
      { startTime: 24.4, endTime: 32.5, text: '夜風が運ぶ優しいメロディ', translation: 'A gentle melody carried by the night breeze' },
      { startTime: 32.5, endTime: 40.6, text: '星のない空でも光は揺れる', translation: 'Even in a starless sky the lights still shimmer' },
      { startTime: 40.6, endTime: 48.0, text: '朝が来るまでこのまま踊ろう', translation: 'Let us keep swaying like this until morning comes' },
    ],
  },
];

const wavCache = new Map<string, Buffer>();

export function getDemoSpec(id: string): DemoTrackSpec | undefined {
  return DEMO_TRACKS.find((d) => d.id === id);
}

export function buildDemoTrackObject(spec: DemoTrackSpec, index = 0): Track {
  const encodedTitle = encodeURIComponent(spec.title);
  const encodedArtist = encodeURIComponent(spec.artist);
  const c0 = encodeURIComponent(spec.palette[0]);
  const c1 = encodeURIComponent(spec.palette[1]);
  const c2 = encodeURIComponent(spec.palette[2]);

  return {
    id: spec.id,
    streamId: spec.id,
    source: 'demo',
    title: spec.title,
    artist: spec.artist,
    album: spec.album,
    duration: spec.duration,
    coverUrl: `/api/cover/artwork?title=${encodedTitle}&artist=${encodedArtist}&c0=${c0}&c1=${c1}&c2=${c2}`,
    bpm: spec.bpm,
    camelotKey: spec.camelotKey,
    addedAt: new Date(Date.now() - index * 86400_000).toISOString(),
    beatOffset: 0.0,
  };
}

/**
 * Synthesizes a rich stereo 22.05kHz 16-bit PCM WAV buffer with exact beat-locked kick,
 * offbeat hi-hat, sidechained warm seventh chords, and melodic arpeggio in the track's exact
 * BPM & Camelot musical key. Takes ~25ms once and caches in RAM for instant Range streaming.
 */
export function getOrRenderDemoWav(id: string): Buffer | null {
  const spec = getDemoSpec(id);
  if (!spec) return null;

  const cached = wavCache.get(id);
  if (cached) return cached;

  const sampleRate = 22050;
  const numChannels = 2;
  const bitsPerSample = 16;
  const totalSamples = Math.floor(spec.duration * sampleRate);
  const dataBytes = totalSamples * numChannels * (bitsPerSample / 8);
  const buffer = Buffer.allocUnsafe(44 + dataBytes);

  // RIFF WAV Header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM
  buffer.writeUInt16LE(1, 20); // Linear PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * 2, 28);
  buffer.writeUInt16LE(numChannels * 2, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);

  const beatDur = 60 / spec.bpm;
  const barDur = beatDur * 4;
  const semitone = (n: number) => spec.rootHz * Math.pow(2, n / 12);

  // 4-bar harmonic chord progression intervals
  const prog = spec.isMajor
    ? [
        [0, 4, 7, 11],
        [-3, 0, 4, 9],
        [-7, -3, 0, 4],
        [-5, -1, 2, 7],
      ]
    : [
        [0, 3, 7, 10],
        [-4, 0, 3, 7],
        [-2, 2, 5, 9],
        [-5, -2, 2, 7],
      ];

  let prng = 0x12345678;
  const nextNoise = () => {
    prng ^= prng << 13;
    prng ^= prng >>> 17;
    prng ^= prng << 5;
    return ((prng & 0xffff) / 32768) - 1;
  };

  let offset = 44;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const beatPos = (t % beatDur) / beatDur; // 0..1 within beat
    const beatIndex = Math.floor(t / beatDur);
    const barIndex = Math.floor(t / barDur);
    const chord = prog[barIndex % prog.length]!;

    // Song arrangement envelope (intro -> full groove -> outro)
    const introEnv = Math.min(1, t / (barDur * 1.5));
    const outroStart = spec.duration - barDur * 2;
    const outroEnv = t > outroStart ? Math.max(0.22, 1 - (t - outroStart) / (barDur * 2.4)) : 1;

    // 1. Punchy 4-on-the-floor Kick Drum
    const kickTime = t % beatDur;
    let kick = 0;
    if (kickTime < 0.19) {
      const kFreq = 48 + 115 * Math.exp(-kickTime * 38);
      const kEnv = Math.exp(-kickTime * 16);
      kick = Math.sin(2 * Math.PI * kFreq * kickTime) * kEnv * 0.68;
    }

    // 2. Sidechain ducking pump triggered on every beat
    const sidechain = 0.28 + 0.72 * (1 - Math.exp(-beatPos * 4.5));

    // 3. Sub-bass following root of current chord
    const bassFreq = semitone(chord[0]! - 12);
    const subBass =
      Math.tanh(Math.sin(2 * Math.PI * bassFreq * t) * 1.6) *
      0.32 *
      sidechain *
      introEnv;

    // 4. Lush stereo detuned pad chord
    let padL = 0;
    let padR = 0;
    for (let c = 0; c < chord.length; c++) {
      const f = semitone(chord[c]!);
      padL += Math.sin(2 * Math.PI * (f * 0.998) * t + c * 0.7);
      padR += Math.sin(2 * Math.PI * (f * 1.002) * t + c * 1.1);
    }
    padL = (padL / 4) * 0.24 * sidechain * outroEnv;
    padR = (padR / 4) * 0.24 * sidechain * outroEnv;

    // 5. Crisp 16th-note melodic pluck arpeggio
    const stepDur = beatDur / 4;
    const stepIdx = Math.floor(t / stepDur);
    const stepTime = t % stepDur;
    const arpFreq = semitone(chord[stepIdx % chord.length]! + 12);
    const arpEnv = Math.exp(-stepTime * 14) * introEnv * outroEnv;
    const arpPan = 0.5 + 0.35 * Math.sin(t * 1.7);
    const arp = Math.sin(2 * Math.PI * arpFreq * t) * arpEnv * 0.16;

    // 6. Off-beat crisp hi-hat + clap on beats 2 & 4
    let hat = 0;
    const offBeatTime = (t + beatDur * 0.5) % beatDur;
    if (offBeatTime < 0.055 && t > barDur) {
      hat += nextNoise() * Math.exp(-offBeatTime * 65) * 0.13 * outroEnv;
    }
    if (beatIndex % 2 === 1 && kickTime < 0.08 && t > barDur * 2) {
      hat += nextNoise() * Math.exp(-kickTime * 35) * 0.14 * outroEnv;
    }

    const left = Math.max(-0.98, Math.min(0.98, kick + subBass + padL + arp * arpPan + hat));
    const right = Math.max(-0.98, Math.min(0.98, kick + subBass + padR + arp * (1 - arpPan) + hat));

    buffer.writeInt16LE(Math.round(left * 32767), offset);
    buffer.writeInt16LE(Math.round(right * 32767), offset + 2);
    offset += 4;
  }

  wavCache.set(id, buffer);
  return buffer;
}
