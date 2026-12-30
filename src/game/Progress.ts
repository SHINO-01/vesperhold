/** Levels, trades and exploration. Pure functions over a Character, so the host, the interface and tests agree. */
import type { MobId } from './content/creatures.ts';
import { CHUNK, WORLD_H, WORLD_W, clamp } from './constants.ts';

export const MAX_LEVEL = 20;
/** Experience needed to go from `level` to the next one. */
export const xpStep = (level: number): number => 100 + 50 * (level - 1);
/** Total experience at which a level begins. */
export const xpAt = (level: number): number => 100 * (level - 1) + (50 * (level - 1) * (level - 2)) / 2;
export const MAX_XP = xpAt(MAX_LEVEL);

export function levelOf(xp: number): number {
  let n = 1;
  while (n < MAX_LEVEL && xp >= xpAt(n + 1)) n++;
  return n;
}
/** How far through the current level, 0 to 1. */
export function levelPart(xp: number): number {
  const n = levelOf(xp);
  return n >= MAX_LEVEL ? 1 : (xp - xpAt(n)) / xpStep(n);
}
export const levelVitality = (level: number): number => (level - 1) * 4;
/** Damage multiplier. The room host applies it, so it is worked out from the level alone. */
export const power = (level: number): number => 1 + (clamp(level, 1, MAX_LEVEL) - 1) * 0.03;
/** Level at which each of the three allegiance skills opens. */
export const SKILL_LEVEL = [1, 2, 4] as const;

export const KILL_XP: Record<MobId, number> = {
  ashStag: 8, cairnCrow: 4, lanternMoth: 2, dredgeHound: 18, mireCarp: 5, glassBeetle: 4, hollowBoar: 17, vesperBat: 8, boneMule: 0, cinderDrake: 26,
  hollowed: 14, unbound: 32, graft: 24, phantom: 0,
};
export const XP = { gather: 3, brew: 8, crate: 30, rift: 30, ward: 15, leak: 60, record: 10, tribute: 12, sabotage: 35, codex: 10, place: 30, truth: 40, cell: 2, breach: 130 } as const;

/* ------------------------------------------------------------------ trades */

export const TRADE_IDS = ['forage', 'brew', 'haul'] as const;
export type TradeId = (typeof TRADE_IDS)[number];
export const MAX_RANK = 10;
export const rankOf = (points: number): number => Math.min(MAX_RANK, Math.floor(Math.sqrt(points / 3)));
export const rankPart = (points: number): number => {
  const r = rankOf(points);
  return r >= MAX_RANK ? 1 : (points - 3 * r * r) / (3 * (r + 1) * (r + 1) - 3 * r * r);
};
export const TRADES: Record<TradeId, { name: string; icon: string; how: string; gives: (rank: number) => string }> = {
  forage: { name: 'Foraging', icon: 'fern', how: 'Goes up when you pick plants.', gives: (r) => `${r * 4}% chance of an extra one each time you pick` },
  brew: { name: 'Brewing', icon: 'cauldron', how: 'Goes up when you brew.', gives: (r) => `${r * 3}% chance of a second bottle` },
  haul: { name: 'Hauling', icon: 'crate', how: 'Goes up when you sell smuggled crates.', gives: (r) => `crates sell for ${r * 3}% more, and guards search you less` },
};

/* ------------------------------------------------------------------ exploration */

export const CELL = CHUNK / 4;
export const CELLS_X = WORLD_W / CELL;
export const CELLS_Y = WORLD_H / CELL;
const CELLS = CELLS_X * CELLS_Y;

/** Which parts of the map somebody has walked through, one bit for each 8-tile square. */
export class Explored {
  readonly bits = new Uint8Array(CELLS / 8);
  count = 0;

  constructor(saved = '') {
    for (let i = 0; i < this.bits.length; i++) {
      const v = Number.parseInt(saved.slice(i * 2, i * 2 + 2), 16);
      this.bits[i] = Number.isNaN(v) ? 0 : v;
    }
    for (let i = 0; i < CELLS; i++) if (this.has(i)) this.count++;
  }
  has(i: number): boolean {
    return ((this.bits[i >> 3] as number) & (1 << (i & 7))) !== 0;
  }
  /** Whether the square holding a point has been uncovered. */
  at(x: number, y: number): boolean {
    return this.has(Math.floor(y / CELL) * CELLS_X + Math.floor(x / CELL));
  }
  /** Uncovers the squares around a point. Returns how many were new. */
  visit(x: number, y: number): number {
    let fresh = 0;
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const nx = cx + ox;
      const ny = cy + oy;
      if (nx < 0 || ny < 0 || nx >= CELLS_X || ny >= CELLS_Y) continue;
      const i = ny * CELLS_X + nx;
      if (this.has(i)) continue;
      this.bits[i >> 3] = (this.bits[i >> 3] as number) | (1 << (i & 7));
      fresh++;
    }
    this.count += fresh;
    return fresh;
  }
  get part(): number {
    return this.count / CELLS;
  }
  save(): string {
    let s = '';
    for (const b of this.bits) s += b.toString(16).padStart(2, '0');
    return s;
  }
}
