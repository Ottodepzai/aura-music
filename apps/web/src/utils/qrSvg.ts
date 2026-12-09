/**
 * Zero-dependency ISO/IEC 18004 QR Code Matrix & SVG Path Encoder (Versions 1..6, ECC Level L, Byte Mode).
 * Generates 100% offline, scannable QR codes for LAN Wi-Fi Mobile Connect URLs (iOS & Android).
 */

interface QrVersionSpec {
  ver: number;
  size: number;
  totalCodewords: number;
  ecCodewords: number;
  dataCodewords: number;
  alignment: number[];
}

const VERSION_SPECS: QrVersionSpec[] = [
  { ver: 1, size: 21, totalCodewords: 26, ecCodewords: 7, dataCodewords: 19, alignment: [] },
  { ver: 2, size: 25, totalCodewords: 44, ecCodewords: 10, dataCodewords: 34, alignment: [6, 18] },
  { ver: 3, size: 29, totalCodewords: 70, ecCodewords: 15, dataCodewords: 55, alignment: [6, 22] },
  { ver: 4, size: 33, totalCodewords: 100, ecCodewords: 20, dataCodewords: 80, alignment: [6, 26] },
  { ver: 5, size: 37, totalCodewords: 134, ecCodewords: 26, dataCodewords: 108, alignment: [6, 30] },
  { ver: 6, size: 41, totalCodewords: 172, ecCodewords: 36, dataCodewords: 136, alignment: [6, 34] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function reedSolomonGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j]! ^= poly[j]!;
      next[j + 1]! ^= gfMul(poly[j]!, factor);
    }
    poly = next;
  }
  return poly;
}

function computeReedSolomon(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = reedSolomonGenerator(ecLen);
  const rem = new Uint8Array(ecLen);
  for (const byte of data) {
    const lead = byte ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) {
      rem[j]! ^= gfMul(gen[j + 1]!, lead);
    }
  }
  return rem;
}

function interleaveBlocksVer6(data: Uint8Array): Uint8Array {
  // Version 6-L uses 2 blocks of (68 data, 18 EC) codewords interleaved
  const b1Data = data.subarray(0, 68);
  const b2Data = data.subarray(68, 136);
  const b1Ec = computeReedSolomon(b1Data, 18);
  const b2Ec = computeReedSolomon(b2Data, 18);
  const out = new Uint8Array(172);
  let ptr = 0;
  for (let i = 0; i < 68; i++) {
    out[ptr++] = b1Data[i]!;
    out[ptr++] = b2Data[i]!;
  }
  for (let i = 0; i < 18; i++) {
    out[ptr++] = b1Ec[i]!;
    out[ptr++] = b2Ec[i]!;
  }
  return out;
}

export function encodeQrMatrix(text: string): boolean[][] {
  const utf8 = new TextEncoder().encode(text);
  const spec =
    VERSION_SPECS.find((s) => utf8.length + 2 <= s.dataCodewords) ??
    VERSION_SPECS[VERSION_SPECS.length - 1]!;
  const maxBytes = Math.min(utf8.length, spec.dataCodewords - 2);
  const payload = utf8.subarray(0, maxBytes);

  // Bit buffer: Mode 0100 (4 bits) + Length (8 bits for V1..9) + Payload + Terminator
  const bits: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const b of payload) pushBits(b, 8);

  const totalDataBits = spec.dataCodewords * 8;
  pushBits(0, Math.min(4, totalDataBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < totalDataBits) {
    pushBits(padBytes[padIdx % 2]!, 8);
    padIdx++;
  }

  const dataBytes = new Uint8Array(spec.dataCodewords);
  for (let i = 0; i < spec.dataCodewords; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b]!;
    dataBytes[i] = v;
  }

  let allCodewords: Uint8Array;
  if (spec.ver === 6) {
    allCodewords = interleaveBlocksVer6(dataBytes);
  } else {
    const ec = computeReedSolomon(dataBytes, spec.ecCodewords);
    allCodewords = new Uint8Array(spec.totalCodewords);
    allCodewords.set(dataBytes, 0);
    allCodewords.set(ec, spec.dataCodewords);
  }

  const N = spec.size;
  const modules: boolean[][] = Array.from({ length: N }, () => Array<boolean>(N).fill(false));
  const isFunc: boolean[][] = Array.from({ length: N }, () => Array<boolean>(N).fill(false));

  const setFunctionModule = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    modules[y]![x] = dark;
    isFunc[y]![x] = true;
  };

  const drawFinder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunctionModule(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  };

  drawFinder(3, 3);
  drawFinder(N - 4, 3);
  drawFinder(3, N - 4);

  // Timing patterns
  for (let i = 0; i < N; i++) {
    if (!isFunc[6]![i]) setFunctionModule(i, 6, i % 2 === 0);
    if (!isFunc[i]![6]) setFunctionModule(6, i, i % 2 === 0);
  }

  // Alignment patterns
  const align = spec.alignment;
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) {
        continue;
      }
      const cx = align[i]!;
      const cy = align[j]!;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setFunctionModule(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      if (!isFunc[8]![i]) setFunctionModule(i, 8, false);
      if (!isFunc[i]![8]) setFunctionModule(8, i, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunctionModule(N - 1 - i, 8, false);
    setFunctionModule(8, N - 1 - i, false);
  }
  setFunctionModule(8, N - 8, true);

  // Zigzag data bits placement + Mask 0 ((x + y) % 2 === 0)
  let bitIdx = 0;
  const totalBits = allCodewords.length * 8;
  for (let right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < N; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? N - 1 - vert : vert;
        if (!isFunc[y]![x]) {
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((allCodewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1) !== 0;
            bitIdx++;
          }
          if ((x + y) % 2 === 0) dark = !dark;
          modules[y]![x] = dark;
        }
      }
    }
  }

  // Format information for ECC Level L (01) + Mask 0 (000) -> BCH(15,5) ^ 0x5412 = 0x77c4
  // ISO/IEC 18004 Figure 25: bit 14 is MSB, bit 0 is LSB
  const formatBits = 0x77c4;
  const fBit = (idx: number) => ((formatBits >>> idx) & 1) !== 0;

  // Top-left copy: horizontal (0..5,7,8 , y=8) gets bits 14..7; vertical (x=8, y=7,5..0) gets bits 6..0
  for (let i = 0; i <= 5; i++) setFunctionModule(i, 8, fBit(14 - i));
  setFunctionModule(7, 8, fBit(8));
  setFunctionModule(8, 8, fBit(7));
  setFunctionModule(8, 7, fBit(6));
  for (let i = 0; i <= 5; i++) setFunctionModule(8, 5 - i, fBit(5 - i));

  // Bottom-left vertical (x=8, y=N-1..N-7) gets bits 14..8; Top-right horizontal (x=N-8..N-1, y=8) gets bits 7..0
  for (let i = 0; i < 7; i++) setFunctionModule(8, N - 1 - i, fBit(14 - i));
  for (let i = 0; i < 8; i++) setFunctionModule(N - 8 + i, 8, fBit(7 - i));
  setFunctionModule(8, N - 8, true);

  return modules;
}

export function buildQrSvgPath(text: string): { size: number; pathD: string } {
  const matrix = encodeQrMatrix(text);
  const n = matrix.length;
  const parts: string[] = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (matrix[y]![x]) {
        parts.push(`M${x},${y}h1v1h-1z`);
      }
    }
  }
  return { size: n, pathD: parts.join('') };
}
