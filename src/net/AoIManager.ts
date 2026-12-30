/** Area of interest: which chunk rooms a player listens to. */
import { CHUNK, CHUNKS_X, CHUNKS_Y, clamp } from '../game/constants.ts';
import type { BiomeKey } from '../game/terrain.ts';

/** Distance past a chunk edge before the interest set moves, so walking a border does not thrash rooms. */
export const HYSTERESIS = 2.5;

export const chunkOf = (v: number, max: number): number => clamp(Math.floor(v / CHUNK), 0, max - 1);
export const chunkIndexOf = (cx: number, cy: number): number => cy * CHUNKS_X + cx;
export const roomName = (biome: BiomeKey, cx: number, cy: number): string => `dredge-chunk-${biome}-${cx}-${cy}`;

/** The active chunk and its neighbours, clipped at the world edge. Active chunk first. */
export function neighbourhood(cx: number, cy: number): number[] {
  const out = [chunkIndexOf(cx, cy)];
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const x = cx + ox;
      const y = cy + oy;
      if ((ox === 0 && oy === 0) || x < 0 || y < 0 || x >= CHUNKS_X || y >= CHUNKS_Y) continue;
      out.push(chunkIndexOf(x, y));
    }
  }
  return out;
}

export class AoIManager {
  cx = -1;
  cy = -1;
  active = -1;
  rooms: number[] = [];

  /** Returns true when the active chunk changed. */
  update(x: number, y: number): boolean {
    const nx = chunkOf(x, CHUNKS_X);
    const ny = chunkOf(y, CHUNKS_Y);
    if (nx === this.cx && ny === this.cy) return false;
    if (this.active >= 0) {
      const px = Math.max(this.cx * CHUNK - x, x - (this.cx + 1) * CHUNK, 0);
      const py = Math.max(this.cy * CHUNK - y, y - (this.cy + 1) * CHUNK, 0);
      if (Math.max(px, py) < HYSTERESIS) return false;
    }
    this.cx = nx;
    this.cy = ny;
    this.active = chunkIndexOf(nx, ny);
    this.rooms = neighbourhood(nx, ny);
    return true;
  }
}
