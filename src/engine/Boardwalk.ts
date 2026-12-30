/** Timber walks over wet ground. Every board is one rigid piece on beams and posts, so none can sag with the mud below. */
import type { BufferGeometry } from 'three';
import { CHUNK, CHUNKS_X, WORLD_H, WORLD_W } from '../game/constants.ts';
import type { C3 } from '../game/content/looks.ts';
import { F, T } from '../game/terrain.ts';
import type { World } from '../game/World.ts';
import { type Bay, DECK, type Pt, area, clip, inset, outside } from '../game/roads.ts';
import { hash2 } from './Prng.ts';
import { L } from './ProceduralTextures.ts';
import { Shape } from './Shape.ts';

const PITCH = 0.235;
/** Gap between one board and the next. */
const JOINT = 0.016;
const THICK = 0.055;
/** Cells per metre of the grid that remembers which planking is already down. */
const FINE = 8;
const FW = WORLD_W * FINE;
const FH = WORLD_H * FINE;
const REACH = 3;
/** Height a long walk settles to when no bank is near. */
const LEVEL = 0.36;

/** One board: the outline of its top, the way its grain runs, and the height at each corner. */
interface Board { top: [number, number, number][]; gx: number; gy: number }
type Beam = readonly [number, number, number, number, number, number];

const near = (a: Bay, b: Bay): boolean => a.corners.some((p) => b.corners.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 24));

export class Boardwalk {
  /** Deck height per tile, carried a few tiles past the edge. NaN where there is no walk near. */
  readonly deck = new Float32Array(WORLD_W * WORLD_H).fill(NaN);
  /** Top of the boards at each point of the half-metre height grid. NaN off the deck. */
  readonly top = new Float32Array((WORLD_W * 2 + 1) * (WORLD_H * 2 + 1)).fill(NaN);
  private readonly boards = new Map<number, Board[]>();
  private readonly beams = new Map<number, Beam[]>();
  private readonly kerbs = new Map<number, Beam[]>();
  private readonly laid = new Uint8Array(FW * FH);
  private readonly world: World;

  /** `land` holds the height of each dry tile and NaN for water and planking. */
  constructor(world: World, land: Float32Array) {
    this.world = world;
    this.settle(land);
    const all = world.decks.flat();
    let n = 0;
    for (const deck of world.decks) {
      deck.forEach((bay, i) => {
        // Everything already standing runs through. The bay just before this one is met on the mitre instead.
        const older = all.slice(0, n).filter((b) => b !== deck[i - 1] && near(b, bay));
        this.lay(bay, older, n);
        this.frame(bay, older);
        this.edge(bay, all.filter((b) => b !== bay && b !== deck[i - 1] && b !== deck[i + 1] && near(b, bay)));
        n++;
      });
    }
  }

  /** Height of the deck's top at a point, or NaN away from any walk. */
  height(x: number, y: number): number {
    const fx = x - 0.5;
    const fy = y - 0.5;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    let sum = 0;
    let w = 0;
    for (let k = 0; k < 4; k++) {
      const tx = ix + (k & 1);
      const ty = iy + (k >> 1);
      if (tx < 0 || ty < 0 || tx >= WORLD_W || ty >= WORLD_H) continue;
      const v = this.deck[ty * WORLD_W + tx] as number;
      if (v !== v) continue;
      const q = (k & 1 ? fx - ix : 1 - fx + ix) * (k >> 1 ? fy - iy : 1 - fy + iy) + 1e-5;
      sum += v * q;
      w += q;
    }
    return w > 0 ? sum / w : NaN;
  }
  /** True where a board lies overhead or underfoot. */
  covered(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < WORLD_W && y < WORLD_H && this.laid[((y * FINE) | 0) * FW + ((x * FINE) | 0)] !== 0;
  }

  /** Lets the deck hang evenly between its banks. */
  private settle(land: Float32Array): void {
    const d = this.deck;
    const own: number[] = [];
    const around = [-1, 1, -WORLD_W, WORLD_W, -WORLD_W - 1, -WORLD_W + 1, WORLD_W - 1, WORLD_W + 1];
    for (let i = 0; i < d.length; i++) {
      if (this.world.terrain[i] !== T.PLANK) continue;
      own.push(i);
      d[i] = LEVEL;
      for (const o of around) {
        const v = land[i + o];
        if (v !== undefined && v === v) d[i + o] = v + 0.04;
      }
    }
    for (let pass = 0; pass < 160; pass++) {
      for (let k = 0; k < own.length; k++) {
        const i = own[pass & 1 ? own.length - 1 - k : k] as number;
        let sum = LEVEL * 0.04;
        let n = 0.04;
        for (let j = 0; j < 4; j++) {
          const v = d[i + (around[j] as number)];
          if (v === undefined || v !== v) continue;
          sum += v;
          n++;
        }
        d[i] = sum / n;
      }
    }
    for (let step = 0; step < REACH; step++) {
      const next: [number, number][] = [];
      for (let i = WORLD_W + 1; i < d.length - WORLD_W - 1; i++) {
        if ((d[i] as number) === (d[i] as number)) continue;
        let sum = 0;
        let n = 0;
        for (const o of around) {
          const v = d[i + o] as number;
          if (v !== v) continue;
          sum += v;
          n++;
        }
        if (n > 0) next.push([i, sum / n]);
      }
      for (const [i, v] of next) d[i] = v;
    }
  }

  /** Covers one bay in boards laid square across it, sawn to fit whatever they meet. */
  private lay(bay: Bay, older: readonly Bay[], seed: number): void {
    const { tx, ty, from } = bay;
    const along = bay.corners.map((c) => (c.x - from.x) * tx + (c.y - from.y) * ty);
    const start = Math.min(...along);
    const span = Math.max(...along) - start;
    const n = Math.max(1, Math.round(span / PITCH));
    const pitch = span / n;
    const [a, b, c, d] = bay.corners as [Pt, Pt, Pt, Pt];
    for (let i = 0; i < n; i++) {
      const s0 = start + i * pitch + JOINT / 2;
      const s1 = s0 + pitch - JOINT;
      const l = -DECK - 0.05 - hash2(seed, i, 41) * 0.05;
      const r = DECK + 0.05 + hash2(seed, i, 42) * 0.05;
      const at = (s: number, o: number): Pt => ({ x: from.x + tx * s - ty * o, y: from.y + ty * s + tx * o });
      let shape = [at(s0, l), at(s1, l), at(s1, r), at(s0, r)];
      if (bay.mitreFrom) shape = clip(shape, d, a, true, JOINT / 2);
      if (bay.mitreTo) shape = clip(shape, b, c, true, JOINT / 2);
      const p = at((s0 + s1) / 2, l);
      const q = at((s0 + s1) / 2, r);
      const h0 = this.height(p.x, p.y);
      const h1 = this.height(q.x, q.y);
      if (h0 !== h0 || h1 !== h1) continue;
      const lift = (hash2(seed, i, 44) - 0.5) * 0.008;
      let parts = [shape];
      for (const o of older) parts = parts.flatMap((s) => outside(s, o, 0.1));
      for (const s of parts) if (s.length > 2 && Math.abs(area(s)) > 0.012) this.board(s, p, q, h0 + lift, h1 + lift);
    }
  }
  private board(shape: readonly Pt[], p: Pt, q: Pt, h0: number, h1: number): void {
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    const gx = (q.x - p.x) / l;
    const gy = (q.y - p.y) / l;
    const rise = (x: number, y: number): number => h0 + ((h1 - h0) * ((x - p.x) * gx + (y - p.y) * gy)) / l;
    let mx = 0;
    let my = 0;
    for (const s of shape) {
      mx += s.x / shape.length;
      my += s.y / shape.length;
    }
    this.sort(this.boards, mx, my).push({ top: shape.map((s) => [s.x, rise(s.x, s.y), s.y]), gx, gy });
    const turn = area(shape) > 0 ? 1 : -1;
    const holds = (x: number, y: number, slack: number): boolean => shape.every((a, i) => {
      const b = shape[(i + 1) % shape.length] as Pt;
      return (((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) * turn) / (Math.hypot(b.x - a.x, b.y - a.y) || 1) >= -slack;
    });
    const x0 = Math.min(...shape.map((s) => s.x));
    const x1 = Math.max(...shape.map((s) => s.x));
    const y0 = Math.min(...shape.map((s) => s.y));
    const y1 = Math.max(...shape.map((s) => s.y));
    for (let cy = Math.max(0, Math.floor(y0 * FINE)); cy <= Math.min(FH - 1, y1 * FINE); cy++) {
      for (let cx = Math.max(0, Math.floor(x0 * FINE)); cx <= Math.min(FW - 1, x1 * FINE); cx++) {
        if (holds((cx + 0.5) / FINE, (cy + 0.5) / FINE, 0.05)) this.laid[cy * FW + cx] = 1;
      }
    }
    for (let j = Math.floor(y0 * 2); j <= Math.ceil(y1 * 2); j++) {
      for (let i = Math.floor(x0 * 2); i <= Math.ceil(x1 * 2); i++) {
        if (holds(i / 2, j / 2, 0.12)) this.top[j * (WORLD_W * 2 + 1) + i] = rise(i / 2, j / 2);
      }
    }
  }

  /** Posts and cross beams every couple of metres, with two long bearers between them. */
  private frame(bay: Bay, older: readonly Bay[]): void {
    const { from, to, tx, ty } = bay;
    const l = Math.hypot(to.x - from.x, to.y - from.y);
    const n = Math.max(1, Math.round(l / 2.1));
    const at = (s: number, o: number): Pt => ({ x: from.x + tx * s - ty * o, y: from.y + ty * s + tx * o });
    const over = (p: Pt): boolean => older.some((b) => inset(b, p.x, p.y) > 0.05);
    for (let i = 0; i <= n; i++) {
      const s = Math.min(l - 0.12, Math.max(0.12, (i * l) / n));
      const [p, q] = [at(s, -DECK * 0.86), at(s, DECK * 0.86)];
      const hp = this.height(p.x, p.y) - THICK;
      const hq = this.height(q.x, q.y) - THICK;
      if (hp !== hp || hq !== hq) continue;
      const list = this.sort(this.beams, at(s, 0).x, at(s, 0).y);
      if (!over(p)) list.push([p.x, -1.7, p.y, p.x, hp - 0.01, p.y]);
      if (!over(q)) list.push([q.x, -1.7, q.y, q.x, hq - 0.01, q.y]);
      if (!over(p) || !over(q)) list.push([p.x, hp - 0.15, p.y, q.x, hq - 0.15, q.y]);
      if (i === n) continue;
      for (const side of [-0.78, 0.78]) {
        const e = at(s, DECK * side);
        const f = at(((i + 1) * l) / n, DECK * side);
        const he = this.height(e.x, e.y) - THICK - 0.06;
        const hf = this.height(f.x, f.y) - THICK - 0.06;
        if (he === he && hf === hf) list.push([e.x, he, e.y, f.x, hf, f.y]);
      }
    }
  }

  /** A low kerb down each side, left open where another walk joins or the bank begins. */
  private edge(bay: Bay, others: readonly Bay[]): void {
    const [a, b, c, d] = bay.corners as [Pt, Pt, Pt, Pt];
    for (const [p, q, way] of [[a, b, 1], [d, c, -1]] as const) {
      const l = Math.hypot(q.x - p.x, q.y - p.y);
      const at = (s: number, o: number): Pt => ({ x: p.x + ((q.x - p.x) * s) / l - bay.ty * o * way, y: p.y + ((q.y - p.y) * s) / l + bay.tx * o * way });
      const open = (s: number): boolean => {
        const e = at(s, -0.5);
        const i = at(s, 0.35);
        const dry = this.world.terrainAt(i.x, i.y) !== T.PLANK && !(this.world.flagsAt(i.x, i.y) & F.WATER);
        return dry || others.some((o) => inset(o, e.x, e.y) > -0.3 || inset(o, i.x, i.y) > -0.1);
      };
      let from = -1;
      for (let s = 0; s <= l + 0.2; s += 0.2) {
        const shut = s > l || open(s);
        if (!shut && from < 0) from = s;
        if (!shut || from < 0) continue;
        const end = Math.min(l, s);
        // Timbers come in lengths of three metres or so.
        const parts = Math.max(1, Math.round((end - from) / 3.2));
        if (end - from > 1.8) for (let k = 0; k < parts; k++) {
          const e = at(from + ((end - from) * k) / parts + 0.02, 0.07);
          const f = at(from + ((end - from) * (k + 1)) / parts - 0.02, 0.07);
          const he = this.height(e.x, e.y);
          const hf = this.height(f.x, f.y);
          if (he === he && hf === hf) this.sort(this.kerbs, (e.x + f.x) / 2, (e.y + f.y) / 2).push([e.x, he, e.y, f.x, hf, f.y]);
        }
        from = -1;
      }
    }
  }
  private sort<V>(into: Map<number, V[]>, x: number, y: number): V[] {
    const k = ((y / CHUNK) | 0) * CHUNKS_X + ((x / CHUNK) | 0);
    let list = into.get(k);
    if (!list) into.set(k, (list = []));
    return list;
  }
  /** One mesh for all the timber in a chunk, in world metres. Null where there is none. */
  geometry(chunk: number): BufferGeometry | null {
    const boards = this.boards.get(chunk);
    const beams = this.beams.get(chunk);
    if (!boards && !beams) return null;
    const s = new Shape();
    boards?.forEach((b, i) => {
      const age = hash2(i, chunk, 51);
      const k = 0.7 + hash2(i, chunk, 52) * 0.42;
      const c: C3 = age > 0.86 ? [88, 88, 66] : age > 0.45 ? [122, 110, 94] : [116, 96, 74];
      s.paint(c, L.WOOD, k).slab(b.top, THICK, b.gx, b.gy);
    });
    for (const [x0, h0, y0, x1, h1, y1] of this.kerbs.get(chunk) ?? []) {
      const len = Math.hypot(x1 - x0, h1 - h0, y1 - y0);
      s.paint([104, 90, 72], L.WOOD, 0.8 + hash2(Math.floor(x0 * 9), Math.floor(y0 * 9), 53) * 0.25)
        .push((x0 + x1) / 2, (h0 + h1) / 2, (y0 + y1) / 2, Math.atan2(x1 - x0, y1 - y0), -Math.asin((h1 - h0) / len)).box(0, 0, 0, 0.1, 0.085, len, 0.95, true).pop();
    }
    s.paint([70, 58, 46], L.WOOD);
    for (const b of beams ?? []) s.rod(b[0], b[1], b[2], b[3], b[4], b[5], 0.075, 0.07, 6);
    return s.build();
  }
}
