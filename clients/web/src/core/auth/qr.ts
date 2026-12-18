/* Dependency-free QR Code encoder (byte mode, ECC level L, versions 1–10)
 * for offline TOTP enrollment. Pure TS, no DOM; returns a module matrix and
 * a compact SVG path. Follows ISO/IEC 18004 (Reed–Solomon GF(256), masks). */

const MIN_VERSION = 1;
const MAX_VERSION = 10;

/** Total raw codewords per version (data + EC), ECC level L. */
const RAW_CODEWORDS = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
/** Number of RS blocks and EC codewords per block, ECC level L. */
const NUM_BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2, 4];
const EC_PER_BLOCK = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18];
/** Alignment pattern center coordinates per version. */
const ALIGN_POSITIONS: number[][] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

export interface QrCode {
  version: number;
  size: number;
  /** modules[y][x] is true for a dark module. */
  modules: boolean[][];
}

function dataCapacityBytes(version: number): number {
  const index = version - 1;
  const totalData =
    RAW_CODEWORDS[index] - NUM_BLOCKS[index] * EC_PER_BLOCK[index];
  const countBits = version >= 10 ? 16 : 8;
  return totalData - Math.ceil((4 + countBits) / 8);
}

/** Append `length` bits of `value`, MSB first, into a byte array. */
class BitBuffer {
  private bytes: number[] = [];
  private length = 0;

  append(value: number, length: number): void {
    for (let i = length - 1; i >= 0; i--) {
      if ((this.length & 7) === 0) this.bytes.push(0);
      if ((value >>> i) & 1)
        this.bytes[this.bytes.length - 1] |= 1 << (7 - (this.length & 7));
      this.length++;
    }
  }

  appendByte(value: number): void {
    this.append(value & 0xff, 8);
  }

  toBytes(): number[] {
    return this.bytes.slice();
  }

  get bitLength(): number {
    return this.length;
  }
}

/** Build data codewords + EC blocks, interleaved, for a byte payload. */
function buildCodewords(payload: Uint8Array, version: number): number[] {
  const index = version - 1;
  const numBlocks = NUM_BLOCKS[index];
  const ecLen = EC_PER_BLOCK[index];
  const raw = RAW_CODEWORDS[index];
  const totalData = raw - numBlocks * ecLen;

  const bb = new BitBuffer();
  bb.append(0b0100, 4); // byte mode
  bb.append(payload.length, version >= 10 ? 16 : 8);
  for (let i = 0; i < payload.length; i++) bb.appendByte(payload[i]);
  // Terminator (up to 4 zero bits), then pad to a codeword boundary.
  const capacityBits = totalData * 8;
  bb.append(0, Math.min(4, capacityBits - bb.bitLength));
  while (bb.bitLength % 8 !== 0) bb.append(0, 1);
  const codewords = bb.toBytes();
  let padIndex = 0;
  const padBytes = [0xec, 0x11];
  while (codewords.length < totalData) {
    codewords.push(padBytes[padIndex & 1]);
    padIndex++;
  }

  const shortBlockLen = Math.floor(raw / numBlocks);
  const numShortBlocks = numBlocks - (raw % numBlocks);
  const shortDataLen = shortBlockLen - ecLen;
  const blocks: number[][] = [];
  let offset = 0;
  for (let b = 0; b < numBlocks; b++) {
    const len = b < numShortBlocks ? shortDataLen : shortDataLen + 1;
    blocks.push(codewords.slice(offset, offset + len));
    offset += len;
  }
  const ecc: number[][] = blocks.map((block) =>
    reedSolomonRemainder(block, ecLen),
  );

  const result: number[] = [];
  const longDataLen = shortDataLen + (numShortBlocks < numBlocks ? 1 : 0);
  for (let i = 0; i < longDataLen; i++) {
    for (let b = 0; b < numBlocks; b++) {
      if (i < blocks[b].length) result.push(blocks[b][i]);
    }
  }
  for (let i = 0; i < ecLen; i++) {
    for (let b = 0; b < numBlocks; b++) result.push(ecc[b][i]);
  }
  return result;
}

/* ---------------------------- Reed–Solomon ---------------------------- */

function gfMultiply(a: number, b: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((b >>> i) & 1) * a;
  }
  return z & 0xff;
}

function rsDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

function reedSolomonRemainder(data: number[], degree: number): number[] {
  const divisor = rsDivisor(degree);
  const result = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ (result.shift() as number);
    result.push(0);
    for (let i = 0; i < degree; i++)
      result[i] ^= gfMultiply(divisor[i], factor);
  }
  return result;
}

/* ----------------------------- Matrix build --------------------------- */

interface Canvas {
  size: number;
  modules: boolean[][];
  isFunction: boolean[][];
}

function makeCanvas(version: number): Canvas {
  const size = version * 4 + 17;
  return {
    size,
    modules: Array.from({ length: size }, () =>
      new Array<boolean>(size).fill(false),
    ),
    isFunction: Array.from({ length: size }, () =>
      new Array<boolean>(size).fill(false),
    ),
  };
}

function setFunction(
  canvas: Canvas,
  x: number,
  y: number,
  dark: boolean,
): void {
  if (x < 0 || y < 0 || x >= canvas.size || y >= canvas.size) return;
  canvas.modules[y][x] = dark;
  canvas.isFunction[y][x] = true;
}

function drawFinder(canvas: Canvas, cx: number, cy: number): void {
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      setFunction(canvas, cx + dx, cy + dy, dist !== 2 && dist !== 4);
    }
  }
}

function drawAlignment(canvas: Canvas, cx: number, cy: number): void {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      setFunction(
        canvas,
        cx + dx,
        cy + dy,
        Math.max(Math.abs(dx), Math.abs(dy)) !== 1,
      );
    }
  }
}

function bchFormatBits(eclBits: number, mask: number): number {
  const data = (eclBits << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | (rem & 0x3ff)) ^ 0x5412;
}

function bchVersionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (version << 12) | (rem & 0xfff);
}

function drawFormatBits(canvas: Canvas, mask: number): void {
  const bits = bchFormatBits(0b01, mask); // ECC level L = 01
  const size = canvas.size;
  const bit = (i: number) => ((bits >>> i) & 1) !== 0;
  for (let i = 0; i <= 5; i++) setFunction(canvas, 8, i, bit(i));
  setFunction(canvas, 8, 7, bit(6));
  setFunction(canvas, 8, 8, bit(7));
  setFunction(canvas, 7, 8, bit(8));
  for (let i = 9; i < 15; i++) setFunction(canvas, 14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) setFunction(canvas, size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) setFunction(canvas, 8, size - 15 + i, bit(i));
  setFunction(canvas, 8, size - 8, true); // dark module
}

function maskBit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function penaltyScore(modules: boolean[][], size: number): number {
  let score = 0;
  // N1: runs of ≥5 same-color modules in rows/columns.
  for (let y = 0; y < size; y++) {
    let runColor = modules[y][0];
    let run = 1;
    for (let x = 1; x < size; x++) {
      if (modules[y][x] === runColor) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        runColor = modules[y][x];
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  // N2: 2×2 blocks of one color.
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y][x];
      if (
        c === modules[y][x + 1] &&
        c === modules[y + 1][x] &&
        c === modules[y + 1][x + 1]
      )
        score += 3;
    }
  }
  // N3: finder-like 1:1:3:1:1 pattern with 4 light modules on either side.
  const isFinder = (get: (i: number) => boolean, i: number): boolean => {
    if (
      get(i) &&
      !get(i + 1) &&
      get(i + 2) &&
      get(i + 3) &&
      get(i + 4) &&
      !get(i + 5) &&
      get(i + 6)
    ) {
      const lightBefore =
        i >= 4 && !get(i - 1) && !get(i - 2) && !get(i - 3) && !get(i - 4);
      const lightAfter =
        i + 10 < size &&
        !get(i + 7) &&
        !get(i + 8) &&
        !get(i + 9) &&
        !get(i + 10);
      return lightBefore || lightAfter;
    }
    return false;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x <= size - 7; x++) {
      if (isFinder((i) => modules[y][i], x)) score += 40;
    }
  }
  for (let x = 0; x < size; x++) {
    for (let y = 0; y <= size - 7; y++) {
      if (isFinder((i) => modules[i][x], y)) score += 40;
    }
  }
  // N4: dark/light balance.
  let dark = 0;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) if (modules[y][x]) dark++;
  const total = size * size;
  const k = Math.floor(Math.abs(dark * 20 - total * 10) / total);
  score += k * 10;
  return score;
}

function buildMatrix(codewords: number[], version: number): boolean[][] {
  const canvas = makeCanvas(version);
  const size = canvas.size;

  // Function patterns.
  drawFinder(canvas, 3, 3);
  drawFinder(canvas, size - 4, 3);
  drawFinder(canvas, 3, size - 4);
  for (let i = 8; i < size - 8; i++) {
    setFunction(canvas, 6, i, i % 2 === 0);
    setFunction(canvas, i, 6, i % 2 === 0);
  }
  const positions = ALIGN_POSITIONS[version - 1];
  for (let i = 0; i < positions.length; i++) {
    for (let j = 0; j < positions.length; j++) {
      const last = positions.length - 1;
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === last) ||
        (i === last && j === 0)
      )
        continue;
      drawAlignment(canvas, positions[i], positions[j]);
    }
  }
  // Reserve format areas via a temporary mask; real bits are written per mask.
  drawFormatBits(canvas, 0);
  // Version information for versions ≥ 7.
  if (version >= 7) {
    const bits = bchVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunction(canvas, a, b, dark);
      setFunction(canvas, b, a, dark);
    }
  }

  // Place data bits in the zigzag order (right to left, skipping column 6).
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!canvas.isFunction[y][x] && bitIndex < totalBits) {
          const bit =
            ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
          canvas.modules[y][x] = bit;
          bitIndex++;
        }
      }
    }
  }

  // Pick the lowest-penalty mask.
  let best: boolean[][] | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = canvas.modules.map((row) => row.slice());
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!canvas.isFunction[y][x] && maskBit(mask, x, y))
          candidate[y][x] = !candidate[y][x];
      }
    }
    const masked: Canvas = {
      size,
      modules: candidate,
      isFunction: canvas.isFunction,
    };
    drawFormatBitsOn(masked, mask);
    const score = penaltyScore(candidate, size);
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best ?? canvas.modules;
}

/** Write format bits for a mask into an already-masked candidate matrix. */
function drawFormatBitsOn(target: Canvas, mask: number): void {
  const bits = bchFormatBits(0b01, mask);
  const size = target.size;
  const bit = (i: number) => ((bits >>> i) & 1) !== 0;
  const cells: Array<[number, number, number]> = [];
  for (let i = 0; i <= 5; i++) cells.push([8, i, i]);
  cells.push([8, 7, 6], [8, 8, 7], [7, 8, 8]);
  for (let i = 9; i < 15; i++) cells.push([14 - i, 8, i]);
  for (let i = 0; i < 8; i++) cells.push([size - 1 - i, 8, i]);
  for (let i = 8; i < 15; i++) cells.push([8, size - 15 + i, i]);
  for (const [x, y, i] of cells) target.modules[y][x] = bit(i);
  target.modules[size - 8][8] = true;
}

/**
 * Encode text as a QR symbol with ECC level L.
 * Returns null if the payload exceeds version 10 (271 bytes).
 */
export function encodeQr(text: string): QrCode | null {
  const payload = new TextEncoder().encode(text);
  let version = MIN_VERSION;
  for (; version <= MAX_VERSION; version++) {
    if (payload.length <= dataCapacityBytes(version)) break;
  }
  if (version > MAX_VERSION) return null;
  const codewords = buildCodewords(payload, version);
  const modules = buildMatrix(codewords, version);
  return { version, size: modules.length, modules };
}

/** Compact SVG path (`M x y h n v1 h -n z` runs) for the dark modules. */
export function qrSvgPath(qr: QrCode): string {
  let d = "";
  for (let y = 0; y < qr.size; y++) {
    let x = 0;
    while (x < qr.size) {
      if (!qr.modules[y][x]) {
        x++;
        continue;
      }
      let run = 1;
      while (x + run < qr.size && qr.modules[y][x + run]) run++;
      d += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return d;
}

/** Build a standalone SVG string (used by tests and copy/export helpers). */
export function qrSvg(qr: QrCode, label = "QR code"): string {
  const quiet = 4;
  const dim = qr.size + quiet * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" role="img" aria-label="${label}"><rect width="${dim}" height="${dim}" fill="#fff"/><path transform="translate(${quiet} ${quiet})" d="${qrSvgPath(qr)}" fill="#000"/></svg>`;
}
