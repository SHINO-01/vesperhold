/** The lie of the land: one height grid, half a tile fine, read by the mesh, the shaders and every walking thing. */
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat } from 'three';
import { WORLD_H, WORLD_W, clamp, smooth } from '../game/constants.ts';
import { T } from '../game/terrain.ts';
import { TOWNS, type World, footprint } from '../game/World.ts';
import { Boardwalk } from './Boardwalk.ts';
import { fbm } from './Prng.ts';

export const GRID = 2;
export const GW = WORLD_W * GRID + 1;
export const GH = WORLD_H * GRID + 1;
/** Every pool and flooded street shares this level. */
export const WATER_Y = 0;
const TOWN_Y = 0.55;

const BED = new Float32Array(16).fill(NaN);
BED[T.DEEP] = -1.4;
BED[T.FLOOD] = -0.2;
BED[T.BRINE] = -0.24;
BED[T.SLAG] = -0.5;

export class Relief {
  /** What feet stand on: the ground, or the deck of a boardwalk. */
  readonly h = new Float32Array(GW * GH);
  /** The earth itself, which runs on underneath the boardwalks. */
  readonly bed = new Float32Array(GW * GH);
  readonly texture: DataTexture;
  readonly bedTexture: DataTexture;
  /** Ground material of each tile, with the mud or water that lies under planking. */
  readonly paint: Uint8Array;
  readonly walks: Boardwalk;

  constructor(world: World) {
    const n = WORLD_W * WORLD_H;
    const far = new Float32Array(n).fill(99);
    for (let i = 0; i < n; i++) if (BED[world.terrain[i] as number] === BED[world.terrain[i] as number]) far[i] = 0;
    // Two sweeps give each tile its distance to water.
    for (let pass = 0; pass < 2; pass++) {
      const s = pass === 0 ? 1 : -1;
      for (let k = 0; k < n; k++) {
        const i = pass === 0 ? k : n - 1 - k;
        const x = i % WORLD_W;
        const y = (i / WORLD_W) | 0;
        let d = far[i] as number;
        const px = x - s;
        const py = y - s;
        if (px >= 0 && px < WORLD_W) d = Math.min(d, (far[i - s] as number) + 1);
        if (py >= 0 && py < WORLD_H) {
          d = Math.min(d, (far[i - s * WORLD_W] as number) + 1);
          if (px >= 0 && px < WORLD_W) d = Math.min(d, (far[i - s * WORLD_W - s] as number) + 1.4);
          if (x + s >= 0 && x + s < WORLD_W) d = Math.min(d, (far[i - s * WORLD_W + s] as number) + 1.4);
        }
        far[i] = d;
      }
    }
    this.paint = under(world.terrain);
    const tile = new Float32Array(n);
    const land = new Float32Array(n).fill(NaN);
    for (let i = 0; i < n; i++) {
      const id = world.terrain[i] as number;
      const bed = BED[id] as number;
      if (bed === bed) {
        tile[i] = bed;
        continue;
      }
      const x = (i % WORLD_W) + 0.5;
      const y = ((i / WORLD_W) | 0) + 0.5;
      const e = (world.elevation[i] as number) / 255;
      const hill = Math.max(0, e - 0.28) * 7.5 * smooth(clamp(((far[i] as number) - 1) / 10, 0, 1));
      let v = 0.24 + hill + (fbm(x / 3, y / 3, 77, 2) - 0.5) * 0.22 * clamp((far[i] as number) / 3, 0, 1);
      for (const t of TOWNS) {
        const d = Math.hypot((x - t.x) / 1.15, y - t.y);
        if (d < 25) v = TOWN_Y + (v - TOWN_Y) * smooth(clamp((d - 15) / 10, 0, 1));
      }
      tile[i] = v;
      if (id === T.PLANK) tile[i] = Math.min(-0.3, BED[this.paint[i] as number] || 0);
      else land[i] = v;
    }
    this.walks = new Boardwalk(world, land);
    const at = (x: number, y: number): number => tile[clamp(y, 0, WORLD_H - 1) * WORLD_W + clamp(x, 0, WORLD_W - 1)] as number;
    const plank = (x: number, y: number): boolean => world.terrain[clamp(y, 0, WORLD_H - 1) * WORLD_W + clamp(x, 0, WORLD_W - 1)] === T.PLANK;
    for (let j = 0; j < GH; j++) {
      for (let i = 0; i < GW; i++) {
        const x1 = i >> 1;
        const y1 = j >> 1;
        const x0 = i & 1 ? x1 : x1 - 1;
        const y0 = j & 1 ? y1 : y1 - 1;
        const a = at(x0, y0);
        const b = at(x1, y0);
        const c = at(x0, y1);
        const d = at(x1, y1);
        const hi = Math.max(a, b, c, d);
        // Banks of deep water stay firm to the very edge, because people walk there.
        const k = j * GW + i;
        const v = Math.min(a, b, c, d) < -0.4 && hi > -0.4 ? Math.min(hi, 0.3) : (a + b + c + d) / 4;
        this.bed[k] = this.h[k] = v;
        const x = i / GRID;
        const y = j / GRID;
        if (!plank(x0, y0) && !plank(x1, y0) && !plank(x0, y1) && !plank(x1, y1) && !this.walks.covered(x, y)) continue;
        const board = this.walks.top[k] as number;
        const top = board === board ? board : this.walks.height(x, y);
        if (top !== top) continue;
        this.h[k] = top;
        // The bank holds its height right up to the first board.
        if (hi > 0) this.bed[k] = Math.min(hi, top - 0.05);
      }
    }
    for (const list of world.props) {
      for (const p of list) {
        const f = footprint(p.kind, p.x, p.y);
        if (f.w < 3) continue;
        this.level(world, f.x, f.y, f.w / 2 + 0.6, f.h / 2 + 0.6);
      }
    }
    this.texture = heights(this.h);
    this.bedTexture = heights(this.bed);
  }

  /** Cuts a level pad so a building does not hang off a slope. */
  private level(world: World, x: number, y: number, rx: number, ry: number): void {
    const y0 = Math.max(0.2, this.at(x, y));
    const skirt = 2.5;
    for (let j = Math.max(0, Math.floor((y - ry - skirt) * GRID)); j <= Math.min(GH - 1, (y + ry + skirt) * GRID); j++) {
      for (let i = Math.max(0, Math.floor((x - rx - skirt) * GRID)); i <= Math.min(GW - 1, (x + rx + skirt) * GRID); i++) {
        const wx = i / GRID;
        const wy = j / GRID;
        const d = Math.hypot(Math.max(0, Math.abs(wx - x) - rx), Math.max(0, Math.abs(wy - y) - ry));
        if (d >= skirt) continue;
        const k = j * GW + i;
        const v = this.h[k] as number;
        if (v < 0 && d > 0.5) continue;
        if (BED[world.terrainAt(wx, wy)] === BED[world.terrainAt(wx, wy)] && d > 0) continue;
        if (this.h[k] !== this.bed[k]) continue;
        this.bed[k] = this.h[k] = y0 + (v - y0) * smooth(d / skirt);
      }
    }
  }

  /** Height that feet stand on at a point, in metres. */
  at(x: number, y: number): number {
    return read(this.h, x, y);
  }
  /** Height of the earth at a point, below any boards. */
  ground(x: number, y: number): number {
    return read(this.bed, x, y);
  }
}

function read(h: Float32Array, x: number, y: number): number {
  const fx = clamp(x * GRID, 0, GW - 1.001);
  const fy = clamp(y * GRID, 0, GH - 1.001);
  const ix = fx | 0;
  const iy = fy | 0;
  const u = fx - ix;
  const v = fy - iy;
  const i = iy * GW + ix;
  const a = (h[i] as number) * (1 - u) + (h[i + 1] as number) * u;
  const b = (h[i + GW] as number) * (1 - u) + (h[i + GW + 1] as number) * u;
  return a * (1 - v) + b * v;
}

function heights(h: Float32Array): DataTexture {
  const px = new Uint16Array(h.length);
  for (let i = 0; i < px.length; i++) px[i] = DataUtils.toHalfFloat(h[i] as number);
  const t = new DataTexture(px, GW, GH, RedFormat, HalfFloatType);
  t.minFilter = t.magFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Swaps planking for whatever wet ground is nearest, so the water carries on beneath it. */
function under(terrain: Uint8Array): Uint8Array {
  const out = terrain.slice();
  let edge: number[] = [];
  const wet = (id: number | undefined): boolean => id !== undefined && BED[id] === BED[id];
  for (let i = 0; i < out.length; i++) if (out[i] === T.PLANK) edge.push(i);
  while (edge.length > 0) {
    const found: [number, number][] = [];
    const left: number[] = [];
    for (const i of edge) {
      const id = [i - 1, i + 1, i - WORLD_W, i + WORLD_W].map((k) => out[k]).find(wet);
      if (id === undefined) left.push(i);
      else found.push([i, id]);
    }
    for (const [i, id] of found) out[i] = id;
    if (found.length === 0) {
      for (const i of left) out[i] = T.MUD;
      break;
    }
    edge = left;
  }
  return out;
}
