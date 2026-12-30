/** A* on a 72-tile window around the start. All working memory is allocated once. */
import { WORLD_H, WORLD_W } from './constants.ts';
import { F } from './terrain.ts';
import type { World } from './World.ts';

const SIZE = 72;
const N = SIZE * SIZE;
const DX = [1, -1, 0, 0, 1, 1, -1, -1] as const;
const DY = [0, 0, 1, -1, 1, -1, 1, -1] as const;

export class Pathfinder {
  /** Waypoints in tiles, start excluded. Valid up to `length`. */
  readonly xs = new Float32Array(256);
  readonly ys = new Float32Array(256);
  length = 0;
  private readonly world: World;
  private readonly g = new Float32Array(N);
  private readonly f = new Float32Array(N);
  private readonly from = new Int16Array(N);
  private readonly stamp = new Uint32Array(N);
  private readonly closed = new Uint32Array(N);
  private readonly heap = new Int32Array(N * 4);
  private heapN = 0;
  private run = 0;

  constructor(world: World) {
    this.world = world;
  }

  /** Finds a path, or the closest reachable approach to the goal. Returns false when there is nowhere to go. */
  find(sx: number, sy: number, gx: number, gy: number, avoidWater = false): boolean {
    const w = this.world;
    const ox = Math.floor(sx) - SIZE / 2;
    const oy = Math.floor(sy) - SIZE / 2;
    const run = ++this.run;
    const start = (SIZE / 2) * SIZE + SIZE / 2;
    const tx = Math.floor(gx) - ox;
    const ty = Math.floor(gy) - oy;
    this.length = 0;
    this.heapN = 0;
    this.g[start] = 0;
    this.f[start] = 0;
    this.from[start] = -1;
    this.stamp[start] = run;
    this.push(start);
    let best = start;
    let bestH = 1e9;
    let visited = 0;
    while (this.heapN > 0 && visited < 3600) {
      const i = this.pop();
      if (this.closed[i] === run) continue;
      this.closed[i] = run;
      visited++;
      const x = i % SIZE;
      const y = (i / SIZE) | 0;
      const h = Math.hypot(x - tx, y - ty);
      if (h < bestH) {
        bestH = h;
        best = i;
      }
      if (x === tx && y === ty) break;
      for (let k = 0; k < 8; k++) {
        const nx = x + (DX[k] as number);
        const ny = y + (DY[k] as number);
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) continue;
        const wx = nx + ox;
        const wy = ny + oy;
        if (wx < 0 || wy < 0 || wx >= WORLD_W || wy >= WORLD_H) continue;
        const fl = w.flagsAt(wx, wy);
        if (fl & F.SOLID) continue;
        // No cutting corners past a solid tile.
        if (k >= 4 && (w.flagsAt(x + ox, wy) & F.SOLID || w.flagsAt(wx, y + oy) & F.SOLID)) continue;
        const j = ny * SIZE + nx;
        if (this.closed[j] === run) continue;
        const cost = (k >= 4 ? 1.414 : 1) * (fl & F.WATER ? (avoidWater ? 4 : 1.7) : fl & F.ROAD ? 0.85 : 1);
        const g = (this.g[i] as number) + cost;
        if (this.stamp[j] === run && g >= (this.g[j] as number)) continue;
        this.stamp[j] = run;
        this.g[j] = g;
        this.f[j] = g + Math.hypot(nx - tx, ny - ty) * 0.85;
        this.from[j] = i;
        this.push(j);
      }
    }
    if (best === start) return false;
    // Walk back once to count, once to write, then drop waypoints the walker can see past.
    let n = 0;
    for (let i = best; i !== start; i = this.from[i] as number) n++;
    const total = Math.min(n, this.xs.length);
    let skip = n - total;
    let at = total;
    for (let i = best; i !== start; i = this.from[i] as number) {
      if (skip > 0) {
        skip--;
        continue;
      }
      at--;
      this.xs[at] = (i % SIZE) + ox + 0.5;
      this.ys[at] = ((i / SIZE) | 0) + oy + 0.5;
    }
    this.length = this.smooth(sx, sy, total);
    if (bestH < 0.5 && !w.blocked(gx, gy, 0.28)) {
      this.xs[this.length - 1] = gx;
      this.ys[this.length - 1] = gy;
    }
    return true;
  }

  private smooth(sx: number, sy: number, n: number): number {
    let out = 0;
    let ax = sx;
    let ay = sy;
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && j - i < 14 && this.open(ax, ay, this.xs[j + 1] as number, this.ys[j + 1] as number)) j++;
      ax = this.xs[j] as number;
      ay = this.ys[j] as number;
      this.xs[out] = ax;
      this.ys[out] = ay;
      out++;
      i = j + 1;
    }
    return out;
  }
  private open(x0: number, y0: number, x1: number, y1: number): boolean {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 4);
    for (let i = 1; i <= n; i++) if (this.world.blocked(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, 0.34)) return false;
    return true;
  }

  private push(i: number): void {
    const h = this.heap;
    let c = this.heapN++;
    const f = this.f[i] as number;
    while (c > 0) {
      const p = (c - 1) >> 1;
      const v = h[p] as number;
      if ((this.f[v] as number) <= f) break;
      h[c] = v;
      c = p;
    }
    h[c] = i;
  }
  private pop(): number {
    const h = this.heap;
    const top = h[0] as number;
    const last = h[--this.heapN] as number;
    const f = this.f[last] as number;
    let p = 0;
    for (;;) {
      let c = p * 2 + 1;
      if (c >= this.heapN) break;
      if (c + 1 < this.heapN && (this.f[h[c + 1] as number] as number) < (this.f[h[c] as number] as number)) c++;
      if ((this.f[h[c] as number] as number) >= f) break;
      h[p] = h[c] as number;
      p = c;
    }
    h[p] = last;
    return top;
  }
}
