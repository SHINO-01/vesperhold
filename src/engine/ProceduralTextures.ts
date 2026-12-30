/**
 * Surface synthesis: height field -> albedo, tangent-space normal, roughness.
 * Pure arithmetic with no imports from the page, so it runs inside worker threads.
 */
import { fbm, hash2, valueNoise, worley, worleyOut } from './Prng.ts';

export interface Material {
  /** RGB albedo, height in alpha. */
  albedo: Uint8ClampedArray;
  /** Normal x, normal y, roughness, 255. */
  surface: Uint8ClampedArray;
}

/** Scratch texel written by the material functions. Heights and roughness are 0..1, colour 0..255. */
interface Texel { h: number; r: number; g: number; b: number; rough: number; /** Coverage. */ a: number }

type Rgb = readonly [number, number, number];
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const sat = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const step = (a: number, b: number, v: number): number => {
  const t = sat((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function tone(o: Texel, a: Rgb, b: Rgb, t: number): void {
  o.r = mix(a[0], b[0], t);
  o.g = mix(a[1], b[1], t);
  o.b = mix(a[2], b[2], t);
}
function tint(o: Texel, c: Rgb, t: number): void {
  o.r = mix(o.r, c[0], t);
  o.g = mix(o.g, c[1], t);
  o.b = mix(o.b, c[2], t);
}
function shade(o: Texel, k: number): void {
  o.r *= k;
  o.g *= k;
  o.b *= k;
}

interface Recipe {
  seed: number;
  /** Normal strength. */
  bump: number;
  /** u, v run 0..1 across the swatch. All noise periods must be integers. */
  at: (u: number, v: number, o: Texel, s: number) => void;
}

/** Irregular stone courses. Shared by the cobbles and the limestone paving. */
function stones(u: number, v: number, o: Texel, s: number, cells: number, gap: number, dome: number): number {
  const wx = (fbm(u * 9, v * 9, s + 5, 2, 9) - 0.5) * 0.35;
  const wy = (fbm(u * 9, v * 9, s + 6, 2, 9) - 0.5) * 0.35;
  worley(u * cells + wx, v * cells + wy, s, cells, 0.72);
  const edge = worleyOut.f2 - worleyOut.f1;
  const face = step(gap, gap + 0.2, edge);
  o.h = face * (0.62 + dome * step(0, 0.6, edge) + worleyOut.id * 0.16);
  return face;
}

const RECIPES: readonly Recipe[] = [
  { // DEEP: murky floodwater, no visible bed
    seed: 11, bump: 0.5,
    at: (u, v, o, s) => {
      const n = fbm(u * 5, v * 5, s, 4, 5);
      o.h = 0.1 + n * 0.12;
      tone(o, [22, 29, 28], [38, 46, 41], n);
      o.rough = 0.06;
    },
  },
  { // FLOOD: ankle water over drowned cobble
    seed: 23, bump: 0.5,
    at: (u, v, o, s) => {
      const face = stones(u, v, o, s, 22, 0.06, 0.1);
      const n = fbm(u * 6, v * 6, s + 3, 3, 6);
      tone(o, [34, 40, 37], [62, 68, 60], face * 0.6 + n * 0.4);
      o.h = 0.14 + o.h * 0.1;
      o.rough = 0.09 + n * 0.05;
    },
  },
  { // MUD
    seed: 37, bump: 2.1,
    at: (u, v, o, s) => {
      const n = fbm(u * 6, v * 6, s, 5, 6);
      const ruts = Math.abs(fbm(u * 4, v * 10, s + 9, 3, 4, 10) - 0.5) * 2;
      o.h = 0.25 + n * 0.4 + ruts * 0.12;
      tone(o, [58, 48, 38], [104, 90, 70], n);
      const wet = 1 - step(0.34, 0.5, n);
      tint(o, [42, 40, 35], wet * 0.75);
      o.rough = mix(0.88, 0.13, wet);
      if (hash2((u * 288) | 0, (v * 288) | 0, s) > 0.992) shade(o, 1.35);
    },
  },
  { // COBBLE: waterlogged setts
    seed: 41, bump: 0.7,
    at: (u, v, o, s) => {
      const face = stones(u, v, o, s, 38, 0.08, 0.2);
      const id = worleyOut.id;
      const grit = fbm(u * 40, v * 40, s + 2, 2, 40);
      tone(o, [88, 86, 80], [128, 121, 109], id * 0.7 + grit * 0.3);
      tint(o, [58, 52, 42], (1 - face) * 0.85);
      const moss = step(0.56, 0.72, fbm(u * 5, v * 5, s + 8, 4, 5));
      tint(o, [66, 72, 46], moss * (1 - face * 0.55) * 0.8);
      const wet = 1 - step(0.4, 0.52, fbm(u * 4, v * 4, s + 13, 3, 4));
      shade(o, 1 - wet * 0.25);
      o.h += grit * 0.06;
      o.rough = mix(0.72, 0.22, wet) + (1 - face) * 0.1;
    },
  },
  { // LIMESTONE: worn flagstones with dirt in the joints
    seed: 53, bump: 1.5,
    at: (u, v, o, s) => {
      const face = stones(u, v, o, s, 15, 0.035, 0.05);
      const id = worleyOut.id;
      const n = fbm(u * 18, v * 18, s + 4, 4, 18);
      o.h = face * (0.6 + id * 0.12) + n * 0.14;
      tone(o, [122, 118, 106], [156, 150, 136], id * 0.5 + n * 0.5);
      tint(o, [92, 85, 70], (1 - face) * 0.8);
      tint(o, [104, 98, 80], step(0.48, 0.7, fbm(u * 4, v * 4, s + 7, 4, 4)) * 0.6);
      o.rough = 0.72 - (1 - step(0.34, 0.44, fbm(u * 5, v * 5, s + 9, 3, 5))) * 0.35;
    },
  },
  { // OCHRE: dry grass in overcast light
    seed: 61, bump: 1.9,
    at: (u, v, o, s) => {
      const blade = valueNoise(u * 96, v * 30, s, 96, 30) * 0.6 + valueNoise(u * 54, v * 18, s + 2, 54, 18) * 0.4;
      const n = fbm(u * 5, v * 5, s + 4, 4, 5);
      o.h = 0.35 + blade * 0.4 + n * 0.15;
      tone(o, [72, 62, 44], [122, 106, 72], blade * 0.6 + n * 0.4);
      tint(o, [80, 80, 56], step(0.5, 0.72, n) * 0.4);
      tint(o, [92, 78, 58], (1 - step(0.3, 0.42, n)) * 0.7);
      o.rough = 0.95;
    },
  },
  { // ROAD: packed earth with stones pressed in
    seed: 71, bump: 1.8,
    at: (u, v, o, s) => {
      const n = fbm(u * 7, v * 7, s, 5, 7);
      worley(u * 44, v * 44, s + 1, 44, 1);
      const stone = worleyOut.id > 0.74 ? 1 - step(0.12, 0.42, worleyOut.f1) : 0;
      o.h = 0.35 + n * 0.3 + stone * 0.1;
      tone(o, [96, 82, 62], [136, 119, 92], n);
      tint(o, [128, 121, 106], stone * 0.45);
      const wet = 1 - step(0.33, 0.42, n);
      shade(o, 1 - wet * 0.35);
      o.rough = mix(0.9, 0.2, wet);
    },
  },
  { // SALT: cracked white crust
    seed: 83, bump: 2.6,
    at: (u, v, o, s) => {
      worley(u * 9 + fbm(u * 12, v * 12, s, 2, 12) * 0.5, v * 9 + fbm(u * 12, v * 12, s + 1, 2, 12) * 0.5, s, 9, 0.95);
      const e = worleyOut.f2 - worleyOut.f1;
      const id = worleyOut.id;
      const crack = 1 - step(0.02, 0.09, e);
      const lip = step(0.05, 0.12, e) * (1 - step(0.12, 0.28, e));
      const n = fbm(u * 22, v * 22, s + 3, 4, 22);
      o.h = 0.55 + lip * 0.22 + n * 0.14 - crack * 0.5;
      tone(o, [152, 147, 137], [190, 186, 176], n * 0.6 + id * 0.4);
      tint(o, [92, 80, 66], crack * 0.85);
      tint(o, [140, 126, 108], step(0.55, 0.75, fbm(u * 4, v * 4, s + 8, 4, 4)) * 0.6);
      o.rough = 0.66;
    },
  },
  { // BRINE: mirror-black pools
    seed: 97, bump: 0.35,
    at: (u, v, o, s) => {
      const n = fbm(u * 6, v * 6, s, 4, 6);
      o.h = 0.1 + n * 0.08;
      tone(o, [27, 24, 23], [50, 43, 37], n);
      const scum = step(0.63, 0.72, fbm(u * 14, v * 14, s + 5, 3, 14));
      tint(o, [128, 122, 110], scum * 0.4);
      o.rough = 0.05 + scum * 0.4;
    },
  },
  { // PEAT: black soil, needles, roots
    seed: 101, bump: 2.0,
    at: (u, v, o, s) => {
      const n = fbm(u * 6, v * 6, s, 5, 6);
      const needle = valueNoise(u * 70, v * 110, s + 4, 70, 110);
      const root = 1 - step(0.02, 0.07, Math.abs(fbm(u * 5, v * 5, s + 6, 3, 5) - 0.5));
      o.h = 0.3 + n * 0.35 + needle * 0.12 + root * 0.18;
      tone(o, [48, 41, 32], [82, 70, 52], n * 0.7 + needle * 0.3);
      tint(o, [96, 78, 58], root * 0.4);
      if (needle > 0.82) tint(o, [112, 84, 52], 0.4);
      o.rough = 0.92 - (1 - step(0.32, 0.4, n)) * 0.6;
    },
  },
  { // MOSS: olive cushions
    seed: 113, bump: 2.3,
    at: (u, v, o, s) => {
      worley(u * 18, v * 18, s, 18, 1);
      const cushion = 1 - sat(worleyOut.f1 * 1.2);
      const n = fbm(u * 6, v * 6, s + 2, 4, 6);
      const fuzz = valueNoise(u * 120, v * 90, s + 3, 120, 90);
      o.h = 0.3 + cushion * 0.4 + fuzz * 0.12;
      tone(o, [52, 57, 37], [96, 101, 66], cushion * 0.5 + n * 0.3 + fuzz * 0.2);
      tint(o, [118, 122, 104], step(0.66, 0.8, n) * 0.45);
      o.rough = 0.95;
    },
  },
  { // BASALT: matte black columns seen end-on
    seed: 127, bump: 3.0,
    at: (u, v, o, s) => {
      worley(u * 11, v * 11, s, 11, 0.6);
      const e = worleyOut.f2 - worleyOut.f1;
      const face = step(0.03, 0.14, e);
      const n = fbm(u * 16, v * 16, s + 1, 4, 16);
      o.h = face * (0.45 + worleyOut.id * 0.4) + n * 0.12;
      tone(o, [48, 47, 50], [82, 79, 79], n * 0.5 + worleyOut.id * 0.5);
      tint(o, [28, 26, 28], (1 - face) * 0.9);
      tint(o, [104, 66, 48], step(0.6, 0.8, fbm(u * 5, v * 5, s + 4, 4, 5)) * 0.45);
      o.rough = 0.8;
    },
  },
  { // IRON: oxide dust
    seed: 131, bump: 1.7,
    at: (u, v, o, s) => {
      const n = fbm(u * 6, v * 6, s, 5, 6);
      const drift = valueNoise(u * 10, v * 34, s + 3, 10, 34);
      o.h = 0.35 + n * 0.3 + drift * 0.18;
      tone(o, [84, 60, 48], [128, 90, 68], n * 0.7 + drift * 0.3);
      tint(o, [58, 54, 54], step(0.55, 0.75, fbm(u * 9, v * 9, s + 5, 3, 9)) * 0.6);
      o.rough = 0.97;
    },
  },
  { // PLANK: rotting oak dike boards, laid across the path
    seed: 139, bump: 2.8,
    at: (u, v, o, s) => {
      const boards = 24;
      const row = Math.floor(v * boards);
      const fy = Math.abs(v * boards - row - 0.5) * 2;
      const id = hash2(row, 1, s);
      const grain = fbm(u * 8 + id * 31, v * 72, s + 2, 3, 0);
      const gap = step(0.8, 0.95, fy);
      const seam = Math.min(Math.abs(u - 0), Math.abs(1 - u));
      const edge = step(0, 0.02, seam);
      o.h = (1 - gap) * (0.6 + id * 0.2) + grain * 0.16;
      tone(o, [76, 62, 47], [122, 103, 80], grain * edge * 0.6 + id * 0.4);
      tint(o, [28, 24, 20], gap * 0.92);
      tint(o, [72, 76, 54], step(0.58, 0.72, fbm(u * 6, v * 6, s + 8, 3, 6)) * 0.5);
      o.rough = 0.7;
    },
  },
  { // SLAG: glassy trench fill
    seed: 149, bump: 2.4,
    at: (u, v, o, s) => {
      const n = 1 - Math.abs(fbm(u * 6, v * 6, s, 5, 6) - 0.5) * 2;
      o.h = 0.05 + n * 0.35;
      tone(o, [30, 27, 30], [62, 54, 56], n);
      o.rough = 0.24;
    },
  },
  { // SCAR: ground the Dredge has already eaten
    seed: 157, bump: 2.6,
    at: (u, v, o, s) => {
      const n = fbm(u * 7, v * 7, s, 5, 7);
      const vein = 1 - step(0.015, 0.08, Math.abs(fbm(u * 6, v * 6, s + 4, 4, 6) - 0.5));
      o.h = 0.4 + n * 0.3 - vein * 0.35;
      tone(o, [44, 40, 46], [78, 71, 78], n);
      tint(o, [70, 50, 92], vein * 0.7);
      o.rough = mix(0.8, 0.25, vein);
    },
  },
];

/** Detail layers: the grain of cloth, wood, stone and hide. Colour is a multiplier around mid grey. */
export const L = {
  PLAIN: 0, CLOTH: 1, LEATHER: 2, SKIN: 3, METAL: 4, FUR: 5, WOOD: 6, BARK: 7,
  PLASTER: 8, MASONRY: 9, SHINGLE: 10, THATCH: 11, ROCK: 12, LEAF: 13, BONE: 14, SCALE: 15,
  /** Cut-out sprays: the surface alpha holds their outline. */
  NEEDLE: 16, SPRAY: 17, BLADES: 18, STRAND: 19,
} as const;
/** Metres covered by one repeat of each detail layer. */
export const LAYER_SIZE: readonly number[] = [1, 0.17, 0.24, 0.3, 0.5, 0.5, 1.6, 1.4, 2.4, 2.6, 2.2, 1.6, 2.2, 0.5, 0.8, 0.7, 1, 1, 1, 1];
export const DETAIL_COUNT = 20;

const grey = (o: Texel, k: number): void => {
  o.r = o.g = o.b = k;
};
/** Leaf positions for the two broadleaf sprays: x, y, angle, scale, shade. */
type Sprig = readonly (readonly [number, number, number, number, number])[];
const SPRAY: Sprig = Array.from({ length: 300 }, (_, i) => {
  const t = Math.sqrt(hash2(i, 1, 41));
  const a = hash2(i, 2, 41) * Math.PI * 2;
  return [0.5 + Math.cos(a) * t * 0.39, 0.5 + Math.sin(a) * t * 0.39, a + (hash2(i, 3, 41) - 0.5) * 1.6, 0.75 + hash2(i, 4, 41) * 0.5, hash2(i, 5, 41)] as const;
});
const WITHIES = 8;
/** Where one hanging withy runs across the card. */
const withy = (c: number, v: number): number => 0.08 + c * 0.12 + Math.sin(v * 4 + c * 2.3) * 0.022;
const STRAND: Sprig = Array.from({ length: 336 }, (_, i) => {
  const c = i % WITHIES;
  const y = (Math.floor(i / WITHIES) + hash2(i, 6, 43) * 0.8) / (336 / WITHIES);
  const e = Math.floor(i / WITHIES) % 2 ? 1 : -1;
  return [withy(c, y) + e * 0.011, 0.03 + y * 0.93, 1.57 + e * (0.28 + hash2(i, 7, 43) * 0.3), 0.75 + hash2(i, 4, 43) * 0.5, hash2(i, 5, 43)] as const;
});
function leaves(u: number, v: number, o: Texel, s: number, set: Sprig, long: number, wide: number): void {
  o.a = 0;
  o.h = 0;
  o.rough = 0.9;
  grey(o, 150);
  if (set === STRAND) {
    const c = Math.round((u - 0.08) / 0.12);
    if (c >= 0 && c < WITHIES && Math.abs(u - withy(c, v)) < 0.0032 * (1.2 - v)) {
      o.a = 1;
      o.r = 110; o.g = 96; o.b = 70;
    }
  }
  for (let i = 0; i < set.length; i++) {
    const [x, y, a, k, tone1] = set[i] as (typeof set)[number];
    const dx = u - x;
    const dy = v - y;
    if (dx * dx + dy * dy > long * long * 1.7) continue;
    const p = (dx * Math.cos(a) + dy * Math.sin(a)) / (long * k);
    const q = (-dx * Math.sin(a) + dy * Math.cos(a)) / (wide * k);
    if (p < -1 || p > 1) continue;
    const edge = (1 - p * p) * (1 - 0.35 * p) * (0.93 + 0.07 * Math.sin(p * 26));
    const d = Math.abs(q) / Math.max(edge, 0.001);
    if (d > 1) continue;
    o.a = 1;
    const vein = Math.abs((((p * 4 + Math.abs(q) * 0.9) % 1) + 1) % 1 - 0.5) * 2;
    o.h = 0.35 + (1 - d) * 0.25 + (i / set.length) * 0.35;
    grey(o, 104 + tone1 * 86 + (1 - d) * 18 + vein * 12 - (Math.abs(q) < 0.06 ? 26 : 0));
    if (hash2(i, 9, s) > 0.86) tint(o, [176, 150, 96], 0.55);
  }
}
const DETAILS: readonly Recipe[] = [
  { seed: 201, bump: 0.6, at: (u, v, o, s) => { const n = fbm(u * 8, v * 8, s, 4, 8); o.h = n; grey(o, 185 + n * 45); o.rough = 0.85; } },
  { // CLOTH: twill
    seed: 203, bump: 0.9, at: (u, v, o, s) => {
      const a = Math.abs(((u * 40 + v * 40) % 1) - 0.5) * 2;
      const thread = Math.abs(((v * 80) % 1) - 0.5) * 2;
      const n = fbm(u * 6, v * 6, s, 4, 6);
      o.h = a * 0.35 + thread * 0.2 + n * 0.45;
      grey(o, 170 + a * 18 + n * 24);
      o.rough = 0.96;
    },
  },
  { // LEATHER
    seed: 205, bump: 0.8, at: (u, v, o, s) => {
      worley(u * 34, v * 34, s, 34, 1);
      const e = step(0, 0.3, worleyOut.f2 - worleyOut.f1);
      const n = fbm(u * 5, v * 5, s + 1, 4, 5);
      o.h = e * 0.4 + n * 0.5;
      grey(o, 142 + e * 26 + n * 60);
      o.rough = 0.62 + n * 0.2;
    },
  },
  { // SKIN: pores and faint mottling
    seed: 207, bump: 0.1, at: (u, v, o, s) => {
      const n = fbm(u * 8, v * 8, s, 3, 8);
      const pore = valueNoise(u * 180, v * 180, s + 1, 180, 180);
      o.h = n * 0.3 + pore * 0.35;
      grey(o, 128 + n * 22 + pore * 8);
      o.r += 4 + n * 5;
      o.rough = 0.56 + pore * 0.12;
    },
  },
  { // METAL: hammered and scratched
    seed: 209, bump: 0.7, at: (u, v, o, s) => {
      worley(u * 9, v * 9, s, 9, 1);
      const scratch = valueNoise(u * 12, v * 150, s + 1, 12, 150);
      const rust = step(0.55, 0.78, fbm(u * 6, v * 6, s + 2, 4, 6));
      o.h = worleyOut.f1 * 0.5 + scratch * 0.12;
      grey(o, 190 + scratch * 40);
      tint(o, [142, 98, 72], rust * 0.55);
      o.rough = 0.36 + rust * 0.45;
    },
  },
  { // FUR: short strokes running down
    seed: 211, bump: 1.6, at: (u, v, o, s) => {
      const a = valueNoise(u * 64, v * 14, s, 64, 14);
      const b = valueNoise(u * 120, v * 26, s + 1, 120, 26);
      const n = fbm(u * 4, v * 4, s + 2, 3, 4);
      o.h = a * 0.55 + b * 0.35;
      grey(o, 128 + a * 56 + b * 26 + n * 34);
      o.rough = 0.92;
    },
  },
  { // WOOD: boards running along v
    seed: 213, bump: 2, at: (u, v, o, s) => {
      const boards = 8;
      const row = Math.floor(u * boards);
      const fx = Math.abs(u * boards - row - 0.5) * 2;
      const id = hash2(row, 3, s);
      const grain = fbm(u * 60, v * 5 + id * 9, s + 1, 3);
      const gap = step(0.88, 0.98, fx);
      const loop = step(0, 0.03, Math.min(v, 1 - v));
      o.h = (1 - gap) * (0.6 + id * 0.15) + grain * 0.25;
      grey(o, 130 + grain * loop * 70 + id * 36);
      shade(o, 1 - gap * 0.7);
      o.rough = 0.82;
    },
  },
  { // BARK
    seed: 215, bump: 1.9, at: (u, v, o, s) => {
      const w = fbm(u * 5, v * 5, s, 3, 5) * 0.5;
      const ridge = 1 - Math.abs(valueNoise((u + w * 0.12) * 16, v * 5, s + 1, 16, 5) - 0.5) * 2;
      const n = fbm(u * 20, v * 12, s + 2, 3, 20, 12);
      o.h = ridge * 0.7 + n * 0.3;
      grey(o, 112 + ridge * 48 + n * 60);
      tint(o, [118, 128, 92], step(0.6, 0.76, fbm(u * 4, v * 4, s + 5, 3, 4)) * 0.4);
      o.rough = 0.95;
    },
  },
  { // PLASTER: limewash with damp stains
    seed: 217, bump: 0.9, at: (u, v, o, s) => {
      const n = fbm(u * 7, v * 7, s, 5, 7);
      const stain = step(0.52, 0.74, fbm(u * 5, v * 2, s + 1, 4, 5, 2));
      const worn = step(0.6, 0.72, fbm(u * 3, v * 3, s + 6, 4, 3));
      const crack = (1 - step(0.002, 0.009, Math.abs(fbm(u * 5, v * 5, s + 2, 5, 5) - 0.5))) * step(0.5, 0.62, fbm(u * 2, v * 2, s + 7, 2, 2));
      const trowel = valueNoise(u * 14, v * 9, s + 8, 14, 9);
      o.h = 0.5 + n * 0.22 + trowel * 0.12 - worn * 0.18;
      grey(o, 190 + n * 40);
      tint(o, [156, 134, 104], worn * 0.5);
      tint(o, [148, 134, 108], stain * 0.45);
      shade(o, 1 - crack * 0.1);
      o.rough = 0.93;
    },
  },
  { // MASONRY: coursed blocks
    seed: 219, bump: 2.4, at: (u, v, o, s) => {
      const rows = 8;
      const r = Math.floor(v * rows);
      const uu = u * 5 + (r & 1) * 0.5 + (fbm(u * 6, v * 6, s, 2, 6) - 0.5) * 0.1;
      const c = Math.floor(uu);
      const fx = Math.min(uu - c, 1 - (uu - c)) * 1.6;
      const fy = Math.min(v * rows - r, 1 - (v * rows - r));
      const face = step(0.03, 0.12, Math.min(fx, fy));
      const id = hash2(((c % 5) + 5) % 5, r, s);
      const n = fbm(u * 24, v * 24, s + 1, 4, 24);
      o.h = face * (0.5 + id * 0.2) + n * 0.25;
      grey(o, 122 + id * 48 + n * 50);
      shade(o, 0.55 + face * 0.45);
      tint(o, [112, 122, 86], step(0.58, 0.74, fbm(u * 4, v * 4, s + 3, 4, 4)) * 0.35);
      o.rough = 0.88;
    },
  },
  { // SHINGLE: overlapping slates
    seed: 221, bump: 2.8, at: (u, v, o, s) => {
      const rows = 9;
      const r = Math.floor(v * rows);
      const fv = v * rows - r;
      const uu = u * 9 + (r & 1) * 0.5;
      const c = Math.floor(uu);
      const fx = Math.abs(uu - c - 0.5) * 2;
      const id = hash2(((c % 9) + 9) % 9, r, s);
      const n = fbm(u * 22, v * 22, s + 1, 3, 22);
      const gap = step(0.86, 0.97, fx);
      o.h = (1 - fv) * 0.55 * (1 - gap) + id * 0.18 + n * 0.1;
      grey(o, 118 + id * 62 + n * 34);
      shade(o, (1 - gap * 0.5) * (0.62 + 0.38 * step(0, 0.22, 1 - fv)));
      tint(o, [106, 118, 80], step(0.6, 0.76, fbm(u * 4, v * 4, s + 4, 4, 4)) * 0.45);
      o.rough = 0.78;
    },
  },
  { // THATCH: straw laid down the slope
    seed: 223, bump: 2.4, at: (u, v, o, s) => {
      const a = valueNoise(u * 90, v * 7, s, 90, 7);
      const b = valueNoise(u * 44, v * 4, s + 1, 44, 4);
      const course = (v * 4) % 1;
      const n = fbm(u * 5, v * 5, s + 2, 4, 5);
      o.h = a * 0.4 + b * 0.3 + course * 0.25;
      grey(o, 110 + a * 60 + b * 34 + n * 30);
      shade(o, 0.68 + 0.32 * step(0, 0.2, course));
      o.rough = 0.97;
    },
  },
  { // ROCK
    seed: 225, bump: 2.8, at: (u, v, o, s) => {
      const n = fbm(u * 5, v * 5, s, 5, 5);
      const crack = 1 - step(0.01, 0.07, Math.abs(fbm(u * 4, v * 4, s + 1, 4, 4) - 0.5));
      o.h = n * 0.8 - crack * 0.3;
      grey(o, 122 + n * 96);
      shade(o, 1 - crack * 0.35);
      tint(o, [120, 128, 92], step(0.6, 0.78, fbm(u * 6, v * 6, s + 2, 4, 6)) * 0.35);
      o.rough = 0.92;
    },
  },
  { // LEAF: a midrib and faint veins
    seed: 227, bump: 0.8, at: (u, v, o, s) => {
      const mid = 1 - step(0.01, 0.06, Math.abs(u - 0.5));
      const vein = Math.abs((((v + Math.abs(u - 0.5)) * 9) % 1) - 0.5) * 2;
      const n = fbm(u * 6, v * 6, s, 3, 6);
      o.h = mid * 0.4 + vein * 0.2 + n * 0.3;
      grey(o, 158 + vein * 18 + n * 50);
      o.rough = 0.8;
    },
  },
  { // BONE
    seed: 229, bump: 1.4, at: (u, v, o, s) => {
      const g = valueNoise(u * 40, v * 6, s, 40, 6);
      const n = fbm(u * 7, v * 7, s + 1, 4, 7);
      const pit = step(0.68, 0.8, fbm(u * 22, v * 22, s + 2, 2, 22));
      o.h = 0.5 + g * 0.2 + n * 0.2 - pit * 0.3;
      grey(o, 172 + g * 24 + n * 40 - pit * 60);
      o.rough = 0.74;
    },
  },
  { // SCALE
    seed: 231, bump: 2.6, at: (u, v, o, s) => {
      const rows = 12;
      const r = Math.floor(v * rows);
      const uu = u * 10 + (r & 1) * 0.5;
      const c = Math.floor(uu);
      const fx = (uu - c - 0.5) * 2;
      const fv = v * rows - r;
      const d = Math.sqrt(fx * fx + (1 - fv) * (1 - fv) * 0.9);
      const id = hash2(((c % 10) + 10) % 10, r, s);
      const dome = 1 - sat(d);
      o.h = dome * 0.8 + id * 0.1;
      grey(o, 96 + dome * 96 + id * 34);
      o.rough = 0.5 + (1 - dome) * 0.3;
    },
  },
  { // NEEDLE: a conifer frond, stem running up v
    seed: 233, bump: 1.4, at: (u, v, o, s) => {
      const x = u - 0.5;
      const ax = Math.abs(x);
      const side = x > 0 ? 1 : 0;
      o.a = 0;
      o.h = 0;
      o.rough = 0.8;
      grey(o, 150);
      const reach = 0.46 * Math.sin(Math.min(1, v * 1.25 + 0.12) * Math.PI) ** 0.6 * (1 - v * 0.35);
      if (ax < 0.009 * (1.2 - v) && v < 0.96) {
        o.a = 1;
        o.h = 0.6;
        o.r = 120; o.g = 92; o.b = 66;
        return;
      }
      // Side twigs, each a small comb of needles.
      const twigs = 15;
      const tv = (v - ax * 0.75) * twigs + side * 0.5;
      const n = Math.floor(tv);
      if (n < 0 || n >= twigs - 1) return;
      const jit = hash2(n, side, s);
      const off = (tv - n - 0.5) / twigs;
      const len = reach * (0.75 + jit * 0.35);
      if (ax > len) return;
      const comb = ax * 95 + Math.abs(off) * 60;
      const f = Math.abs((comb % 1) - 0.5) * 2;
      const wide = 0.03 * (1 - (ax / len) ** 2) + 0.003;
      if (Math.abs(off) < 0.0035 || (Math.abs(off) < wide && f < 0.62)) {
        o.a = 1;
        o.h = 0.3 + (1 - Math.abs(off) / wide) * 0.4;
        grey(o, 120 + hash2(Math.floor(comb), n, s + 1) * 70 + jit * 30);
      }
    },
  },
  { seed: 235, bump: 0.45, at: (u, v, o, s) => leaves(u, v, o, s, SPRAY, 0.036, 0.018) }, // SPRAY: broad leaves on a twig
  { // BLADES: a tuft of grass rooted at v = 0
    seed: 237, bump: 1.2, at: (u, v, o, s) => {
      o.a = 0;
      o.h = 0;
      o.rough = 0.85;
      grey(o, 150);
      for (let i = 0; i < 52; i++) {
        const top = 0.5 + hash2(i, 1, s) * 0.48;
        if (v > top) continue;
        const t = v / top;
        const x = 0.5 + (hash2(i, 2, s) - 0.5) * 0.24 + (hash2(i, 3, s) - 0.5) * 0.86 * t ** 1.7;
        const w = 0.0072 * (1 - t ** 2.2) * (0.7 + hash2(i, 4, s) * 0.6);
        const d = Math.abs(u - x);
        if (d > w) continue;
        o.a = 1;
        o.h = 0.4 + (1 - d / w) * 0.35 + hash2(i, 6, s) * 0.2;
        const k = 70 + t * 100 + hash2(i, 5, s) * 60;
        grey(o, k);
        o.r += 10 * t;
      }
    },
  },
  { seed: 239, bump: 0.5, at: (u, v, o, s) => leaves(u, v, o, s, STRAND, 0.034, 0.0085) }, // STRAND: hanging willow withies
];

/** `kind` 0 is a ground material covering 6x6 tiles, 1 a detail layer. */
export function synthesize(kind: 0 | 1, id: number, size: number): Material {
  const recipe = (kind === 0 ? RECIPES : DETAILS)[id];
  if (!recipe) throw new Error(`unknown material ${kind}:${id}`);
  const n = size * size;
  const height = new Float32Array(n);
  const albedo = new Uint8ClampedArray(n * 4);
  const surface = new Uint8ClampedArray(n * 4);
  const o: Texel = { h: 0, r: 0, g: 0, b: 0, rough: 1, a: 1 };
  for (let y = 0, i = 0; y < size; y++) {
    for (let x = 0; x < size; x++, i++) {
      o.a = 1;
      recipe.at(x / size, y / size, o, recipe.seed);
      const j = i * 4;
      height[i] = o.h;
      albedo[j] = o.r;
      albedo[j + 1] = o.g;
      albedo[j + 2] = o.b;
      albedo[j + 3] = sat(o.h) * 255;
      surface[j + 2] = sat(o.rough) * 255;
      surface[j + 3] = sat(o.a) * 255;
    }
  }
  if (kind === 1 && id > 15) outline(albedo, surface, size);
  // Slopes are measured per texel, so finer swatches need a proportionally stronger filter.
  sobel(height, size, size, recipe.bump * (size / 256), surface);
  return { albedo, surface };
}

/** Reach of the soft edge around a cut-out, in texels of a 512 swatch. */
const EDGE = 7;
/**
 * Turns the hard mask of a cut-out into distance from its edge, so leaves stay crisp and curved at any size,
 * and spreads their colour outward so no grey shows at the rim.
 */
function outline(albedo: Uint8ClampedArray, surface: Uint8ClampedArray, n: number): void {
  const reach = (EDGE * n) / 512;
  const on = new Uint8Array(n * n);
  for (let i = 0; i < on.length; i++) on[i] = (surface[i * 4 + 3] as number) > 127 ? 1 : 0;
  const far = (want: number): { d: Float32Array; from: Int32Array } => {
    const from = new Int32Array(n * n).fill(-1);
    const d = new Float32Array(n * n).fill(1e9);
    for (let i = 0; i < on.length; i++) if (on[i] === want) {
      d[i] = 0;
      from[i] = i;
    }
    const pull = (x: number, y: number, dx: number, dy: number): void => {
      const a = x + dx;
      const b = y + dy;
      if (a < 0 || b < 0 || a >= n || b >= n) return;
      const src = from[b * n + a] as number;
      if (src < 0) return;
      const i = y * n + x;
      const q = Math.hypot(x - (src % n), y - Math.floor(src / n));
      if (q < (d[i] as number)) {
        d[i] = q;
        from[i] = src;
      }
    };
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        pull(x, y, -1, 0); pull(x, y, 0, -1); pull(x, y, -1, -1); pull(x, y, 1, -1);
      }
      for (let x = n - 1; x >= 0; x--) pull(x, y, 1, 0);
    }
    for (let y = n - 1; y >= 0; y--) {
      for (let x = n - 1; x >= 0; x--) {
        pull(x, y, 1, 0); pull(x, y, 0, 1); pull(x, y, 1, 1); pull(x, y, -1, 1);
      }
      for (let x = 0; x < n; x++) pull(x, y, -1, 0);
    }
    return { d, from };
  };
  const out = far(1);
  const inside = far(0);
  for (let i = 0; i < on.length; i++) {
    const d = on[i] ? (inside.d[i] as number) - 0.5 : 0.5 - (out.d[i] as number);
    surface[i * 4 + 3] = sat(0.5 + d / (2 * reach)) * 255;
    const src = out.from[i] as number;
    if (on[i] || src < 0) continue;
    for (let c = 0; c < 3; c++) albedo[i * 4 + c] = albedo[src * 4 + c] as number;
  }
}

/** 3x3 Sobel filter on a wrapping tile. Writes normal x and y into the first two channels of `surface`. */
function sobel(height: Float32Array, w: number, h: number, strength: number, surface: Uint8ClampedArray): void {
  for (let y = 0; y < h; y++) {
    const yu = (y > 0 ? y - 1 : h - 1) * w;
    const yd = (y < h - 1 ? y + 1 : 0) * w;
    const yc = y * w;
    for (let x = 0; x < w; x++) {
      const xl = x > 0 ? x - 1 : w - 1;
      const xr = x < w - 1 ? x + 1 : 0;
      const tl = height[yu + xl] as number;
      const tr = height[yu + xr] as number;
      const bl = height[yd + xl] as number;
      const br = height[yd + xr] as number;
      const gx = tr + 2 * (height[yc + xr] as number) + br - (tl + 2 * (height[yc + xl] as number) + bl);
      const gy = bl + 2 * (height[yd + x] as number) + br - (tl + 2 * (height[yu + x] as number) + tr);
      const nx = -gx * strength;
      const ny = -gy * strength;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const j = (yc + x) * 4;
      surface[j] = (nx * inv * 0.5 + 0.5) * 255;
      surface[j + 1] = (ny * inv * 0.5 + 0.5) * 255;
    }
  }
}

/** Height priority when two materials meet: grass and stone sit over water and mud. Indexed by terrain id. */
export const BLEND_BIAS = new Float32Array([-0.25, -0.15, 0, 0.1, 0.12, 0, 0, 0, -0.2, 0, 0, 0, 0, 0.35, -0.2, 0]);
