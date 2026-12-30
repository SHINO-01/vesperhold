/**
 * Walking distance from everywhere to one place, for trails that cross the whole map.
 * The A* window is 72 tiles wide and would lead people into lakes on the way to the next town.
 */
import { WORLD_H, WORLD_W } from './constants.ts';
import { F } from './terrain.ts';
import type { World } from './World.ts';

const N = WORLD_W * WORLD_H;
const DX = [1, -1, 0, 0, 1, 1, -1, -1] as const;
const DY = [0, 0, 1, -1, 1, -1, 1, -1] as const;

export class Wayfinder {
  /** Where to head next. Filled in by `leg`. */
  readonly to = { x: 0, y: 0 };
  private readonly world: World;
  private readonly cost = new Float32Array(N);
  private readonly next = new Int32Array(N);
  private readonly heap = new Int32Array(N * 3);
  private n = 0;
  private gx = -99;
  private gy = -99;

  constructor(world: World) {
    this.world = world;
  }

  /** Works out the field again when the goal has moved far enough to matter. */
  aim(x: number, y: number): void {
    if (Math.hypot(x - this.gx, y - this.gy) < 8) return;
    this.gx = x;
    this.gy = y;
    const { cost, next, world } = this;
    cost.fill(Infinity);
    next.fill(-1);
    this.n = 0;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    // The goal itself may stand on something solid, so start from the ground around it.
    for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
      const px = cx + ox;
      const py = cy + oy;
      if (px < 0 || py < 0 || px >= WORLD_W || py >= WORLD_H || world.flagsAt(px, py) & F.SOLID) continue;
      cost[py * WORLD_W + px] = Math.hypot(ox, oy);
      this.push(py * WORLD_W + px);
    }
    while (this.n > 0) {
      const i = this.pop();
      const c = cost[i] as number;
      const px = i % WORLD_W;
      const py = (i / WORLD_W) | 0;
      for (let k = 0; k < 8; k++) {
        const nx = px + (DX[k] as number);
        const ny = py + (DY[k] as number);
        if (nx < 0 || ny < 0 || nx >= WORLD_W || ny >= WORLD_H) continue;
        const f = world.flagsAt(nx, ny);
        if (f & F.SOLID) continue;
        if (k >= 4 && (world.flagsAt(px, ny) & F.SOLID || world.flagsAt(nx, py) & F.SOLID)) continue;
        const j = ny * WORLD_W + nx;
        const to = c + (k >= 4 ? 1.414 : 1) * (f & F.ROAD ? 0.7 : f & F.WATER ? 2.2 : 1);
        if (to >= (cost[j] as number) - 1e-4 || this.n >= this.heap.length) continue;
        cost[j] = to;
        next[j] = i;
        this.push(j);
      }
    }
  }

  /** The point `steps` tiles along the way from here. False when there is no way. */
  leg(x: number, y: number, steps: number): boolean {
    let i = Math.floor(y) * WORLD_W + Math.floor(x);
    if (!Number.isFinite(this.cost[i] ?? Infinity)) return false;
    for (let s = 0; s < steps; s++) {
      const j = this.next[i] as number;
      if (j < 0) break;
      i = j;
    }
    this.to.x = (i % WORLD_W) + 0.5;
    this.to.y = ((i / WORLD_W) | 0) + 0.5;
    return true;
  }

  private push(i: number): void {
    const h = this.heap;
    const v = this.cost[i] as number;
    let c = this.n++;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if ((this.cost[h[p] as number] as number) <= v) break;
      h[c] = h[p] as number;
      c = p;
    }
    h[c] = i;
  }
  private pop(): number {
    const h = this.heap;
    const top = h[0] as number;
    const last = h[--this.n] as number;
    const v = this.cost[last] as number;
    let p = 0;
    for (;;) {
      let c = p * 2 + 1;
      if (c >= this.n) break;
      if (c + 1 < this.n && (this.cost[h[c + 1] as number] as number) < (this.cost[h[c] as number] as number)) c++;
      if ((this.cost[h[c] as number] as number) >= v) break;
      h[p] = h[c] as number;
      p = c;
    }
    h[p] = last;
    return top;
  }
}
