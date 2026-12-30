/** Which tiles the traveller has a clear line to. Names and health bars obey it, so nothing is given away through a wall. */
import { LOS_RADIUS } from '../game/constants.ts';
import { F } from '../game/terrain.ts';
import type { World } from '../game/World.ts';

export const FOW_SIZE = 64;
const HALF = FOW_SIZE / 2;
const RAYS = 220;

export class FogOfWar {
  private readonly seen = new Uint8Array(FOW_SIZE * FOW_SIZE);
  private originX = 0;
  private originY = 0;
  private lastX = -1e6;
  private lastY = -1e6;

  visible(x: number, y: number): boolean {
    const lx = (x | 0) - this.originX;
    const ly = (y | 0) - this.originY;
    if (lx < 0 || ly < 0 || lx >= FOW_SIZE || ly >= FOW_SIZE) return false;
    return this.seen[ly * FOW_SIZE + lx] === 1;
  }

  /** Recast only when the viewer steps onto another tile. */
  update(world: World, x: number, y: number): void {
    const tx = x | 0;
    const ty = y | 0;
    if (tx === this.lastX && ty === this.lastY) return;
    this.lastX = tx;
    this.lastY = ty;
    this.originX = tx - HALF;
    this.originY = ty - HALF;
    this.seen.fill(0);
    for (let i = 0; i < RAYS; i++) {
      const a = (i / RAYS) * Math.PI * 2;
      const dx = Math.cos(a) * 0.5;
      const dy = Math.sin(a) * 0.5;
      let px = tx + 0.5;
      let py = ty + 0.5;
      for (let s = 0; s < LOS_RADIUS * 2; s++) {
        this.seen[(Math.floor(py) - this.originY) * FOW_SIZE + Math.floor(px) - this.originX] = 1;
        if (world.flagsAt(px, py) & F.OPAQUE) break;
        px += dx;
        py += dy;
      }
    }
  }
}
