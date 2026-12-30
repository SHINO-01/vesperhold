/** Deterministic random numbers and tileable noise. Same seed, same world, on every peer. */

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer lattice hash to [0, 1). Allocation free. */
export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ (seed | 0);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 32-bit FNV-1a, used to turn ids into seeds. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Value noise in [0, 1]. `period` and `periodY` wrap the lattice (0 disables wrapping). */
export function valueNoise(x: number, y: number, seed: number, period = 0, periodY = period): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  let x0 = xi;
  let y0 = yi;
  let x1 = xi + 1;
  let y1 = yi + 1;
  if (period > 0) {
    x0 = mod(x0, period);
    x1 = mod(x1, period);
    y0 = mod(y0, periodY);
    y1 = mod(y1, periodY);
  }
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  const top = a + (b - a) * u;
  return top + (c + (d - c) * u - top) * v;
}

/** Fractal Brownian motion in [0, 1]. Tileable when `period` is given. */
export function fbm(x: number, y: number, seed: number, octaves: number, period = 0, periodY = period): number {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * f, y * f, seed + o * 1013, period * f, periodY * f);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** Result slots for `worley`: nearest distance, second distance, id of the nearest cell. */
export const worleyOut = { f1: 0, f2: 0, id: 0 };

/** Cellular noise. Writes into `worleyOut` so callers in tight loops allocate nothing. */
export function worley(x: number, y: number, seed: number, period = 0, jitter = 1): void {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let f1 = 9;
  let f2 = 9;
  let id = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = xi + ox;
      const cy = yi + oy;
      const hx = period > 0 ? mod(cx, period) : cx;
      const hy = period > 0 ? mod(cy, period) : cy;
      const px = cx + 0.5 + (hash2(hx, hy, seed) - 0.5) * jitter - x;
      const py = cy + 0.5 + (hash2(hx, hy, seed + 77) - 0.5) * jitter - y;
      const d = Math.sqrt(px * px + py * py);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = hash2(hx, hy, seed + 191);
      } else if (d < f2) f2 = d;
    }
  }
  worleyOut.f1 = f1;
  worleyOut.f2 = f2;
  worleyOut.id = id;
}
