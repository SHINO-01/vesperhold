/** Everything that stands still: trees, plants, houses, landmarks. Metres, south-facing, origin at the middle of the footprint. */
import type { BufferGeometry } from 'three';
import type { C3 } from '../../game/content/looks.ts';
import type { FloraId } from '../../game/content/flora.ts';
import type { PropKind } from '../../game/World.ts';
import { hash2 } from '../Prng.ts';
import { L } from '../ProceduralTextures.ts';
import { type Ring, Shape } from '../Shape.ts';
import { saltStatue } from './statue.ts';

export interface Glow { x: number; h: number; y: number; r: number; color: number; power: number; halo: number; flicker: number; /** Flame size; 0 for a still light. */ fire: number }
/** Grown or fallen things, which may face any way and vary in size. */
export const SOLO: ReadonlySet<PropKind> = new Set<PropKind>(['cedar', 'deadtree', 'willow', 'oak', 'vine', 'rock', 'obsidian', 'saltrock', 'stump', 'reeds', 'tussock', 'saltbound']);

const TAU = Math.PI * 2;
const mul = (c: C3, k: number): C3 => [c[0] * k, c[1] * k, c[2] * k];
const STONE: C3 = [132, 128, 118];
const OAK: C3 = [96, 76, 56];
const TAR: C3 = [54, 45, 37];
const IRON: C3 = [92, 92, 92];
const ROPE: C3 = [140, 120, 88];
const FLAME: C3 = [255, 168, 78];

/* ------------------------------------------------------------------ trees */

interface Twig { x: number; y: number; z: number; dx: number; dy: number; dz: number }
/** Lowest a bough may hang at a distance from the trunk. The smallest tree still clears a tall traveller. */
const headroom = (x: number, z: number): number => 2.75 * Math.min(1, Math.max(0, (Math.hypot(x, z) - 0.3) / 0.5));
/** Grows a limb and its children. Tips are collected so leaves can be hung on them. */
function limb(s: Shape, x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, r: number, depth: number, seed: number, bend: number, up: number, tips: Twig[], split = 3, top = depth): void {
  const rings: Ring[] = [];
  const n = depth > 1 ? 5 : 3;
  let px = x;
  let py = y;
  let pz = z;
  for (let i = 0; i <= n; i++) {
    rings.push({ x: px, y: py, z: pz, a: r * (1 - (i / n) * 0.45), b: r * (1 - (i / n) * 0.45) });
    if (i === n) break;
    const h = (k: number): number => hash2(seed * 7 + i, k, 311) - 0.5;
    dx += h(1) * bend;
    dy += h(2) * bend * 0.6 + up;
    dz += h(3) * bend;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    px += (dx * len) / n;
    py += (dy * len) / n;
    pz += (dz * len) / n;
    if (top > 1) py = Math.max(py, headroom(px, pz));
  }
  s.loft(rings, { seg: depth > 2 ? 10 : depth > 1 ? 7 : 5, capEnd: depth === 0, fold: depth > 2 ? (a) => 1 + 0.09 * Math.sin(a * 3 + seed) + 0.05 * Math.sin(a * 7) : undefined as never });
  if (depth === 0) {
    tips.push({ x: px, y: py, z: pz, dx, dy, dz });
    return;
  }
  for (let k = 0; k < split; k++) {
    const h = (m: number): number => hash2(seed * 13 + k, m, 733);
    // The trunk forks near its top, so nothing juts out at chest height.
    const at = rings[k === 0 ? n : depth === top ? n - (k % 2) : Math.max(1, n - 1 - ((k * 2) % n))] as Ring;
    const turn = h(1) * TAU + k * 2.2;
    const wide = 0.45 + h(2) * 0.55;
    const q = Math.hypot(dx, dz) + 0.2;
    limb(s, at.x ?? 0, at.y, at.z ?? 0, dx + Math.cos(turn) * wide, dy * (0.75 + q * 0.1) + (h(3) - 0.4) * 0.35, dz + Math.sin(turn) * wide, len * (0.6 + h(4) * 0.22), at.a * 0.72, depth - 1, seed * 3 + k + 1, bend, up, tips, split, top);
  }
  tips.push({ x: px, y: py, z: pz, dx, dy, dz });
}
function roots(s: Shape, r: number, n: number, seed: number, spread = 2.6): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + hash2(i, 1, seed);
    const l = r * (spread + hash2(i, 2, seed) * 1.6);
    s.loft([
      { x: Math.cos(a) * r * 0.55, y: r * 1.5, z: Math.sin(a) * r * 0.55, a: r * 0.42, b: r * 0.42 }, { x: Math.cos(a) * r * 1.2, y: r * 0.42, z: Math.sin(a) * r * 1.2, a: r * 0.34, b: r * 0.34 },
      { x: Math.cos(a + 0.15) * l * 0.75, y: r * 0.05, z: Math.sin(a + 0.15) * l * 0.75, a: r * 0.2, b: r * 0.2 }, { x: Math.cos(a + 0.25) * l, y: -r * 0.35, z: Math.sin(a + 0.25) * l, a: r * 0.08, b: r * 0.08 },
    ], { seg: 6 });
  }
}

function cedar(s: Shape, v: number): void {
  const h = 9.5 + v * 1.7;
  const seed = 40 + v;
  s.shade(0, 2.5, 0.6).paint([72, 60, 50], L.BARK);
  const trunk: Ring[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    trunk.push({ x: Math.sin(t * 3 + v) * 0.12 * t, y: t * h - 0.3, z: Math.cos(t * 2.4 + v) * 0.1 * t, a: 0.27 * (1 - t) ** 0.85 + 0.015, b: 0.26 * (1 - t) ** 0.85 + 0.015 });
  }
  s.loft(trunk, { seg: 10, fold: (a) => 1 + 0.08 * Math.sin(a * 5) });
  roots(s, 0.27, 6, seed);
  s.noShade();
  // Bare snags low down, then living boughs to the top.
  for (let i = 0; i < 7; i++) {
    const a = hash2(i, 3, seed) * TAU;
    const y = 2.8 + hash2(i, 4, seed) * 1.1;
    s.rod(0, y, 0, Math.cos(a) * 0.8, y - 0.05 + hash2(i, 5, seed) * 0.2, Math.sin(a) * 0.8, 0.028, 0.006, 5);
  }
  const n = 58;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const y = 4.1 + (h - 4.5) * t ** 0.92;
    const a = i * 2.39996 + hash2(i, 6, seed) * 0.5;
    const len = (2.5 * (1 - t) ** 0.72 + 0.35) * (0.72 + hash2(i, 7, seed) * 0.5);
    const deep = 0.55 + 0.45 * t;
    s.paint([74 * deep, 90 * deep, 62 * deep], L.NEEDLE).wind(0.02 + 0.03 * t);
    const c = Math.cos(a);
    const d = Math.sin(a);
    const away: [number, number, number] = [c, 0.55, d];
    s.card(c * 0.08, y, d * 0.08, Math.PI / 2 - a, 0.12 - (1 - t) * 0.22, 0.25 * (hash2(i, 8, seed) - 0.5), len, len * 0.72 + 0.2, 0.32, away);
    s.card(c * 0.1, y - 0.06, d * 0.1, Math.PI / 2 - a + 0.35, -0.12 - (1 - t) * 0.2, 1.1, len * 0.86, len * 0.5 + 0.2, 0.3, away);
  }
  s.paint([82, 98, 68], L.NEEDLE).card(0, h - 1.1, 0, 0.4, 1.5, 0, 1.4, 0.5, 0.02).card(0, h - 1.1, 0, 2.0, 1.5, 0, 1.4, 0.5, 0.02).wind(0);
}

function oak(s: Shape, v: number): void {
  const seed = 70 + v;
  const tips: Twig[] = [];
  s.shade(0, 2, 0.6).paint([98, 84, 68], L.BARK);
  roots(s, 0.34, 7, seed);
  limb(s, 0, -0.3, 0, 0.06, 1, 0.03, 3.4, 0.36, 3, seed, 0.32, 0.08, tips, 4);
  s.noShade();
  const cy = 5.7;
  for (let i = 0; i < tips.length; i++) {
    const t = tips[i] as Twig;
    if (t.y < 3) continue;
    for (let k = 0; k < 3; k++) {
      const h = (m: number): number => hash2(i * 5 + k, m, seed);
      const out: [number, number, number] = [t.x, (t.y - cy) * 1.1 + 0.6, t.z];
      const lift = Math.min(1, Math.max(0, (t.y - 3) / 4));
      const sun = 0.5 + lift * 0.5;
      const turn = h(5) > 0.72;
      s.paint(turn ? [150 * sun, 118 * sun, 62 * sun] : [98 * sun, 104 * sun, 58 * sun], L.SPRAY).wind(0.05);
      const size = 1.35 + h(1) * 0.7;
      s.card(t.x - t.dx * 0.5, t.y - 0.2, t.z - t.dz * 0.5, h(2) * TAU, h(3) * 1.3 - 0.35, (h(4) - 0.5) * 1.6, size, size, 0.35, out);
    }
  }
  s.wind(0);
}

function willow(s: Shape, v: number): void {
  const seed = 90 + v;
  const tips: Twig[] = [];
  s.shade(0, 2, 0.6).paint([90, 82, 70], L.BARK);
  roots(s, 0.32, 7, seed, 3);
  limb(s, 0, -0.3, 0, 0.12, 1, -0.05, 3.3, 0.34, 2, seed, 0.4, 0.1, tips, 5);
  s.noShade();
  for (let i = 0; i < 120; i++) {
    const h = (m: number): number => hash2(i, m, seed);
    const t = tips[i % tips.length] as Twig;
    const a = Math.atan2(t.z, t.x) + (h(1) - 0.5) * 1.1;
    const q = Math.hypot(t.x, t.z) * (0.6 + h(2) * 0.55) + h(3) * 0.4;
    const y = Math.max(3.7, t.y) + h(4) * 0.5;
    // Curtains hang long at the rim, where they can be parted, and short near the trunk.
    const len = Math.min(y - 1, 1.9 + h(5) * 1.7);
    const sun = 0.62 + h(6) * 0.4;
    s.paint([112 * sun, 116 * sun, 72 * sun], L.STRAND).wind(0.16);
    s.card(Math.cos(a) * q, y, Math.sin(a) * q, h(7) * TAU, 0.1 - h(8) * 0.6, 0, len, 0.62, 0.8 - h(8) * 0.25, [Math.cos(a), 0.6, Math.sin(a)], 5);
  }
  s.wind(0);
}

function deadtree(s: Shape, v: number): void {
  const tips: Twig[] = [];
  s.shade(0, 1.5, 0.65).paint([150, 142, 128], L.BARK);
  roots(s, 0.22, 6, 110 + v);
  limb(s, 0, -0.25, 0, 0.16 - v * 0.12, 1, 0.08, 2.9, 0.23, 3, 111 + v * 5, 0.62, 0.02, tips, 3);
  s.noShade();
}

/* ------------------------------------------------------------------ stones and low growth */

function boulder(s: Shape, c: C3, a: number, h: number, seed: number, layer: number, x = 0, z = 0): void {
  s.paint(c, layer).ball(x, h * 0.32, z, a, h, a * 0.85, 18, 12, (dx, dy, dz) => {
    let k = 1;
    for (let i = 0; i < 9; i++) {
      // Planes cut from a ball make broken faces.
      const nx = hash2(i, 1, seed) * 2 - 1;
      const ny = hash2(i, 2, seed) * 1.6 - 0.6;
      const nz = hash2(i, 3, seed) * 2 - 1;
      const l = Math.hypot(nx, ny, nz) || 1;
      const d = (dx * nx + dy * ny + dz * nz) / l;
      const cut = 0.62 + hash2(i, 4, seed) * 0.25;
      if (d > cut) k = Math.min(k, cut / d);
    }
    return k;
  });
}
function reeds(s: Shape, v: number): void {
  for (let i = 0; i < 5; i++) {
    const a = hash2(i, 1, v + 7) * TAU;
    const q = hash2(i, 2, v + 7) * 0.35;
    s.paint([124, 116, 78], L.BLADES).wind(0.09).card(Math.cos(a) * q, -0.25, Math.sin(a) * q, a, 1.5, 0, 1.7 + hash2(i, 3, v) * 0.5, 0.95, 0.08, [0.2, 1, 0.2]);
  }
  for (let i = 0; i < 6; i++) {
    const x = (hash2(i, 4, v) - 0.5) * 0.7;
    const z = (hash2(i, 5, v) - 0.5) * 0.7;
    const h = 1.2 + hash2(i, 6, v) * 0.6;
    s.paint([112, 102, 66], L.PLAIN).wind(0.05).loft([{ x, y: -0.3, z, a: 0.008, b: 0.008 }, { x: x * 1.15, y: h, z: z * 1.15, a: 0.005, b: 0.005 }], { seg: 5 });
    s.paint([82, 56, 38], L.FUR).loft([{ x: x * 1.15, y: h, z: z * 1.15, a: 0.006, b: 0.006 }, { x: x * 1.15, y: h + 0.02, z: z * 1.15, a: 0.021, b: 0.021 }, { x: x * 1.16, y: h + 0.17, z: z * 1.16, a: 0.021, b: 0.021 }, { x: x * 1.16, y: h + 0.2, z: z * 1.16, a: 0.003, b: 0.003 }], { seg: 7 });
  }
  s.wind(0);
}
function tussock(s: Shape, v: number, biome: number): void {
  const c: C3 = biome === 0 ? [150, 132, 82] : biome === 2 ? [88, 94, 56] : [122, 114, 74];
  for (let i = 0; i < 9; i++) {
    const a = hash2(i, 1, v + 17) * TAU;
    const q = hash2(i, 2, v + 17) * 0.22;
    s.paint(mul(c, 0.75 + hash2(i, 4, v) * 0.4), L.BLADES).wind(0.05).card(Math.cos(a) * q, -0.05, Math.sin(a) * q, a, 1.1 + hash2(i, 5, v) * 0.4, 0, 0.62 + hash2(i, 3, v) * 0.35, 0.72, 0.35, [Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4]);
  }
  s.wind(0);
}

/* ------------------------------------------------------------------ carpentry and masonry */

interface Trade { wall: C3; wallL: number; base: C3; roof: C3; roofL: number; beam: C3; framed: boolean }
const TRADE: Record<number, Trade> = {
  0: { wall: [182, 172, 150], wallL: L.MASONRY, base: [150, 142, 126], roof: [92, 98, 108], roofL: L.SHINGLE, beam: [86, 68, 50], framed: false },
  1: { wall: [150, 140, 122], wallL: L.WOOD, base: [142, 134, 122], roof: [138, 122, 90], roofL: L.THATCH, beam: [118, 104, 86], framed: true },
  2: { wall: [84, 68, 52], wallL: L.WOOD, base: [104, 100, 88], roof: [104, 94, 66], roofL: L.THATCH, beam: [58, 46, 36], framed: true },
  3: { wall: [92, 86, 86], wallL: L.MASONRY, base: [70, 66, 68], roof: [88, 70, 62], roofL: L.SHINGLE, beam: [52, 44, 40], framed: false },
  4: { wall: [168, 158, 134], wallL: L.PLASTER, base: [116, 114, 104], roof: [96, 88, 78], roofL: L.SHINGLE, beam: [62, 50, 39], framed: true },
};
const trade = (biome: number): Trade => TRADE[biome] ?? (TRADE[4] as Trade);

/** Pitched roof with a sagging ridge, thick eaves, barge boards and gable walls. Ridge runs along x. */
function gable(s: Shape, t: Trade, x: number, z: number, w: number, d: number, y: number, rise: number, over: number, sag = 0.09): void {
  const hw = w / 2 + over * 0.8;
  const hd = d / 2 + over;
  const drop = (rise / (d / 2)) * over;
  const thick = t.roofL === L.THATCH ? 0.24 : 0.09;
  const ridge = (u: number): number => y + rise - Math.sin(u * Math.PI) * sag;
  for (const e of [1, -1]) {
    s.paint(t.roof, t.roofL);
    const run = Math.hypot(rise + drop, hd);
    const top = (u: number, v: number): readonly [number, number, number] => {
      const k = e > 0 ? u : 1 - u;
      const bump = (hash2(Math.round(k * 10), Math.round(v * 4), 5) - 0.5) * 0.035;
      return [x + (k * 2 - 1) * hw, y - drop + (ridge(k) - y + drop) * v + thick + bump, z + e * hd * (1 - v)];
    };
    s.sheet(10, 4, top, hw * 2, run);
    s.paint(mul(t.roof, 0.55), t.roofL === L.THATCH ? L.THATCH : L.WOOD);
    s.sheet(10, 1, (u, v) => { const p = top(u, 0); return [p[0], p[1] - thick * (1 - v), p[2]]; }, hw * 2, thick);
    s.sheet(10, 1, (u, v) => { const p = top(1 - u, v); return [p[0], p[1] - thick, p[2]]; }, hw * 2, run);
  }
  for (const e of [1, -1]) {
    const gx = x + (e * w) / 2;
    s.paint(t.wall, t.wallL);
    const a = [gx, y - 0.02, z + (e * d) / 2];
    const b = [gx, y - 0.02, z - (e * d) / 2];
    s.face(a, b, [gx, y + rise, z]);
    // Barge boards
    s.paint(t.beam, L.WOOD);
    const bx = x + e * hw;
    for (const f of [1, -1]) {
      s.push(bx, 0, z).loft([{ x: 0, y: y - drop - 0.06, z: f * (hd + 0.02), a: 0.035, b: 0.11 }, { x: 0, y: y + rise + thick * 0.4, z: 0, a: 0.035, b: 0.11 }], { seg: 4, sq: 8, capStart: true, capEnd: true }).pop();
    }
  }
  s.paint(mul(t.roof, 0.8), t.roofL).loft(Array.from({ length: 7 }, (_, i) => ({ x: x - hw + (i / 6) * hw * 2, y: ridge(i / 6) + thick + 0.015, z, a: 0.1, b: 0.13 })), { seg: 8, capStart: true, capEnd: true });
}
function beam(s: Shape, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w = 0.075): void {
  s.loft([{ x: x0, y: y0, z: z0, a: w, b: w }, { x: x1, y: y1, z: z1, a: w, b: w }], { seg: 4, sq: 9, capStart: true, capEnd: true });
}
/** Shuttered window with leaded panes. `lit` windows glow from a hearth behind them. */
function pane(s: Shape, x: number, y: number, z: number, ry: number, w: number, h: number, frame: C3, lit: number): void {
  s.push(x, y, z, ry);
  s.paint([40, 34, 28], L.WOOD).box(0, -h / 2, -0.02, w, h, 0.05);
  s.paint(lit > 0 ? [240, 166, 84] : [54, 62, 66], L.PLAIN).lit(lit).quad([-w * 0.45, -h * 0.45, 0.008], [w * 0.45, -h * 0.45, 0.008], [w * 0.45, h * 0.45, 0.008], [-w * 0.45, h * 0.45, 0.008]);
  s.paint(frame, L.WOOD).box(0, -h / 2 - 0.06, 0.03, w + 0.18, 0.07, 0.13).box(0, h / 2, 0.02, w + 0.14, 0.08, 0.1).box(-w / 2 - 0.03, -h / 2, 0.02, 0.07, h, 0.09).box(w / 2 + 0.03, -h / 2, 0.02, 0.07, h, 0.09);
  s.paint([48, 44, 40], L.METAL).box(0, -h / 2, 0.018, 0.022, h, 0.018);
  for (const k of [-0.17, 0.17]) s.box(0, h * k, 0.018, w, 0.02, 0.018);
  for (const e of [-1, 1]) s.paint(mul(frame, 1.15), L.WOOD).push(e * (w / 2 + 0.07), 0, 0.05, e * -0.45).box(e * w * 0.24, -h / 2, 0, w * 0.46, h, 0.035).pop();
  s.pop();
}
function door(s: Shape, x: number, z: number, w: number, h: number, wood: C3, base = 0): void {
  s.push(x, base, z);
  s.paint(mul(wood, 0.8), L.WOOD).box(0, 0, 0.0, w, h, 0.07);
  s.paint(mul(wood, 1.15), L.WOOD).box(-w / 2 - 0.06, 0, 0.03, 0.13, h + 0.05, 0.14).box(w / 2 + 0.06, 0, 0.03, 0.13, h + 0.05, 0.14).box(0, h, 0.04, w + 0.34, 0.15, 0.17, 1, true);
  s.paint(IRON, L.METAL);
  for (const y of [0.35, h - 0.4]) s.box(-0.06, y, 0.042, w * 0.8, 0.055, 0.012);
  s.ball(w * 0.34, h * 0.48, 0.055, 0.04, 0.04, 0.018, 10, 6);
  s.paint([126, 122, 112], L.ROCK).box(0, -0.12, 0.28, w + 0.5, 0.16, 0.55, 0.97);
  s.pop();
}
function chimney(s: Shape, c: C3, x: number, z: number, y0: number, y1: number, w: number): void {
  s.paint(c, L.MASONRY).box(x, y0, z, w, y1 - y0, w * 0.85, 0.93).box(x, y1, z, w * 1.12, 0.12, w * 0.98);
  s.paint([34, 30, 28], L.ROCK).box(x, y1 + 0.12, z, w * 0.62, 0.02, w * 0.5);
}
function walls(s: Shape, t: Trade, x: number, z: number, w: number, d: number, y0: number, y1: number, frame: boolean): void {
  s.shade(y0, y0 + 1.6, 0.7).paint(t.wall, t.wallL).box(x, y0, z, w, y1 - y0, d).noShade();
  if (!frame) return;
  s.paint(t.beam, L.WOOD);
  const hw = w / 2;
  const hd = d / 2;
  for (const e of [-1, 1]) for (const f of [-1, 1]) beam(s, x + e * hw, y0, z + f * hd, x + e * hw, y1, z + f * hd, 0.1);
  const bays = Math.max(2, Math.round(w / 1.35));
  for (const f of [-1, 1]) {
    const fz = z + f * (hd + 0.005);
    beam(s, x - hw, y0 + 0.06, fz, x + hw, y0 + 0.06, fz, 0.08);
    beam(s, x - hw, y1 - 0.06, fz, x + hw, y1 - 0.06, fz, 0.09);
    for (let i = 1; i < bays; i++) beam(s, x - hw + (w * i) / bays, y0, fz, x - hw + (w * i) / bays, y1, fz, 0.06);
    for (const e of [-1, 1]) beam(s, x + e * hw, y0 + 0.1, fz, x + e * (hw - w / bays), y1 - 0.1, fz, 0.05);
  }
  for (const e of [-1, 1]) {
    const gx = x + e * (hw + 0.005);
    beam(s, gx, y0 + 0.06, z - hd, gx, y0 + 0.06, z + hd, 0.08);
    beam(s, gx, y1 - 0.06, z - hd, gx, y1 - 0.06, z + hd, 0.09);
    beam(s, gx, y0, z, gx, y1, z, 0.06);
  }
}

function house(s: Shape, variant: number): void {
  const t = trade(variant % 5);
  const tall = variant >= 5;
  const w = 3.9;
  const d = 2.85;
  s.paint(t.base, L.MASONRY).box(0, -1.2, 0, w + 0.14, 1.65, d + 0.14, 0.985);
  const low = tall ? 2.55 : 2.45;
  walls(s, t, 0, 0, w, d, 0.42, low, t.framed);
  let top = low;
  if (tall) {
    // Upper floor leans out over the street on its joists.
    s.paint(t.beam, L.WOOD);
    for (let i = 0; i < 7; i++) beam(s, -w / 2 + 0.2 + i * ((w - 0.4) / 6), low + 0.02, -d / 2 - 0.12, -w / 2 + 0.2 + i * ((w - 0.4) / 6), low + 0.02, d / 2 + 0.3, 0.065);
    walls(s, t, 0, 0.08, w + 0.16, d + 0.3, low + 0.08, low + 2.1, t.framed);
    top = low + 2.1;
    pane(s, -1.05, low + 1.15, d / 2 + 0.25, 0, 0.62, 0.78, t.beam, 1.5);
    pane(s, 1.05, low + 1.15, d / 2 + 0.25, 0, 0.62, 0.78, t.beam, 0);
  }
  gable(s, t, 0, tall ? 0.08 : 0, tall ? w + 0.16 : w, tall ? d + 0.3 : d, top, tall ? 1.55 : 1.75, 0.38);
  door(s, tall ? -1.0 : 0.95, d / 2 + 0.03, 0.88, 1.88, t.beam, 0.12);
  pane(s, tall ? 0.85 : -0.85, 1.5, d / 2 + 0.03, 0, 0.72, 0.72, t.beam, 1.7);
  pane(s, w / 2 + 0.03, 1.5, 0.35, Math.PI / 2, 0.6, 0.66, t.beam, 0);
  pane(s, -w / 2 - 0.03, 1.5, -0.3, -Math.PI / 2, 0.6, 0.66, t.beam, 1.2);
  chimney(s, t.base, tall ? 1.35 : -1.3, -0.45, 1.5, top + 2.05, 0.62);
  s.paint([92, 70, 50], L.WOOD);
  // Lean-to of split firewood
  for (let i = 0; i < 15; i++) s.rod(w / 2 + 0.12 + (i % 3) * 0.02, 0.14 + Math.floor(i / 5) * 0.15, -1.25 + (i % 5) * 0.16, w / 2 + 0.5, 0.15 + Math.floor(i / 5) * 0.15, -1.25 + (i % 5) * 0.16, 0.07, 0.066, 6);
}

function tavern(s: Shape, biome: number): void {
  const t = trade(biome);
  const w = 5.9;
  const d = 3.8;
  s.paint(t.base, L.MASONRY).box(0, -1.2, 0, w + 0.16, 1.7, d + 0.16, 0.985);
  walls(s, t, 0, 0, w, d, 0.45, 2.75, t.framed);
  s.paint(t.beam, L.WOOD);
  for (let i = 0; i < 9; i++) beam(s, -w / 2 + 0.2 + i * ((w - 0.4) / 8), 2.78, -d / 2 - 0.1, -w / 2 + 0.2 + i * ((w - 0.4) / 8), 2.78, d / 2 + 0.36, 0.07);
  walls(s, t, 0, 0.1, w + 0.18, d + 0.36, 2.85, 4.95, true);
  gable(s, t, 0, 0.1, w + 0.18, d + 0.36, 4.95, 2.1, 0.42, 0.14);
  // Cross gable over the door
  s.push(0.6, 0, d / 2 + 0.2, Math.PI / 2);
  s.paint(t.wall, t.wallL).box(0, 4.4, 0, 0.6, 0.9, 1.7);
  gable(s, t, 0, 0, 1.0, 1.7, 5.2, 0.95, 0.22, 0.02);
  s.pop();
  pane(s, 0.6, 5.0, d / 2 + 0.52, 0, 0.6, 0.62, t.beam, 1.8);
  door(s, 0.6, d / 2 + 0.03, 1.1, 2.02, t.beam, 0.14);
  // Porch on two posts
  s.paint(t.beam, L.WOOD);
  for (const x of [-0.25, 1.45]) beam(s, x, 0, d / 2 + 0.95, x, 2.42, d / 2 + 0.95, 0.065);
  s.paint(t.roof, t.roofL).sheet(4, 2, (u, v) => [-0.5 + u * 2.2, 2.34 + v * 0.42 + 0.06, d / 2 + 1.18 - v * 1.15], 2.2, 1.2).sheet(4, 1, (u, v) => [-0.5 + u * 2.2, 2.32 + v * 0.08, d / 2 + 1.18], 2.2, 0.1);
  for (const [x, lit] of [[-1.05, 2.2], [-2.2, 2.0], [2.3, 2.2]] as const) pane(s, x, 1.62, d / 2 + 0.03, 0, 0.78, 0.86, t.beam, lit);
  for (const [x, lit] of [[-2.2, 1.4], [-1.0, 0], [2.2, 1.6]] as const) pane(s, x, 3.95, d / 2 + 0.31, 0, 0.66, 0.8, t.beam, lit);
  for (const e of [-1, 1]) {
    pane(s, e * (w / 2 + 0.03), 1.62, 0.4, (e * Math.PI) / 2, 0.7, 0.8, t.beam, e > 0 ? 1.8 : 0);
    pane(s, e * (w / 2 + 0.12), 3.95, 0.1, (e * Math.PI) / 2, 0.62, 0.74, t.beam, e > 0 ? 0 : 1.4);
  }
  chimney(s, t.base, -2.2, -0.6, 2, 7.9, 0.85);
  // Hanging sign
  s.paint(IRON, L.METAL).rod(-0.5, 3.05, d / 2 + 0.35, -0.5, 3.05, d / 2 + 1.25, 0.02, 0.02).rod(-0.5, 2.8, d / 2 + 0.36, -0.5, 3.04, d / 2 + 0.8, 0.012, 0.012);
  s.rod(-0.5, 3.05, d / 2 + 0.62, -0.5, 2.94, d / 2 + 0.62, 0.007).rod(-0.5, 3.05, d / 2 + 1.08, -0.5, 2.94, d / 2 + 1.08, 0.007);
  s.paint([92, 60, 40], L.WOOD).box(-0.5, 2.42, d / 2 + 0.85, 0.05, 0.52, 0.66);
  s.paint([196, 158, 84], L.METAL).ball(-0.468, 2.68, d / 2 + 0.85, 0.012, 0.15, 0.13, 16, 10);
  // Bench and barrels by the door
  s.paint(OAK, L.WOOD).box(-1.75, 0.38, d / 2 + 0.5, 1.5, 0.06, 0.34, 1, true).box(-2.35, 0, d / 2 + 0.5, 0.09, 0.38, 0.3).box(-1.15, 0, d / 2 + 0.5, 0.09, 0.38, 0.3);
  barrel(s, 2.65, d / 2 + 0.5, 0.9);
  barrel(s, 2.05, d / 2 + 0.42, 0.78);
}
function barrel(s: Shape, x: number, z: number, h: number): void {
  const r = h * 0.36;
  const rings: Ring[] = [];
  for (let i = 0; i <= 6; i++) rings.push({ x, y: (i / 6) * h, z, a: r * (0.84 + 0.16 * Math.sin((i / 6) * Math.PI)), b: r * (0.84 + 0.16 * Math.sin((i / 6) * Math.PI)) });
  s.paint([116, 88, 60], L.WOOD).loft(rings, { seg: 18 });
  s.paint([88, 66, 46], L.WOOD).loft([{ x, y: h - 0.03, z, a: r * 0.84, b: r * 0.84 }, { x, y: h - 0.028, z, a: 0.001, b: 0.001 }], { seg: 18 });
  s.paint(IRON, L.METAL);
  for (const k of [0.1, 0.3, 0.7, 0.9]) {
    const q = r * (0.845 + 0.16 * Math.sin(k * Math.PI));
    s.loft([{ x, y: k * h - 0.022, z, a: q, b: q }, { x, y: k * h + 0.022, z, a: q, b: q }], { seg: 18 });
  }
}
function crate(s: Shape, x: number, y: number, z: number, w: number, ry: number, c: C3): void {
  s.push(x, y, z, ry).paint(c, L.WOOD).box(0, 0, 0, w, w * 0.86, w);
  s.paint(mul(c, 0.72), L.WOOD);
  const k = w / 2 + 0.012;
  for (const e of [-1, 1]) for (const f of [-1, 1]) s.box(e * (k - 0.03), 0, f * (k - 0.03), 0.075, w * 0.875, 0.075);
  for (const e of [-1, 1]) for (const yy of [0.0, w * 0.86 - 0.07]) s.box(0, yy, e * k, w, 0.075, 0.03, 1, true).box(e * k, yy, 0, 0.03, 0.075, w);
  s.pop();
}
function lampGlass(s: Shape, x: number, y: number, z: number, k = 1): void {
  s.push(x, y, z, 0, 0, 0, k);
  s.paint([70, 62, 52], L.METAL).loft([{ y: 0, a: 0.085, b: 0.085 }, { y: 0.02, a: 0.095, b: 0.095 }, { y: 0.045, a: 0.08, b: 0.08 }], { seg: 6, capStart: true, capEnd: true });
  s.loft([{ y: 0.29, a: 0.09, b: 0.09 }, { y: 0.3, a: 0.115, b: 0.115 }, { y: 0.38, a: 0.045, b: 0.045 }, { y: 0.42, a: 0.012, b: 0.012 }], { seg: 6, capStart: true });
  for (let i = 0; i < 6; i++) s.rod(Math.cos((i / 6) * TAU) * 0.079, 0.04, Math.sin((i / 6) * TAU) * 0.079, Math.cos((i / 6) * TAU) * 0.088, 0.3, Math.sin((i / 6) * TAU) * 0.088, 0.007, 0.007, 4);
  s.paint(FLAME, L.PLAIN).lit(2.4).loft([{ y: 0.045, a: 0.068, b: 0.068 }, { y: 0.29, a: 0.076, b: 0.076 }], { seg: 6 });
  s.paint([255, 220, 150], L.PLAIN).lit(8).ball(0, 0.15, 0, 0.022, 0.06, 0.022, 8, 8);
  s.pop();
}

function tower(s: Shape, kind: 'wardtower' | 'belltower' | 'watchtower', v: number): void {
  if (kind === 'watchtower') {
    const t = trade(v);
    s.paint(t.beam, L.WOOD);
    const k = 0.86;
    for (const e of [-1, 1]) for (const f of [-1, 1]) beam(s, e * k, -0.6, f * k, e * k * 0.74, 5.2, f * k * 0.74, 0.1);
    for (const y of [1.2, 2.9]) {
      const q = k * (1 - (y / 5.2) * 0.26);
      for (const e of [-1, 1]) {
        beam(s, -q, y, e * q, q, y, e * q, 0.05);
        beam(s, e * q, y, -q, e * q, y, q, 0.05);
        beam(s, -q, y, e * q, q * 0.93, y + 1.65, e * q * 0.93, 0.04);
      }
    }
    s.box(0, 5.15, 0, 2.3, 0.1, 2.3);
    for (const e of [-1, 1]) {
      for (const y of [5.6, 6.05]) {
        beam(s, -1.1, y, e * 1.1, 1.1, y, e * 1.1, 0.04);
        beam(s, e * 1.1, y, -1.1, e * 1.1, y, 1.1, 0.04);
      }
      for (const f of [-1, 1]) beam(s, e * 1.08, 5.2, f * 1.08, e * 1.08, 7.2, f * 1.08, 0.06);
    }
    gable(s, t, 0, 0, 2.2, 2.2, 7.2, 0.95, 0.24, 0.03);
    for (let i = 0; i < 13; i++) s.paint(t.beam, L.WOOD).rod(-0.24, 0.4 + i * 0.37, 0.95 - i * 0.012, 0.24, 0.4 + i * 0.37, 0.95 - i * 0.012, 0.02, 0.02, 5);
    beam(s, -0.24, 0, 1.0, -0.24, 5.3, 0.85, 0.03);
    beam(s, 0.24, 0, 1.0, 0.24, 5.3, 0.85, 0.03);
    lampGlass(s, 0, 6.5, 0.9, 1.3);
    return;
  }
  if (kind === 'wardtower') {
    // Slender ashlar shaft crowned by a brass resonator
    s.shade(0, 2.5, 0.7).paint([178, 170, 150], L.MASONRY).loft([{ y: -1, a: 1.0, b: 1.0 }, { y: 0.5, a: 1.0, b: 1.0 }, { y: 0.6, a: 0.86, b: 0.86 }, { y: 6.2, a: 0.7, b: 0.7 }, { y: 6.35, a: 0.92, b: 0.92 }, { y: 6.7, a: 0.95, b: 0.95 }, { y: 6.72, a: 0.3, b: 0.3 }], { seg: 8 }).noShade();
    s.paint([166, 136, 78], L.METAL);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const c = Math.cos(a);
      const d = Math.sin(a);
      s.rod(c * 0.72, 6.7, d * 0.72, c * 0.55, 8.1, d * 0.55, 0.05, 0.035).rod(c * 0.55, 8.1, d * 0.55, 0, 8.9, 0, 0.035, 0.02);
    }
    for (const [y, r] of [[7.1, 0.68], [7.6, 0.62], [8.1, 0.56]] as const) {
      const ring: Ring[] = [];
      for (let i = 0; i <= 20; i++) ring.push({ x: Math.cos((i / 20) * TAU) * r, y, z: Math.sin((i / 20) * TAU) * r, a: 0.035, b: 0.035 });
      s.loft(ring, { seg: 7 });
    }
    s.paint([255, 214, 140], L.PLAIN).lit(3).ball(0, 7.55, 0, 0.17, 0.4, 0.17, 14, 12);
    door(s, 0, 0.98, 0.8, 1.8, [86, 68, 50], 0);
    return;
  }
  // Drowned belfry
  const t = trade(4);
  s.shade(0, 3, 0.62).paint([136, 134, 122], L.MASONRY).box(0, -1.2, 0, 2.9, 2.1, 2.9, 0.97).box(0, 0.9, 0, 2.62, 5.5, 2.62, 0.95).noShade();
  s.paint([150, 146, 132], L.ROCK).box(0, 6.3, 0, 2.72, 0.2, 2.72);
  for (const e of [-1, 1]) for (const f of [-1, 1]) s.paint([136, 134, 122], L.MASONRY).box(e * 1.02, 6.5, f * 1.02, 0.46, 1.75, 0.46);
  s.paint([150, 146, 132], L.ROCK).box(0, 8.22, 0, 2.66, 0.18, 2.66);
  s.paint(t.roof, t.roofL).loft([{ y: 8.38, a: 1.5, b: 1.5 }, { y: 8.44, a: 1.5, b: 1.5 }, { y: 9.6, a: 0.75, b: 0.75 }, { y: 11.2, a: 0.02, b: 0.02 }], { seg: 4, from: Math.PI / 4, to: Math.PI / 4 + TAU, capStart: true });
  if (v === 0 || v === 1) {
    s.paint([120, 104, 70], L.METAL).loft([{ y: 6.95, a: 0.46, b: 0.46 }, { y: 6.98, a: 0.47, b: 0.47 }, { y: 7.1, a: 0.37, b: 0.37 }, { y: 7.42, a: 0.29, b: 0.29 }, { y: 7.62, a: 0.2, b: 0.2 }, { y: 7.68, a: 0.03, b: 0.03 }], { seg: 24 });
    s.paint(TAR, L.WOOD);
    beam(s, -1.1, 7.8, 0, 1.1, 7.8, 0, 0.09);
  }
  door(s, 0, 1.36, 0.95, 2.0, TAR, 0.1);
  pane(s, 0, 4.6, 1.27, 0, 0.42, 1.0, [130, 126, 114], 0);
  for (const e of [-1, 1]) pane(s, e * 1.27, 3.6, 0, (e * Math.PI) / 2, 0.42, 1.0, [130, 126, 114], 0);
}

function outpost(s: Shape, biome: number): void {
  const t = trade(biome);
  s.paint(t.base, L.MASONRY).box(0, -1.2, 0, 4.0, 1.7, 2.95, 0.985);
  s.shade(0.4, 2, 0.72).paint(mul(t.base, 1.12), L.MASONRY).box(0, 0.45, 0, 3.8, 2.75, 2.75).noShade();
  // Battlements
  s.paint(mul(t.base, 1.05), L.MASONRY).box(0, 3.2, 0, 4.0, 0.25, 2.95);
  for (let i = 0; i < 6; i++) for (const f of [-1, 1]) s.box(-1.72 + i * 0.69, 3.45, f * 1.33, 0.4, 0.5, 0.28);
  for (let i = 0; i < 3; i++) for (const e of [-1, 1]) s.box(e * 1.86, 3.45, -0.7 + i * 0.7, 0.28, 0.5, 0.36);
  door(s, 0, 1.4, 1.05, 2.0, t.beam, 0.12);
  for (const e of [-1, 1]) {
    pane(s, e * 1.25, 1.85, 1.4, 0, 0.5, 0.62, t.beam, 1.6);
    // Banner
    s.paint([112, 40, 34], L.CLOTH).wind(0.03).sheet(5, 8, (u, v) => [e * 1.25 - 0.27 + u * 0.54, 3.15 - (1 - v) * (0.95 + (Math.abs(u - 0.5) < 0.2 ? 0 : 0.16)), 1.44 + Math.sin(u * 6 + v * 3) * 0.02], 0.54, 1).wind(0);
    s.paint(TAR, L.WOOD).rod(e * 1.25 - 0.32, 3.17, 1.45, e * 1.25 + 0.32, 3.17, 1.45, 0.022, 0.022);
  }
  s.paint([192, 158, 86], L.METAL);
  for (const e of [-1, 1]) s.ball(e * 1.25, 2.72, 1.465, 0.1, 0.1, 0.012, 14, 8);
  s.paint(OAK, L.WOOD);
  for (let i = 0; i < 4; i++) s.rod(1.62 + i * 0.07, 0.1, 1.72, 1.66 + i * 0.06, 2.1, 1.44, 0.018, 0.014, 6);
}

function sign(s: Shape, kind: 'board' | 'notice'): void {
  const w = kind === 'board' ? 1.7 : 0.86;
  s.paint(TAR, L.WOOD);
  for (const e of [-1, 1]) beam(s, e * (w / 2), -0.5, 0, e * (w / 2), 2.15, 0, 0.06);
  s.paint(OAK, L.WOOD).box(0, 0.8, 0, w, 1.05, 0.06, 1, true);
  s.paint([88, 80, 70], L.SHINGLE).sheet(3, 1, (u, v) => [-w / 2 - 0.2 + u * (w + 0.4), 2.02 + v * 0.26, 0.34 - v * 0.34], w, 0.45).sheet(3, 1, (u, v) => [w / 2 + 0.2 - u * (w + 0.4), 2.02 + v * 0.26, -0.34 + v * 0.34], w, 0.45);
  const n = kind === 'board' ? 7 : 3;
  for (let i = 0; i < n; i++) {
    const x = (hash2(i, 1, n) - 0.5) * (w - 0.4);
    const y = 1.0 + hash2(i, 2, n) * 0.5;
    s.paint([206, 192, 156], L.PLAIN, 0.8 + hash2(i, 3, n) * 0.2).push(x, y, 0.036 + i * 0.001, 0, 0, (hash2(i, 4, n) - 0.5) * 0.25).sheet(3, 3, (u, v) => [(u - 0.5) * 0.26, (v - 0.2) * 0.36, 0.012 * Math.sin(u * 3) * (1 - v)], 0.3, 0.4);
    s.paint([126, 34, 28], L.PLAIN).ball(0, 0.25, 0.012, 0.022, 0.022, 0.008, 10, 6).pop();
  }
}
function stall(s: Shape, biome: number): void {
  const cloth: C3 = ([[104, 52, 46], [150, 140, 116], [84, 92, 60], [138, 84, 48], [70, 88, 104]] as const)[biome] ?? [104, 52, 46];
  s.paint(OAK, L.WOOD);
  for (const e of [-1, 1]) {
    beam(s, e * 1.35, -0.4, 0.4, e * 1.35, 2.05, 0.4, 0.045);
    beam(s, e * 1.35, -0.4, -0.4, e * 1.35, 2.5, -0.4, 0.045);
  }
  s.box(0, 0.78, 0.12, 2.8, 0.06, 0.8, 1, true).box(0, 0, 0.46, 2.6, 0.78, 0.04, 1, true);
  s.paint(cloth, L.CLOTH).wind(0.02).sheet(12, 6, (u, v) => [-1.55 + u * 3.1, 2.02 + v * 0.55 - Math.sin(v * Math.PI) * 0.1 - Math.abs(Math.sin(u * Math.PI * 4)) * 0.025, 0.72 - v * 1.25], 3.1, 1.4);
  s.paint(mul(cloth, 0.8), L.CLOTH).sheet(24, 2, (u, v) => [-1.55 + u * 3.1, 2.02 - (1 - v) * (0.16 + 0.08 * Math.abs(Math.sin(u * Math.PI * 8))), 0.72 + 0.01 * Math.sin(u * 40)], 3.1, 0.25).wind(0);
  const goods: readonly C3[] = [[150, 74, 48], [136, 128, 70], [166, 140, 86], [96, 64, 52]];
  for (let b = 0; b < 4; b++) {
    const x = -1.05 + b * 0.7;
    s.paint([128, 102, 68], L.THATCH).loft([{ x, y: 0.84, z: 0.15, a: 0.2, b: 0.17 }, { x, y: 1.0, z: 0.15, a: 0.27, b: 0.23 }, { x, y: 1.01, z: 0.15, a: 0.24, b: 0.2 }, { x, y: 0.94, z: 0.15, a: 0.2, b: 0.16 }], { seg: 14 });
    for (let i = 0; i < 11; i++) s.paint(goods[b] as C3, L.SKIN, 0.75 + hash2(i, b, 3) * 0.4).ball(x + (hash2(i, 1, b) - 0.5) * 0.32, 0.98 + hash2(i, 2, b) * 0.07, 0.15 + (hash2(i, 3, b) - 0.5) * 0.26, 0.055, 0.052, 0.055, 9, 7);
  }
  s.paint(ROPE, L.CLOTH).ball(-1.0, 0.22, -0.15, 0.27, 0.32, 0.22, 14, 10, (x, y) => 1 - 0.35 * Math.max(0, y) ** 3 + 0.03 * Math.sin(x * 9));
}
function brazier(s: Shape, v: number): void {
  s.paint([78, 74, 70], L.METAL);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.4;
    s.rod(Math.cos(a) * 0.4, -0.1, Math.sin(a) * 0.4, Math.cos(a) * 0.17, 0.78, Math.sin(a) * 0.17, 0.028, 0.024, 7).rod(Math.cos(a) * 0.17, 0.78, Math.sin(a) * 0.17, Math.cos(a) * 0.36, 1.06, Math.sin(a) * 0.36, 0.024, 0.02, 7);
  }
  s.loft([{ y: 0.68, a: 0.1, b: 0.1 }, { y: 0.74, a: 0.24, b: 0.24 }, { y: 0.92, a: 0.37, b: 0.37 }, { y: 0.98, a: 0.38, b: 0.38 }, { y: 0.985, a: 0.34, b: 0.34 }, { y: 0.88, a: 0.28, b: 0.28 }], { seg: 24, capStart: true });
  for (let i = 0; i < 17; i++) {
    const hot = hash2(i, 5, v) > (v === 0 ? 0.55 : 0.35);
    s.paint(hot ? [255, 116, 44] : [46, 38, 34], L.ROCK).lit(hot ? 2.6 : 0).ball((hash2(i, 1, 9) - 0.5) * 0.46, 0.93 + hash2(i, 2, 9) * 0.06, (hash2(i, 3, 9) - 0.5) * 0.46, 0.07, 0.05, 0.065, 8, 6);
  }
  s.paint([62, 46, 36], L.BARK);
  for (let i = 0; i < 4; i++) s.rod(Math.cos(i * 1.7) * 0.24, 0.95, Math.sin(i * 1.7) * 0.24, -Math.cos(i * 1.7 + 0.6) * 0.12, 1.14, -Math.sin(i * 1.7 + 0.6) * 0.12, 0.036, 0.03, 6);
  s.paint([122, 118, 108], L.ROCK);
  for (let i = 0; i < 9; i++) boulder(s, [122, 118, 108], 0.13, 0.1, i + 60, L.ROCK, Math.cos((i / 9) * TAU) * 0.56, Math.sin((i / 9) * TAU) * 0.56);
}
function dragonbone(s: Shape, v: number): void {
  const c: C3 = [186, 176, 150];
  s.shade(-0.1, 1, 0.6).paint(c, L.BONE);
  if (v === 0) {
    const spine: Ring[] = [];
    for (let i = 0; i <= 9; i++) spine.push({ x: -1.6 + i * 0.36, y: 0.12 + Math.sin(i * 0.35) * 0.18, z: -0.1, a: 0.15 + (i % 2) * 0.05, b: 0.15 + (i % 2) * 0.05 });
    s.loft(spine, { seg: 9, capStart: true, capEnd: true });
    for (let i = 0; i < 6; i++) {
      const x = -1.3 + i * 0.5;
      const h = 1.7 + Math.sin(i * 0.7) * 0.75;
      for (const e of [-1, 1]) {
        if (hash2(i, e + 2, 4) < 0.18) continue;
        const rib: Ring[] = [];
        for (let k = 0; k <= 8; k++) {
          const a = (k / 8) * 2.3;
          rib.push({ x: x + k * 0.035, y: 0.1 + Math.sin(a) * h, z: -0.1 + e * (1 - Math.cos(a)) * 0.72, a: 0.075 * (1 - k * 0.085), b: 0.055 * (1 - k * 0.085) });
        }
        s.loft(rib, { seg: 7, capEnd: true });
      }
    }
  } else {
    // Skull, jaw sunk in the ground
    s.ball(0.3, 0.55, 0, 0.8, 0.52, 0.5, 26, 18, (x, y, z) => 1 + 0.12 * Math.sin(x * 5) * (y > 0 ? 1 : 0) - 0.42 * Math.exp(-(((x + 0.05) / 0.2) ** 2) - ((y - 0.3) / 0.24) ** 2) * (Math.abs(z) > 0.4 ? 1 : 0));
    s.loft([{ x: -0.2, y: 0.5, z: 0, a: 0.36, b: 0.36 }, { x: -0.8, y: 0.38, z: 0, a: 0.25, b: 0.26 }, { x: -1.35, y: 0.27, z: 0, a: 0.19, b: 0.21 }, { x: -1.6, y: 0.22, z: 0, a: 0.05, b: 0.08 }], { seg: 14, capEnd: true });
    for (const e of [-1, 1]) {
      const horn: Ring[] = [];
      for (let k = 0; k <= 7; k++) horn.push({ x: 0.7 + k * 0.16, y: 0.8 + Math.sin(k * 0.42) * 0.42, z: e * (0.26 + k * 0.055), a: 0.11 * (1 - k / 7.4), b: 0.11 * (1 - k / 7.4) });
      s.loft(horn, { seg: 8 });
      for (let k = 0; k < 7; k++) s.rod(-0.5 - k * 0.15, 0.24, e * 0.17, -0.52 - k * 0.15, 0.05, e * 0.18, 0.033, 0.003, 6);
    }
  }
  s.noShade();
}

function wyrm(s: Shape): void {
  const hide: C3 = [94, 76, 68];
  const belly: C3 = [132, 108, 88];
  s.shade(-0.2, 1.6, 0.55).paint(hide, L.SCALE);
  // The long body lies in a loose S, head to the south-west, tail curled behind.
  const spine: readonly (readonly [number, number, number, number, number])[] = [
    [-2.1, 0.62, 1.75, 0.34, 0.34], [-1.55, 0.72, 1.35, 0.4, 0.42], [-1.35, 0.85, 0.75, 0.5, 0.52], [-1.7, 1.05, 0.05, 0.72, 0.74], [-1.25, 1.2, -0.45, 0.98, 1.0], [-0.35, 1.32, -0.55, 1.2, 1.2], [0.75, 1.3, -0.4, 1.24, 1.2], [1.75, 1.12, -0.1, 1.05, 1.0],
    [2.6, 0.82, 0.3, 0.76, 0.74], [3.25, 0.6, 0.0, 0.54, 0.54], [3.6, 0.46, -0.7, 0.4, 0.42], [3.3, 0.36, -1.35, 0.3, 0.32], [2.5, 0.28, -1.7, 0.21, 0.23], [1.5, 0.2, -1.85, 0.12, 0.14], [0.7, 0.14, -1.8, 0.03, 0.04],
  ];
  // Smooth the spine so the rings read as one animal.
  const rings: Ring[] = [];
  for (let i = 0; i < spine.length - 1; i++) {
    const p = (k: number): readonly number[] => spine[Math.min(spine.length - 1, Math.max(0, i + k))] as readonly number[];
    for (let q = 0; q < 4; q++) {
      const t = q / 4;
      const c = (j: number): number => {
        const [a, b, d, e] = [p(-1)[j] as number, p(0)[j] as number, p(1)[j] as number, p(2)[j] as number];
        return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t);
      };
      rings.push({ x: c(0), y: c(1) * 0.8, z: c(2), a: c(3), b: c(4) * 0.92 });
    }
  }
  s.loft(rings, { seg: 26, fold: (a, i) => 1 + 0.018 * Math.sin(a * 9 + i) + 0.022 * Math.sin(i * 1.4), capEnd: true });
  // Dorsal plates
  s.paint([72, 58, 52], L.BONE);
  for (let i = 3; i < rings.length - 4; i += 1) {
    const r = rings[i] as Ring;
    const h = 0.32 * Math.sin((i / rings.length) * Math.PI) + 0.06;
    s.rod(r.x ?? 0, r.y + r.b * 0.93, r.z ?? 0, (r.x ?? 0) + 0.12, r.y + r.b + h, (r.z ?? 0) - 0.05, 0.085 * (0.5 + h), 0.004, 6);
  }
  // Head laid on the ground
  s.paint(hide, L.SCALE).push(-2.35, 0.42, 2.0, -0.75);
  s.ball(0, 0.08, 0, 0.4, 0.34, 0.5, 26, 18, (x, y, z) => 1 + 0.1 * Math.exp(-(((Math.abs(x) - 0.6) / 0.25) ** 2) - ((y - 0.45) / 0.2) ** 2) * (z > 0 ? 1 : 0.4));
  s.loft([{ y: 0.02, z: 0.25, a: 0.33, b: 0.27 }, { y: -0.03, z: 0.65, a: 0.26, b: 0.2 }, { y: -0.06, z: 1.0, a: 0.21, b: 0.165 }, { y: -0.07, z: 1.25, a: 0.17, b: 0.14 }, { y: -0.08, z: 1.36, a: 0.06, b: 0.06 }], { seg: 18, capEnd: true, fold: (a, i) => 1 + (i > 2 ? 0.14 * Math.max(0, Math.sin(a * 2)) ** 4 : 0) });
  s.paint(belly, L.SCALE).loft([{ y: -0.2, z: 0.1, a: 0.28, b: 0.13 }, { y: -0.23, z: 0.7, a: 0.2, b: 0.09 }, { y: -0.23, z: 1.2, a: 0.13, b: 0.07 }, { y: -0.22, z: 1.3, a: 0.03, b: 0.02 }], { seg: 14, capEnd: true });
  s.paint([206, 196, 168], L.BONE);
  for (const e of [-1, 1]) {
    for (let k = 0; k < 7; k++) s.rod(e * (0.2 - k * 0.008), -0.1, 0.55 + k * 0.1, e * (0.205 - k * 0.008), -0.22, 0.56 + k * 0.1, 0.022, 0.003, 5);
    const horn: Ring[] = [];
    for (let k = 0; k <= 8; k++) horn.push({ x: e * (0.2 + k * 0.055), y: 0.32 + Math.sin(k * 0.36) * 0.34, z: -0.2 - k * 0.14, a: 0.085 * (1 - k / 8.4), b: 0.085 * (1 - k / 8.4) });
    s.loft(horn, { seg: 8 });
    // A slit of ember under a heavy lid
    s.paint([255, 146, 60], L.PLAIN).lit(3.2).ball(e * 0.305, 0.17, 0.27, 0.035, 0.018, 0.075, 10, 6).paint([206, 196, 168], L.BONE);
  }
  s.pop();
  // Fore and hind limbs, folded
  for (const [x, z, k] of [[-1.35, 0.85, 1], [1.9, 0.85, 1.1]] as const) {
    s.paint(hide, L.SCALE).loft([{ x: x + 0.2, y: 0.95 * k, z: z - 0.6, a: 0.42, b: 0.42 }, { x: x + 0.45, y: 0.62 * k, z: z - 0.05, a: 0.33, b: 0.34 }, { x: x + 0.3, y: 0.3, z: z + 0.25, a: 0.2, b: 0.2 }, { x: x - 0.15, y: 0.14, z: z + 0.45, a: 0.17, b: 0.13 }, { x: x - 0.5, y: 0.1, z: z + 0.55, a: 0.19, b: 0.09 }], { seg: 14, capEnd: true });
    s.paint([70, 60, 52], L.BONE);
    for (let c = 0; c < 4; c++) s.rod(x - 0.45, 0.1, z + 0.4 + c * 0.1, x - 0.78, 0.02, z + 0.36 + c * 0.14, 0.042, 0.004, 6);
  }
  // One torn wing drawn over the flank
  s.paint([66, 52, 48], L.BONE);
  const hx = -0.6;
  const hz = 0.25;
  const fingers: readonly (readonly [number, number, number])[] = [[-0.2, 2.75, 0.7], [1.0, 2.35, 1.25], [2.1, 1.65, 1.35], [2.75, 1.05, 1.0]];
  for (const [fx, fy, fz] of fingers) s.rod(hx, 2.25, hz, fx, fy, fz, 0.075, 0.022, 7);
  s.paint([98, 70, 60], L.LEATHER);
  for (let i = 0; i < fingers.length - 1; i++) {
    const a = fingers[i] as readonly [number, number, number];
    const b = fingers[i + 1] as readonly [number, number, number];
    s.sheet(6, 6, (u, v) => {
      const ex = a[0] + (b[0] - a[0]) * u;
      const ey = a[1] + (b[1] - a[1]) * u - Math.sin(u * Math.PI) * 0.28;
      const ez = a[2] + (b[2] - a[2]) * u;
      const t = v * (1 - (hash2(Math.round(u * 6), i, 8) > 0.8 ? 0.22 : 0) * v);
      return [hx + (ex - hx) * t, 2.25 + (ey - 2.25) * t - Math.sin(v * Math.PI) * 0.08, hz + (ez - hz) * t];
    }, 1.5, 2);
  }
  s.noShade();
  for (let i = 0; i < 16; i++) boulder(s, [92, 74, 66], 0.18 + hash2(i, 3, 6) * 0.35, 0.2 + hash2(i, 4, 6) * 0.2, i + 400, L.ROCK, -3.6 + hash2(i, 1, 6) * 7.4, (i % 2 ? 1 : -1) * (1.3 + hash2(i, 2, 6) * 0.6));
}

/* ------------------------------------------------------------------ the catalogue */

export function sceneryGeometry(kind: PropKind, v: number, biome: number): BufferGeometry {
  const s = new Shape();
  switch (kind) {
    case 'cedar': cedar(s, v); break;
    case 'oak': oak(s, v); break;
    case 'willow': willow(s, v); break;
    case 'deadtree': deadtree(s, v); break;
    case 'vine':
      s.paint([58, 48, 40], L.BARK);
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + v;
        const r: Ring[] = [];
        for (let k = 0; k <= 8; k++) r.push({ x: Math.cos(a + k * 0.22) * k * 0.12, y: 0.03 + Math.sin((k / 8) * Math.PI) * (0.35 + hash2(i, 1, v) * 0.3), z: Math.sin(a + k * 0.22) * k * 0.12, a: 0.026 * (1 - k / 10), b: 0.026 * (1 - k / 10) });
        s.loft(r, { seg: 6 });
        for (let k = 1; k < 8; k++) s.leaf(r[k]?.x ?? 0, r[k]?.y ?? 0, r[k]?.z ?? 0, k * 2.4, 0.9, 0.06, 0.012, 0, 1);
      }
      break;
    case 'rock':
      s.shade(-0.1, 0.4, 0.62);
      boulder(s, biome === 3 ? [86, 78, 76] : STONE, 0.5, 0.5 + v * 0.1, v + 1, L.ROCK);
      boulder(s, biome === 3 ? [80, 72, 70] : mul(STONE, 0.92), 0.26, 0.24, v + 11, L.ROCK, 0.5, 0.26);
      boulder(s, mul(STONE, biome === 3 ? 0.6 : 0.96), 0.16, 0.14, v + 21, L.ROCK, -0.42, 0.42);
      break;
    case 'obsidian':
      s.shade(-0.2, 1, 0.6).paint([44, 42, 48], L.ROCK);
      for (let i = 0; i < 8; i++) {
        const x = (hash2(i, 1, v) - 0.5) * 1.4;
        const z = (hash2(i, 2, v) - 0.5) * 0.6;
        const h = 0.7 + hash2(i, 3, v) * 1.9 * (1 - Math.abs(x) * 0.45);
        const lx = (hash2(i, 4, v) - 0.5) * 0.5 + x * 0.25;
        const r = 0.15 + hash2(i, 5, v) * 0.17;
        s.loft([{ x, y: -0.3, z, a: r * 1.1, b: r }, { x: x + lx * 0.6, y: h * 0.72, z: z * 1.1, a: r * 0.86, b: r * 0.8 }, { x: x + lx, y: h, z: z * 1.15, a: r * 0.12, b: r * 0.34 }], { seg: 6, capEnd: true });
      }
      break;
    case 'saltrock':
      s.shade(-0.1, 0.5, 0.7);
      boulder(s, [206, 200, 186], 0.46, 0.62, v + 31, L.ROCK);
      for (let i = 0; i < 7; i++) s.paint([222, 218, 206], L.PLAIN).push((hash2(i, 1, v) - 0.5) * 0.7, 0.2 + hash2(i, 2, v) * 0.4, (hash2(i, 3, v) - 0.5) * 0.6, i, 0.4, i * 0.7).box(0, 0, 0, 0.12, 0.12, 0.12).pop();
      break;
    case 'stump':
      s.shade(0, 0.5, 0.6).paint([84, 68, 54], L.BARK);
      roots(s, 0.3, 7, v + 3);
      s.loft([{ y: -0.2, a: 0.36, b: 0.34 }, { y: 0.2, a: 0.29, b: 0.28 }, { y: 0.46, a: 0.28, b: 0.27 }], { seg: 14, fold: (a) => 1 + 0.07 * Math.sin(a * 5 + v) });
      s.paint([152, 124, 90], L.WOOD).loft([{ y: 0.46, a: 0.28, b: 0.27 }, { y: 0.475, a: 0.001, b: 0.001 }], { seg: 14 });
      for (let i = 0; i < 6; i++) s.paint([166, 132, 92], L.SKIN).ball(Math.cos(i * 0.5 + v) * 0.3, 0.14 + i * 0.05, Math.sin(i * 0.5 + v) * 0.3, 0.1, 0.022, 0.09, 12, 6);
      break;
    case 'reeds': reeds(s, v); break;
    case 'tussock': tussock(s, v, biome); break;
    case 'tavern': tavern(s, v); break;
    case 'house': house(s, v); break;
    case 'outpost': outpost(s, v); break;
    case 'wardtower': case 'belltower': case 'watchtower': tower(s, kind, v); break;
    case 'board': case 'notice': sign(s, kind); break;
    case 'stall': stall(s, v); break;
    case 'brazier': brazier(s, v); break;
    case 'lamp':
      s.paint(TAR, L.WOOD);
      beam(s, 0, -0.5, 0, 0, 2.7, 0, 0.055);
      beam(s, 0, 2.55, 0, 0.55, 2.62, 0, 0.035);
      beam(s, 0, 2.2, 0, 0.32, 2.57, 0, 0.025);
      s.paint(IRON, L.METAL).rod(0.5, 2.6, 0, 0.5, 2.5, 0, 0.008);
      lampGlass(s, 0.5, 2.09, 0);
      boulder(s, STONE, 0.2, 0.16, 4, L.ROCK);
      break;
    case 'well':
      s.shade(0, 0.7, 0.65).paint([134, 130, 118], L.MASONRY).loft([{ y: -0.4, a: 0.78, b: 0.78 }, { y: 0.78, a: 0.75, b: 0.75 }], { seg: 22 }).paint([146, 142, 130], L.ROCK).loft([{ y: 0.76, a: 0.8, b: 0.8 }, { y: 0.88, a: 0.8, b: 0.8 }, { y: 0.88, a: 0.55, b: 0.55 }, { y: -0.2, a: 0.55, b: 0.55 }], { seg: 22 }).noShade();
      s.paint([20, 26, 26], L.PLAIN).loft([{ y: 0.12, a: 0.55, b: 0.55 }, { y: 0.121, a: 0.001, b: 0.001 }], { seg: 18 });
      s.paint(TAR, L.WOOD);
      for (const e of [-1, 1]) beam(s, e * 0.72, 0.5, 0, e * 0.72, 2.2, 0, 0.055);
      s.rod(-0.75, 1.75, 0, 0.75, 1.75, 0, 0.06, 0.06, 9);
      gable(s, trade(biome), 0, 0, 1.6, 0.95, 2.15, 0.45, 0.12, 0.02);
      s.paint(ROPE, L.CLOTH).rod(0.1, 1.72, 0.05, 0.1, 1.12, 0.05, 0.012);
      s.paint(OAK, L.WOOD).loft([{ x: 0.1, y: 0.86, z: 0.05, a: 0.1, b: 0.1 }, { x: 0.1, y: 1.1, z: 0.05, a: 0.13, b: 0.13 }], { seg: 12, capStart: true });
      break;
    case 'crates':
      crate(s, -0.14, 0, 0, 0.62, 0.1, [128, 100, 68]);
      crate(s, 0.0, 0.54, -0.02, 0.48, -0.3, [118, 92, 62]);
      if (v !== 1) barrel(s, 0.42, 0.2, 0.62);
      if (v === 2) s.paint([126, 34, 28], L.PLAIN).ball(-0.14, 0.3, 0.33, 0.07, 0.07, 0.014, 14, 8);
      break;
    case 'fence':
      s.shade(0, 0.8, 0.7).paint([104, 90, 72], L.WOOD);
      for (let i = 0; i < 4; i++) beam(s, -0.95 + i * 0.63, -0.4, 0, -0.95 + i * 0.63 + (hash2(i, 1, v) - 0.5) * 0.14, 0.95 + hash2(i, 2, v) * 0.18, (hash2(i, 3, v) - 0.5) * 0.12, 0.048);
      beam(s, -1.05, 0.38, 0.04, 1.0, 0.33 + v * 0.03, 0.05, 0.03);
      beam(s, -1.0, 0.76, 0.05, v === 1 ? 0.2 : 1.05, v === 1 ? 0.25 : 0.74, 0.04, 0.03);
      break;
    case 'grave':
      s.paint([92, 76, 58], L.ROCK).ball(0, -0.04, 0.42, 0.4, 0.17, 0.68, 16, 10);
      s.shade(0, 0.7, 0.62);
      if (v === 0) {
        s.push(0, 0, -0.3, 0, -0.08, 0.05).paint([134, 132, 122], L.ROCK).loft([{ y: -0.3, a: 0.3, b: 0.08 }, { y: 0.55, a: 0.29, b: 0.075 }, { y: 0.74, a: 0.22, b: 0.07 }, { y: 0.84, a: 0.06, b: 0.06 }], { seg: 16, sq: 4, capEnd: true }).pop();
      } else if (v === 1) {
        s.push(0, 0, -0.3, 0, -0.05, -0.09).paint([132, 130, 120], L.ROCK).box(0, -0.3, 0, 0.17, 1.35, 0.12, 0.85).box(0, 0.58, 0, 0.6, 0.16, 0.115, 1).pop();
      } else {
        s.paint(TAR, L.WOOD).push(0, 0, -0.3, 0.1, 0, 0.1);
        beam(s, 0, -0.3, 0, 0, 1.0, 0, 0.04);
        beam(s, -0.3, 0.66, 0, 0.3, 0.7, 0, 0.035);
        s.pop();
      }
      break;
    case 'dragonbone': dragonbone(s, v); break;
    case 'pylon':
      s.shade(0, 1, 0.65).paint([74, 72, 78], L.ROCK).loft([{ y: -0.5, a: 0.48, b: 0.48 }, { y: 0.35, a: 0.44, b: 0.44 }, { y: 0.45, a: 0.3, b: 0.3 }, { y: 2.5, a: 0.2, b: 0.2 }, { y: 2.6, a: 0.3, b: 0.3 }, { y: 2.75, a: 0.26, b: 0.26 }], { seg: 4, capEnd: true }).noShade();
      s.paint([146, 122, 78], L.METAL);
      for (const y of [0.95, 1.6, 2.2]) s.loft([{ y, a: 0.3 - y * 0.035, b: 0.3 - y * 0.035 }, { y: y + 0.08, a: 0.3 - y * 0.035, b: 0.3 - y * 0.035 }], { seg: 4 });
      for (let i = 0; i < 4; i++) {
        const a = i * 1.5708 + 0.785;
        s.rod(Math.cos(a) * 0.2, 2.7, Math.sin(a) * 0.2, Math.cos(a) * 0.3, 3.1, Math.sin(a) * 0.3, 0.025, 0.02).rod(Math.cos(a) * 0.3, 3.1, Math.sin(a) * 0.3, Math.cos(a) * 0.06, 3.62, Math.sin(a) * 0.06, 0.02, 0.01);
      }
      s.paint([164, 132, 236], L.PLAIN).lit(3).ball(0, 3.12, 0, 0.12, 0.27, 0.12, 6, 6);
      break;
    case 'checkpoint':
      s.paint(OAK, L.WOOD);
      for (const e of [-1, 1]) {
        beam(s, e * 2.0, -0.5, 0, e * 2.0, 3.1, 0, 0.1);
        boulder(s, STONE, 0.32, 0.3, e + 9, L.ROCK, e * 2.0, 0);
        s.paint([112, 40, 34], L.CLOTH).wind(0.05).sheet(5, 8, (u, w) => [e * 1.55 - 0.24 + u * 0.48, 2.95 - (1 - w) * (0.95 + (Math.abs(u - 0.5) < 0.2 ? 0 : 0.18)), 0.09 + Math.sin(u * 5 + w * 4) * 0.025], 0.5, 1).wind(0).paint(OAK, L.WOOD);
      }
      beam(s, -2.2, 3.05, 0, 2.2, 3.05, 0, 0.09);
      s.paint([192, 158, 86], L.METAL);
      for (const e of [-1, 1]) s.ball(e * 1.55, 2.5, 0.12, 0.1, 0.1, 0.012, 14, 8);
      // Bar, raised
      s.paint([150, 140, 118], L.WOOD);
      beam(s, 1.9, 1.05, 0.16, 1.35, 4.0, 0.16, 0.055);
      break;
    case 'aqueduct':
      s.shade(-0.2, 2.5, 0.62).paint([158, 150, 132], L.MASONRY).box(0, -1, 0, 0.98, 1.6, 0.98, 0.94).box(0, 0.6, 0, 0.84, 3.4, 0.84, 0.95).noShade();
      s.paint([166, 158, 140], L.ROCK).box(0, 4.0, 0, 1.04, 0.2, 1.04);
      s.paint([158, 150, 132], L.MASONRY);
      if (v === 0 || biome === 0) {
        for (let i = 0; i < 9; i++) {
          const a = (i / 8) * Math.PI;
          const b = ((i + 1) / 8) * Math.PI;
          if (i < 8) s.quad([2 - Math.cos(a) * 1.55, 4.15 + Math.sin(a) * 1.2, 0.42], [2 - Math.cos(b) * 1.55, 4.15 + Math.sin(b) * 1.2, 0.42], [2 - Math.cos(b) * 1.55, 5.7, 0.42], [2 - Math.cos(a) * 1.55, 5.7, 0.42])
            .quad([2 - Math.cos(b) * 1.55, 4.15 + Math.sin(b) * 1.2, -0.42], [2 - Math.cos(a) * 1.55, 4.15 + Math.sin(a) * 1.2, -0.42], [2 - Math.cos(a) * 1.55, 5.7, -0.42], [2 - Math.cos(b) * 1.55, 5.7, -0.42])
            .quad([2 - Math.cos(b) * 1.55, 4.15 + Math.sin(b) * 1.2, 0.42], [2 - Math.cos(a) * 1.55, 4.15 + Math.sin(a) * 1.2, 0.42], [2 - Math.cos(a) * 1.55, 4.15 + Math.sin(a) * 1.2, -0.42], [2 - Math.cos(b) * 1.55, 4.15 + Math.sin(b) * 1.2, -0.42]);
        }
        s.box(0, 4.15, 0, 0.92, 1.55, 0.84).box(2, 5.7, 0, 4.0, 0.16, 1.1).box(2, 5.86, 0.44, 4.0, 0.4, 0.2).box(2, 5.86, -0.44, 4.0, 0.4, 0.2);
      } else s.box(0, 4.2, 0, 0.8, 0.9, 0.8, 0.7);
      break;
    case 'valve':
      s.paint([118, 100, 70], L.METAL).loft([{ y: -0.4, a: 0.3, b: 0.3 }, { y: 0.1, a: 0.3, b: 0.3 }, { y: 0.14, a: 0.17, b: 0.17 }, { y: 0.9, a: 0.15, b: 0.15 }, { y: 0.93, a: 0.22, b: 0.22 }, { y: 1.05, a: 0.22, b: 0.22 }], { seg: 16, capEnd: true });
      s.push(0, 0.68, 0.24);
      {
        const ring: Ring[] = [];
        for (let i = 0; i <= 22; i++) ring.push({ x: Math.cos((i / 22) * TAU) * 0.32, y: Math.sin((i / 22) * TAU) * 0.32, a: 0.028, b: 0.028 });
        s.paint([146, 58, 42], L.METAL).loft(ring, { seg: 8 });
        for (let i = 0; i < 5; i++) s.rod(0, 0, 0, Math.cos((i / 5) * TAU) * 0.31, Math.sin((i / 5) * TAU) * 0.31, 0, 0.018);
        s.ball(0, 0, 0, 0.055, 0.055, 0.05, 12, 8).pop();
      }
      s.paint([112, 96, 70], L.METAL).rod(0, 0.32, 0, 0.9, 0.3, -0.1, 0.13, 0.13, 14).rod(0.9, 0.3, -0.1, 1.0, -0.4, -0.1, 0.13, 0.13, 14);
      break;
    case 'rift': {
      // A torn seam, violet at the lips and black beneath
      const edge = (a: number): number => 0.55 + 0.45 * hash2(Math.round(a * 3.8), 1, 5) + 0.25 * Math.sin(a * 5);
      s.paint([14, 10, 20], L.PLAIN).loft([{ y: 0.05, a: 1.5, b: 0.62 }, { y: -0.01, a: 0.02, b: 0.02 }], { seg: 40, fold: edge });
      s.paint([146, 96, 240], L.PLAIN).lit(2.6).loft([{ y: 0.045, a: 1.62, b: 0.74 }, { y: 0.085, a: 1.56, b: 0.68 }, { y: 0.055, a: 1.47, b: 0.6 }], { seg: 40, fold: edge });
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU;
        const k = edge(a);
        boulder(s, [70, 62, 76], 0.16 + hash2(i, 2, 5) * 0.2, 0.18 + hash2(i, 3, 5) * 0.22, i + 200, L.ROCK, Math.cos(a) * 1.75 * k, Math.sin(a) * 0.92 * k);
      }
      for (let i = 0; i < 11; i++) {
        const y = 0.5 + hash2(i, 4, 5) * 1.9;
        const x = (hash2(i, 5, 5) - 0.5) * 1.8;
        const z = (hash2(i, 6, 5) - 0.5) * 0.9;
        s.wind(0.03).paint([66, 58, 74], L.ROCK).push(x, y, z, i, i * 0.7, i * 1.1).loft([{ y: -0.12, a: 0.01, b: 0.01 }, { y: -0.02, a: 0.07, b: 0.05 }, { y: 0.13, a: 0.01, b: 0.01 }], { seg: 5 }).pop();
      }
      s.wind(0);
      break;
    }
    case 'timebleed':
      // An afternoon held still: masonry, petals and a banner hang where they were.
      s.paint([198, 184, 150], L.MASONRY);
      for (let i = 0; i < 12; i++) {
        const a = i * 2.4;
        const q = 0.5 + hash2(i, 1, 3) * 0.9;
        s.wind(0.015).push(Math.cos(a) * q, 0.4 + i * 0.19, Math.sin(a) * q * 0.8, i, i * 1.3, i * 0.6).box(0, 0, 0, 0.18 + hash2(i, 2, 3) * 0.24, 0.12 + hash2(i, 3, 3) * 0.12, 0.17, 0.9).pop();
      }
      s.paint([236, 204, 138], L.PLAIN).lit(1.3);
      for (let i = 0; i < 46; i++) {
        const a = i * 2.39996;
        const q = 0.25 + hash2(i, 4, 3) * 1.2;
        s.wind(0.03).leaf(Math.cos(a) * q, 0.15 + (i / 46) * 2.7, Math.sin(a) * q, a, hash2(i, 5, 3) * 2, 0.07, 0.04, 0.6, 1);
      }
      s.paint([170, 60, 44], L.CLOTH).lit(0.12).wind(0.02).rod(0.1, -0.1, 0, 0.2, 2.6, 0.1, 0.022, 0.016).sheet(8, 6, (u, w) => [0.2 + u * 0.95, 1.95 + w * 0.6 + Math.sin(u * 5) * 0.09, 0.1 + Math.sin(u * 6.5 + w) * 0.13], 1, 0.6).wind(0);
      break;
    case 'saltbound': return saltStatue(v);
    case 'shrine':
      s.shade(0, 1, 0.65).paint([150, 144, 128], L.MASONRY).box(0, -0.5, 0, 0.98, 0.95, 0.9, 0.95).paint([158, 152, 136], L.ROCK).box(0, 0.45, 0, 1.04, 0.1, 0.98).noShade();
      s.paint([150, 144, 128], L.ROCK);
      for (const e of [-1, 1]) s.box(e * 0.4, 0.55, 0, 0.14, 1.15, 0.6);
      s.box(0, 0.55, -0.27, 0.8, 1.15, 0.1);
      gable(s, trade(0), 0, 0, 1.0, 0.8, 1.7, 0.42, 0.08, 0.01);
      s.ball(0, 1.02, -0.1, 0.15, 0.34, 0.12, 16, 12, (_x, y) => (y > 0.45 ? 0.8 : 1)).ball(0, 1.42, -0.08, 0.075, 0.09, 0.08, 14, 10);
      for (let i = 0; i < 5; i++) {
        s.paint([220, 206, 176], L.PLAIN).rod(-0.28 + i * 0.14, 0.55, 0.22 + (i % 2) * 0.06, -0.28 + i * 0.14, 0.64 + (i % 3) * 0.04, 0.22 + (i % 2) * 0.06, 0.02, 0.018, 8);
        s.paint(FLAME, L.PLAIN).lit(5).ball(-0.28 + i * 0.14, 0.675 + (i % 3) * 0.04, 0.22 + (i % 2) * 0.06, 0.008, 0.022, 0.008, 6, 6);
      }
      break;
    case 'tent': {
      const c: C3 = v === 1 ? [128, 62, 50] : [122, 116, 84];
      s.shade(0, 1.4, 0.68);
      for (const e of [1, -1]) {
        s.paint(c, L.CLOTH).wind(0.012).sheet(8, 6, (u, w) => [-1.45 + (e > 0 ? u : 1 - u) * 2.9, w * 1.85 - Math.sin(w * Math.PI) * 0.12, e * 1.0 * (1 - w) ], 2.9, 2.1);
      }
      s.wind(0);
      s.paint(mul(c, 0.75), L.CLOTH).face([-1.44, 0, -1.0], [-1.44, 0, 1.0], [-1.44, 1.84, 0]).face([1.44, 0, 1.0], [1.44, 0, 0.32], [1.44, 1.84, 0]).face([1.44, 0, -0.32], [1.44, 0, -1.0], [1.44, 1.84, 0]);
      s.noShade().paint(OAK, L.WOOD);
      beam(s, -1.5, -0.2, 0, -1.5, 2.0, 0, 0.035);
      beam(s, 1.5, -0.2, 0, 1.5, 2.0, 0, 0.035);
      s.rod(-1.6, 1.86, 0, 1.6, 1.86, 0, 0.03);
      s.paint(ROPE, L.CLOTH);
      for (const e of [-1, 1]) for (const f of [-1, 1]) s.rod(e * 1.45, 1.1, f * 0.42, e * 1.7, 0, f * 1.2, 0.009);
      break;
    }
    case 'wreck':
      s.shade(0, 0.9, 0.65).paint([98, 82, 64], L.WOOD).push(0, 0.42, 0, 0.15, 0, 0.24).box(0, 0, 0, 1.7, 0.07, 0.92, 1, true).box(0, 0.07, 0.44, 1.7, 0.3, 0.05, 1, true).box(0.3, 0.07, -0.44, 1.1, 0.3, 0.05, 1, true);
      beam(s, 0.8, 0.02, 0, 1.75, -0.05, 0.1, 0.04);
      s.pop();
      for (const [x, y, z, a] of [[-0.45, 0.42, 0.56, 0.08], [0.55, 0.12, -0.7, 1.35]] as const) {
        s.push(x, y, z, 0.15, a);
        const rim: Ring[] = [];
        for (let i = 0; i <= 22; i++) rim.push({ x: Math.cos((i / 22) * TAU) * 0.42, y: Math.sin((i / 22) * TAU) * 0.42, a: 0.034, b: 0.045 });
        s.paint([92, 74, 56], L.WOOD).loft(rim, { seg: 7 });
        for (let i = 0; i < 8; i++) if (i !== 3) s.rod(0, 0, 0, Math.cos((i / 8) * TAU) * 0.41, Math.sin((i / 8) * TAU) * 0.41, 0, 0.022, 0.018);
        s.ball(0, 0, 0, 0.075, 0.075, 0.09, 12, 8).pop();
      }
      s.paint([128, 116, 92], L.CLOTH).ball(0.1, 0.62, 0.0, 0.5, 0.22, 0.34, 16, 10, (x, _y, z) => 1 + 0.08 * Math.sin(x * 7) + 0.06 * Math.sin(z * 9));
      break;
    case 'stable': {
      const t = trade(v);
      s.paint(t.beam, L.WOOD);
      for (const x of [-1.4, 0, 1.4]) for (const z of [-0.85, 0.85]) beam(s, x, -0.5, z, x, z < 0 ? 2.65 : 2.2, z, 0.07);
      s.shade(0, 1.5, 0.7).paint(mul(t.wall, t.wallL === L.WOOD ? 1 : 0.62), L.WOOD).box(0, 0, -0.9, 2.9, 2.55, 0.06, 1).box(-1.44, 0, 0, 0.06, 1.5, 1.75).box(1.44, 0, 0, 0.06, 1.5, 1.75).noShade();
      s.paint(t.roof, t.roofL).sheet(8, 4, (u, w) => [-1.75 + u * 3.5, 2.2 + w * 0.62 + (hash2(Math.round(u * 8), Math.round(w * 4), 2) - 0.5) * 0.03, 1.25 - w * 2.4], 3.5, 2.5);
      s.paint(mul(t.roof, 0.5), L.WOOD).sheet(8, 1, (u, w) => [1.75 - u * 3.5, 2.12 + w * 0.62, 1.25 - w * 2.4], 3.5, 2.5);
      s.paint(t.beam, L.WOOD);
      beam(s, -1.4, 0.95, 0.86, 1.4, 0.95, 0.86, 0.04);
      s.paint([168, 142, 86], L.THATCH).ball(-0.7, 0.1, -0.2, 0.62, 0.42, 0.5, 18, 10, (x, _y, z) => 1 + 0.07 * Math.sin(x * 11 + z * 7));
      s.paint(OAK, L.WOOD).box(0.75, 0.1, -0.5, 1.0, 0.4, 0.4, 1.15);
      break;
    }
    case 'cauldron':
      s.paint([64, 62, 60], L.METAL).ball(0, 0.52, 0, 0.4, 0.36, 0.4, 24, 16, (_x, y) => (y > 0.62 ? 0.62 / y * 0.98 : 1)).loft([{ y: 0.74, a: 0.31, b: 0.31 }, { y: 0.78, a: 0.38, b: 0.38 }, { y: 0.81, a: 0.38, b: 0.38 }, { y: 0.8, a: 0.31, b: 0.31 }], { seg: 24 });
      for (let i = 0; i < 3; i++) s.rod(Math.cos(i * 2.1) * 0.24, 0.3, Math.sin(i * 2.1) * 0.24, Math.cos(i * 2.1) * 0.32, 0.0, Math.sin(i * 2.1) * 0.32, 0.04, 0.03);
      s.paint([84, 116, 66], L.PLAIN).lit(0.35).loft([{ y: 0.765, a: 0.31, b: 0.31 }, { y: 0.77, a: 0.001, b: 0.001 }], { seg: 20 });
      s.paint([66, 50, 40], L.BARK);
      for (let i = 0; i < 6; i++) s.rod(Math.cos(i * 1.05) * 0.52, 0.03, Math.sin(i * 1.05) * 0.52, Math.cos(i * 1.05) * 0.08, 0.1, Math.sin(i * 1.05) * 0.08, 0.05, 0.045, 7);
      for (let i = 0; i < 8; i++) s.paint([255, 120, 46], L.ROCK).lit(2.4).ball((hash2(i, 1, 2) - 0.5) * 0.4, 0.05, (hash2(i, 2, 2) - 0.5) * 0.4, 0.06, 0.04, 0.06, 7, 5);
      s.paint(OAK, L.WOOD).rod(0.1, 0.72, 0, 0.42, 1.3, -0.12, 0.018, 0.016);
      break;
    case 'pit':
      s.paint([58, 50, 42], L.ROCK).loft([{ y: 0.06, a: 1.9, b: 1.25 }, { y: 0.24, a: 1.6, b: 1.02 }, { y: 0.06, a: 1.36, b: 0.84 }, { y: 0.03, a: 0.02, b: 0.02 }], { seg: 28, fold: (a, i) => 1 + 0.06 * Math.sin(a * 6 + i) });
      s.paint(OAK, L.WOOD);
      for (const e of [-1, 1]) beam(s, e * 0.24, 0.05, 0.3, e * 0.24, 1.25, -1.0, 0.03);
      for (let i = 0; i < 4; i++) s.rod(-0.26, 0.25 + i * 0.28, 0.06 - i * 0.3, 0.26, 0.25 + i * 0.28, 0.06 - i * 0.3, 0.018);
      s.paint([184, 172, 146], L.BONE).rod(-0.9, 0.1, 0.1, -0.35, 0.16, 0.35, 0.06, 0.05).rod(0.5, 0.1, -0.2, 0.95, 0.12, 0.2, 0.05, 0.045);
      break;
    case 'wyrm': wyrm(s); break;
  }
  return s.build();
}

export function sceneryGlow(kind: PropKind, v: number): Glow | null {
  const g = (x: number, h: number, y: number, r: number, color: number, power: number, halo: number, flicker = 0.07, fire = 0): Glow => ({ x, h, y, r, color, power, halo, flicker, fire });
  switch (kind) {
    case 'brazier': return v === 0 ? g(0, 1.35, 0, 7, 0xff9a48, 1.15, 1.7, 0.16, 0.85) : g(0, 1.4, 0, 9.5, 0xff9c4c, 1.6, 2.4, 0.14, 1.15);
    case 'lamp': return g(0.5, 2.25, 0, 6.5, 0xffb060, 1.0, 1.1, 0.05);
    case 'tavern': return g(0.6, 2.0, 3.1, 7, 0xffa95a, 1.0, 0, 0.05);
    case 'house': return g(v >= 5 ? 0.85 : -0.85, 1.5, 2.1, 4, 0xffa95a, 0.55, 0, 0.05);
    case 'outpost': return g(0, 2.2, 2.2, 4.5, 0xffa95a, 0.6, 0, 0.05);
    case 'watchtower': return g(0, 6.7, 0.9, 9, 0xffb060, 0.9, 1.3, 0.05);
    case 'wardtower': return g(0, 7.55, 0, 11, 0xffd694, 0.9, 2, 0.03);
    case 'pylon': return g(0, 3.12, 0, 6, 0x9a76ea, 0.9, 1.3, 0.1);
    case 'shrine': return g(0, 0.85, 0.35, 3, 0xffb468, 0.5, 0.5, 0.1);
    case 'cauldron': return g(0, 0.3, 0.45, 3.2, 0xff8f42, 0.7, 0.5, 0.16);
    case 'wyrm': return g(-2.5, 0.9, 2.6, 5, 0xff7a34, 0.6, 0.6, 0.05);
    default: return null;
  }
}

/* ------------------------------------------------------------------ the ten herbs */

export function floraGeometry(kind: FloraId, v: number): BufferGeometry {
  const s = new Shape();
  const h = (i: number, k: number): number => hash2(i, k, v + 500);
  const stem = (x: number, z: number, y: number, r = 0.008): void => {
    s.loft([{ x: x * 0.3, y: -0.05, z: z * 0.3, a: r * 1.3, b: r * 1.3 }, { x: x * 0.75, y: y * 0.55, z: z * 0.75, a: r, b: r }, { x, y, z, a: r * 0.7, b: r * 0.7 }], { seg: 6 });
  };
  s.wind(0.02);
  switch (kind) {
    case 'rotBloom':
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3 + v;
        const q = i === 0 ? 0 : 0.2 + h(i, 1) * 0.1;
        const x = Math.cos(a) * q;
        const z = Math.sin(a) * q;
        const y = i === 0 ? 0.5 : 0.2 + h(i, 2) * 0.2;
        s.paint([120, 122, 96], L.SKIN);
        stem(x, z, y, 0.014);
        s.paint([166, 176, 138], L.SKIN);
        for (let k = 0; k < 7; k++) s.leaf(x, y, z, k * 0.9, 0.75, 0.17 - i * 0.012, 0.085, 1.5, 3);
        s.paint([170, 232, 140], L.PLAIN).lit(1.7).ball(x, y + 0.025, z, 0.034, 0.028, 0.034, 10, 8);
      }
      s.paint([74, 82, 54], L.LEAF);
      for (let i = 0; i < 6; i++) s.leaf(0, 0.02, 0, i * 1.05, 0.35, 0.3, 0.11, 0.9, 3);
      break;
    case 'wyrmThistle':
      for (let i = 0; i < 4; i++) {
        const x = (h(i, 1) - 0.5) * 0.36;
        const z = (h(i, 2) - 0.5) * 0.36;
        const y = 0.45 + h(i, 3) * 0.35;
        s.paint([98, 100, 82], L.PLAIN);
        stem(x, z, y, 0.011);
        for (let k = 0; k < 6; k++) s.leaf(x * (0.3 + k * 0.1), y * (0.15 + k * 0.12), z * (0.3 + k * 0.1), k * 2.4, 0.5, 0.2 - k * 0.018, 0.05, 0.7, 2);
        s.paint([104, 104, 84], L.SCALE).ball(x, y + 0.03, z, 0.042, 0.048, 0.042, 12, 8);
        s.paint([158, 58, 46], L.PLAIN).lit(0.15);
        for (let k = 0; k < 22; k++) s.leaf(x, y + 0.06, z, k * 2.4, 0.75 + (k % 4) * 0.2, 0.09, 0.008, 0.1, 1);
      }
      break;
    case 'bellMoss':
      s.paint([86, 104, 56], L.FUR).ball(0, 0.0, 0, 0.3, 0.12, 0.26, 18, 10, (x, _y, z) => 1 + 0.16 * Math.sin(x * 7 + v) * Math.sin(z * 8));
      for (let i = 0; i < 13; i++) {
        const x = (h(i, 1) - 0.5) * 0.42;
        const z = (h(i, 2) - 0.5) * 0.36;
        const y = 0.2 + h(i, 3) * 0.13;
        s.paint([112, 118, 70], L.PLAIN);
        stem(x, z, y, 0.0045);
        s.paint([176, 184, 140], L.SKIN).loft([{ x, y: y + 0.006, z, a: 0.004, b: 0.004 }, { x, y: y - 0.008, z, a: 0.016, b: 0.016 }, { x, y: y - 0.035, z, a: 0.021, b: 0.021 }, { x, y: y - 0.044, z, a: 0.029, b: 0.029 }], { seg: 9 });
      }
      break;
    case 'nightshade':
      for (let i = 0; i < 7; i++) {
        const a = i * 0.92 + v;
        s.paint([64, 74, 52], L.PLAIN);
        const x = Math.cos(a) * 0.24;
        const z = Math.sin(a) * 0.24;
        const y = 0.34 + h(i, 2) * 0.22;
        stem(x, z, y, 0.007);
        s.paint([66, 82, 52], L.LEAF);
        for (let k = 0; k < 5; k++) s.leaf(x * (0.35 + k * 0.15), y * (0.35 + k * 0.15), z * (0.35 + k * 0.15), a + k * 2.3, 0.35, 0.17, 0.085, 0.8, 3);
        s.paint([42, 28, 52], L.PLAIN);
        for (let k = 0; k < 3; k++) s.ball(x + Math.cos(k * 2.1) * 0.03, y - 0.02, z + Math.sin(k * 2.1) * 0.03, 0.019, 0.018, 0.019, 9, 7);
      }
      break;
    case 'saltFern':
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + h(i, 1) * 0.4;
        s.paint([152, 164, 136], L.NEEDLE, 0.8 + h(i, 3) * 0.35).card(Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03, Math.PI / 2 - a, 0.95, 0.15, 0.62 + h(i, 2) * 0.2, 0.32, 0.75, [Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5]);
      }
      s.paint([224, 220, 208], L.PLAIN);
      for (let i = 0; i < 12; i++) s.push((h(i, 4) - 0.5) * 0.44, 0.02, (h(i, 5) - 0.5) * 0.44, i, i, 0).box(0, 0, 0, 0.032, 0.032, 0.032).pop();
      break;
    case 'griefWillow': {
      const tips: Twig[] = [];
      s.paint([96, 84, 68], L.BARK);
      limb(s, 0, -0.05, 0, 0.1, 1, 0.05, 0.6, 0.045, 1, 5 + v, 0.4, 0.1, tips, 4);
      s.wind(0.06);
      for (let i = 0; i < 9; i++) {
        const t = tips[i % tips.length] as Twig;
        s.paint([124, 134, 88], L.STRAND).card(t.x, t.y, t.z, i * 0.8, -0.6, 0, 0.55, 0.32, 0.6, [t.x, 0.4, t.z]);
      }
      s.wind(0).paint([206, 158, 74], L.PLAIN).lit(0.35);
      for (let i = 0; i < 4; i++) s.ball(0.045 * Math.cos(i * 1.7), 0.14 + i * 0.09, 0.045 * Math.sin(i * 1.7), 0.016, 0.03, 0.016, 8, 8);
      break;
    }
    case 'emberCap':
      s.wind(0);
      for (let i = 0; i < 6; i++) {
        const x = i === 0 ? 0 : Math.cos(i * 1.4 + v) * 0.2;
        const z = i === 0 ? 0 : Math.sin(i * 1.4 + v) * 0.17;
        const k = i === 0 ? 1 : 0.4 + h(i, 1) * 0.35;
        s.paint([196, 172, 138], L.SKIN).loft([{ x, y: -0.03, z, a: 0.042 * k, b: 0.042 * k }, { x, y: 0.12 * k, z, a: 0.028 * k, b: 0.028 * k }, { x, y: 0.24 * k, z, a: 0.032 * k, b: 0.032 * k }], { seg: 12 });
        s.paint([255, 128, 52], L.PLAIN).lit(1.8).loft([{ x, y: 0.215 * k, z, a: 0.03 * k, b: 0.03 * k }, { x, y: 0.225 * k, z, a: 0.125 * k, b: 0.125 * k }], { seg: 18 });
        s.paint([172, 74, 40], L.SKIN).loft([{ x, y: 0.222 * k, z, a: 0.127 * k, b: 0.127 * k }, { x, y: 0.24 * k, z, a: 0.134 * k, b: 0.134 * k }, { x, y: 0.29 * k, z, a: 0.1 * k, b: 0.1 * k }, { x, y: 0.325 * k, z, a: 0.045 * k, b: 0.045 * k }, { x, y: 0.33 * k, z, a: 0.002, b: 0.002 }], { seg: 18 });
      }
      break;
    case 'crownsClover':
      for (let i = 0; i < 16; i++) {
        const x = (h(i, 1) - 0.5) * 0.5;
        const z = (h(i, 2) - 0.5) * 0.44;
        const y = 0.1 + h(i, 3) * 0.13;
        s.paint([96, 112, 60], L.PLAIN);
        stem(x, z, y, 0.004);
        s.paint([102, 126, 62], L.LEAF);
        for (let k = 0; k < 4; k++) s.leaf(x, y, z, k * 1.571 + i, 0.25, 0.062, 0.052, 0.5, 2);
        if (i % 4 === 0) s.paint([206, 176, 96], L.FUR).ball(x + 0.03, y + 0.09, z, 0.021, 0.023, 0.021, 9, 7);
      }
      break;
    case 'choirReed':
      for (let i = 0; i < 11; i++) {
        const x = (h(i, 1) - 0.5) * 0.4;
        const z = (h(i, 2) - 0.5) * 0.36;
        const y = 0.9 + h(i, 3) * 0.75;
        s.wind(0.05).paint([158, 148, 96], L.PLAIN);
        const r: Ring[] = [];
        for (let k = 0; k <= 5; k++) r.push({ x: x * (0.7 + k * 0.08), y: -0.2 + ((y + 0.2) * k) / 5, z: z * (0.7 + k * 0.08), a: 0.014, b: 0.014 });
        s.loft(r, { seg: 8 });
        s.paint([110, 98, 62], L.PLAIN);
        for (let k = 1; k < 5; k++) s.loft([{ x: r[k]?.x, y: (r[k]?.y ?? 0) - 0.008, z: r[k]?.z, a: 0.0165, b: 0.0165 } as Ring, { x: r[k]?.x, y: (r[k]?.y ?? 0) + 0.008, z: r[k]?.z, a: 0.0165, b: 0.0165 } as Ring], { seg: 8 });
      }
      for (let i = 0; i < 3; i++) s.paint([134, 130, 84], L.BLADES).card(0, -0.1, 0, i * 1.1, 1.5, 0, 0.9, 0.6, 0.1, [0, 1, 0.2]);
      break;
    case 'shroudVine':
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + v;
        const r: Ring[] = [];
        for (let k = 0; k <= 9; k++) r.push({ x: Math.cos(a + k * 0.28) * k * 0.05, y: 0.02 + Math.sin((k / 9) * 2.6) * (0.34 + h(i, 1) * 0.25), z: Math.sin(a + k * 0.28) * k * 0.05, a: 0.013 * (1 - k / 12), b: 0.013 * (1 - k / 12) });
        s.paint([52, 44, 48], L.BARK).loft(r, { seg: 6 });
        for (let k = 1; k < 9; k++) {
          const p = r[k] as Ring;
          s.paint([64, 50, 52], L.PLAIN).leaf(p.x ?? 0, p.y, p.z ?? 0, k * 2.4 + i, 0.8, 0.045, 0.01, 0, 1);
          if (k % 2) s.paint([58, 64, 54], L.LEAF).leaf(p.x ?? 0, p.y, p.z ?? 0, k * 1.9 + i, 0.3, 0.12, 0.075, 0.9, 3);
        }
        const p = r[9] as Ring;
        s.paint([92, 66, 98], L.SKIN);
        for (let k = 0; k < 5; k++) s.leaf(p.x ?? 0, p.y, p.z ?? 0, k * 1.256, 0.5, 0.05, 0.03, 0.8, 2);
      }
      break;
  }
  return s.build();
}

/** A clump of grass: crossed sprays, 0 dry, 1 marsh, 2 forest floor. */
export function grassGeometry(kind: number): BufferGeometry {
  const s = new Shape();
  const c: C3 = kind === 0 ? [158, 140, 88] : kind === 1 ? [112, 110, 70] : [82, 92, 54];
  const h = kind === 0 ? 0.62 : kind === 1 ? 0.42 : 0.34;
  s.shade(-0.02, h * 0.7, 0.5).wind(0.045);
  for (let i = 0; i < 3; i++) s.paint(c, L.BLADES, 0.88 + i * 0.1).card(Math.cos(i * 2.1) * 0.06, 0, Math.sin(i * 2.1) * 0.06, i * 1.05, 1.42, 0, h, h * 1.15, 0.12, [0.1, 1, 0.1]);
  return s.build();
}
