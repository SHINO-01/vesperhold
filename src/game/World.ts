/**
 * The map. One contiguous 256x192 tile world, generated from a fixed seed so every peer
 * builds the same ground without sending a byte of it.
 */
import { fbm, hash2, mulberry32, type Rng } from '../engine/Prng.ts';
import { CHUNK, CHUNKS_X, CHUNKS_Y, WORLD_H, WORLD_SEED, WORLD_W, clamp } from './constants.ts';
import { B, BIOME_IDS, F, T, type BiomeId, type BiomeKey } from './terrain.ts';
import { type Bay, type Pt, bays, corners, ease, inset, join } from './roads.ts';
import type { FloraId } from './content/flora.ts';
import type { NpcDef } from './content/npcs.ts';
import { NPCS } from './content/npcs.ts';

export type PropKind =
  | 'cedar' | 'deadtree' | 'willow' | 'oak' | 'vine' | 'rock' | 'obsidian' | 'saltrock' | 'stump'
  | 'tavern' | 'house' | 'wardtower' | 'belltower' | 'watchtower' | 'outpost' | 'board' | 'notice' | 'stall'
  | 'brazier' | 'lamp' | 'well' | 'crates' | 'fence' | 'grave' | 'dragonbone' | 'pylon' | 'checkpoint'
  | 'aqueduct' | 'valve' | 'rift' | 'saltbound' | 'shrine' | 'tent' | 'wreck' | 'stable' | 'wyrm' | 'timebleed'
  | 'reeds' | 'tussock' | 'cauldron' | 'pit';

export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  biome: BiomeId;
  variant: number;
  flip: boolean;
}

export type SpotType =
  | 'board' | 'contracts' | 'market' | 'tavern' | 'hearth' | 'checkpoint' | 'valve' | 'pylon' | 'shipment'
  | 'hq' | 'rift' | 'timebleed' | 'wyrm' | 'stable' | 'cauldron' | 'saltbound' | 'falsebell' | 'echo' | 'npc' | 'cache'
  | 'wardtower';

export interface Spot {
  id: string;
  type: SpotType;
  x: number;
  y: number;
  biome: BiomeId;
  town: TownId | null;
  npc?: NpcDef;
}

export interface FloraNode { id: number; kind: FloraId; x: number; y: number; biome: BiomeId }
export interface MobSpawn { kind: string; x: number; y: number; biome: BiomeId; chunk: number }

export type TownId = 'aurelmark' | 'brinehollow' | 'thornwake' | 'slagwatch' | 'vesperhold';
export interface Town { id: TownId; name: string; note: string; tavern: string; region: BiomeKey; biome: BiomeId; x: number; y: number }

export const TOWNS: readonly Town[] = [
  // The note is what the journal says about the town.
  { id: 'aurelmark', name: 'Aurelmark', tavern: 'The Gilt Ewer', region: 'gilded', biome: B.GILDED, x: 58, y: 38, note: "Capital of the Marches. Clean streets, good wine, and a rule against tracking mud indoors." },
  { id: 'brinehollow', name: 'Brinehollow', tavern: 'The Salted Tongue', region: 'salt', biome: B.SALT, x: 202, y: 146, note: "Salt town on the flats. Bette's place does a decent carp pie if you don't ask about the carp." },
  { id: 'thornwake', name: 'Thornwake', tavern: 'The Bruised Bough', region: 'blackbough', biome: B.BLACKBOUGH, x: 48, y: 142, note: "Coven town in the woods. Walk on the marked paths, and yes, they do mean you." },
  { id: 'slagwatch', name: 'Slagwatch', tavern: 'The Last Ember', region: 'cinder', biome: B.CINDER, x: 200, y: 42, note: "Mining town under the Conclave relays. The lamps flicker whenever the relays draw." },
  { id: 'vesperhold', name: 'Vesperhold', tavern: 'The Drowned Lantern', region: 'sunken', biome: B.SUNKEN, x: 126, y: 98, note: "Half of it's under water. The other half is on stilts and complaining about the first half." },
];
export const townOf = (region: BiomeKey): Town => TOWNS.find((t) => t.region === region) as Town;

/** Street plans. `m` mirrors a town east to west, `swap` trades the market side with the well side. */
const PLANS: Record<TownId, { m: 1 | -1; swap: boolean; loft: number }> = {
  vesperhold: { m: 1, swap: false, loft: 1 },
  aurelmark: { m: -1, swap: true, loft: 2 },
  brinehollow: { m: -1, swap: false, loft: 0 },
  thornwake: { m: 1, swap: true, loft: -1 },
  slagwatch: { m: -1, swap: true, loft: 0 },
};

const CENTERS: readonly (readonly [number, number, BiomeId])[] = [
  [58, 36, B.GILDED], [202, 146, B.SALT], [46, 144, B.BLACKBOUGH], [202, 40, B.CINDER], [126, 100, B.SUNKEN],
];

/** Spawn beside the dying brazier, north-west of Vesperhold, on the Gilded Marches border. */
export const SPAWN = { x: 104.5, y: 78.5 } as const;
/** Places around the first fire where a new character can start, in paces from it, so people who arrive together aren't standing in each other. */
export const STARTS = [
  [0, 0], [-1.8, 0.3], [0.2, -1.9], [2, -2.6], [-1.5, -2.6], [3.4, -1], [1.6, 1.4],
  [0.9, 3], [-2.2, 1.9], [-4, -0.1], [-3.7, 1.5], [4.9, 0.3], [2.6, 2.9],
] as const;
/** One of those places, picked by a roll from 0 up to 1. */
export function startSpot(roll = Math.random()): { x: number; y: number } {
  const [dx, dy] = STARTS[Math.floor(roll * STARTS.length)] ?? STARTS[0];
  return { x: SPAWN.x + dx, y: SPAWN.y + dy };
}

/** Open places around a fire where somebody can wake, in two rings, all near enough to feel the warmth. */
export function firesidePlaces(world: World, fire: Pt): Pt[] {
  const out: Pt[] = [];
  for (const [r, n, turn] of [[1.7, 6, 0.3], [3.3, 12, 0]] as const) {
    for (let i = 0; i < n; i++) {
      const a = ((i + turn) / n) * Math.PI * 2;
      const x = fire.x + Math.cos(a) * r;
      const y = fire.y + Math.sin(a) * r;
      if (world.blocked(x, y, 0.38) || !(world.flagsAt(x, y) & F.REACH) || world.flagsAt(x, y) & F.WATER) continue;
      if (world.spots.some((s) => Math.hypot(s.x - x, s.y - y) < 1)) continue;
      if ((world.flora[world.chunkIndex(x, y)] ?? []).some((f) => Math.hypot(f.x - x, f.y - y) < 0.7)) continue;
      out.push({ x, y });
    }
  }
  return out;
}
/** Picks a place nobody is standing on. If they're all taken, any of them will do. */
export function freePlace(places: readonly Pt[], others: readonly Pt[], roll = Math.random()): Pt | null {
  const free = places.filter((p) => others.every((o) => Math.hypot(o.x - p.x, o.y - p.y) > 1.2));
  const from = free.length > 0 ? free : places;
  return from[Math.floor(roll * from.length)] ?? null;
}

/** Named places outside the towns. Reaching one puts it on the map. */
export interface Landmark { id: string; name: string; note: string; x: number; y: number }
export const LANDMARKS: readonly Landmark[] = [
  { id: 'post', name: 'Border Post', note: "Where the east road comes in. One brazier, one broken cart, and nobody's been paid since spring.", x: SPAWN.x, y: SPAWN.y },
  { id: 'aqueduct', name: 'The Long Aqueduct', note: "Carries Aurelmark's water. There's an open basin by the valve and one guard, who sleeps.", x: 32, y: 62 },
  { id: 'aurel', name: 'Aurel Rise', note: 'An old shrine on a hill. The statue has been chiselled off at the ankles.', x: 92, y: 24.5 },
  { id: 'pit', name: 'East Pit', note: 'The Red Seal digs here after dark. The crates are stencilled SALT.', x: 228, y: 122 },
  { id: 'orchard', name: "Hessam's Orchard", note: 'Forty dead apple trees on a salt flat, still in rows.', x: 182, y: 126 },
  { id: 'market', name: 'The Stopped Market', note: 'People turned to salt halfway through their shopping.', x: 214, y: 172 },
  { id: 'pits', name: "The Soldiers' Pits", note: 'Nine marked graves and a great deal of soft ground around them.', x: 24, y: 118 },
  { id: 'coven', name: 'Coven Camp', note: 'Two tents and a shared cauldron. Wipe the ladle when you finish.', x: 24, y: 164 },
  { id: 'eggs', name: 'The Hollow of Eggs', note: 'A nest the size of a barn. Empty.', x: 74, y: 122 },
  { id: 'relayw', name: 'West Relay', note: "Two Conclave pylons. They're loudest around three in the morning.", x: 170, y: 24 },
  { id: 'relaye', name: 'East Relay', note: 'One pylon and a stack of open crates. Usually no one about.', x: 236, y: 58 },
  { id: 'basin', name: 'Iron Basin', note: 'Warm underfoot, even in snow. The miners stay out of it.', x: 232, y: 20 },
  { id: 'orrin', name: "Saint Orrin's Parish", note: 'A bell tower standing in floodwater. The rest of the church is under it.', x: 142, y: 76 },
  { id: 'wedding', name: 'The Stopped Wedding', note: 'Five guests turned to salt. The bride got away, according to Maud.', x: 118, y: 122 },
];
/** What people call each fissure. */
export const RIFT_NAMES: Record<string, string> = {
  'rift:salt:a': 'Weeping Gap', 'rift:salt:b': "Cartwright's Drop", 'rift:blackbough:a': 'Rootfall', 'rift:cinder:a': 'Shaft Nine',
  'rift:cinder:b': 'Bruise Hollow', 'rift:sunken:a': "Tanner's Sink", 'rift:sunken:b': 'West Dike',
};

const SOLID_PROPS: Partial<Record<PropKind, readonly [number, number]>> = {
  cedar: [1, 1], deadtree: [1, 1], willow: [1, 1], oak: [1, 1], rock: [1, 1], obsidian: [2, 1], saltrock: [1, 1],
  tavern: [6, 4], house: [4, 3], wardtower: [2, 2], belltower: [3, 3], watchtower: [2, 2], outpost: [4, 3],
  board: [2, 1], notice: [1, 1], stall: [3, 1], brazier: [1, 1], well: [2, 1], crates: [1, 1], fence: [2, 1],
  dragonbone: [3, 1], pylon: [1, 1], valve: [1, 1], saltbound: [1, 1], shrine: [1, 1], tent: [3, 2], wreck: [2, 1],
  stable: [3, 2], wyrm: [8, 3], cauldron: [1, 1], aqueduct: [1, 1],
};
/** Middle and size of the ground a prop stands on. Its front is the south edge. */
export function footprint(kind: PropKind, x: number, y: number): { x: number; y: number; w: number; h: number } {
  const size = SOLID_PROPS[kind];
  if (!size) return { x, y, w: 0, h: 0 };
  const [w, h] = size;
  return { x: Math.round(x - w / 2) + w / 2, y: Math.ceil(y) - h / 2, w, h };
}
const OPAQUE = new Set<PropKind>(['tavern', 'house', 'belltower', 'outpost', 'obsidian']);

export class World {
  readonly terrain = new Uint8Array(WORLD_W * WORLD_H);
  readonly flags = new Uint8Array(WORLD_W * WORLD_H);
  readonly biome = new Uint8Array(WORLD_W * WORLD_H);
  readonly elevation = new Uint8Array(WORLD_W * WORLD_H);
  readonly props: Prop[][] = [];
  readonly flora: FloraNode[][] = [];
  readonly mobs: MobSpawn[] = [];
  readonly spots: Spot[] = [];
  /** Timber decks over wet ground, each a run of straight bays. Earlier ones run through; later ones butt up to them. */
  readonly decks: Bay[][] = [];
  private readonly roads: Pt[][] = [];
  /** The ground as it was before anyone built on it. */
  private wild = new Uint8Array(0);
  readonly seed: number;
  private readonly rng: Rng;
  private floraId = 1;

  constructor(seed = WORLD_SEED) {
    this.seed = seed;
    this.rng = mulberry32(seed);
    for (let i = 0; i < CHUNKS_X * CHUNKS_Y; i++) {
      this.props.push([]);
      this.flora.push([]);
    }
    this.paintBiomes();
    this.wild = this.terrain.slice();
    this.carveRoads();
    for (const t of TOWNS) this.buildTown(t);
    this.buildLandmarks();
    this.buildSpawn();
    this.sealBorder();
    this.buildDecks();
    this.scatterProps();
    this.floodReachable();
    this.scatterFlora();
    this.scatterMobs();
  }

  /* ---------------------------------------------------------------- lookups: O(1), allocation free */

  idx(tx: number, ty: number): number {
    return ty * WORLD_W + tx;
  }
  terrainAt(x: number, y: number): number {
    const tx = x | 0;
    const ty = y | 0;
    if (x < 0 || y < 0 || tx >= WORLD_W || ty >= WORLD_H) return T.DEEP;
    return this.terrain[ty * WORLD_W + tx] as number;
  }
  flagsAt(x: number, y: number): number {
    const tx = x | 0;
    const ty = y | 0;
    if (x < 0 || y < 0 || tx >= WORLD_W || ty >= WORLD_H) return F.SOLID;
    return this.flags[ty * WORLD_W + tx] as number;
  }
  biomeAt(x: number, y: number): BiomeId {
    const tx = clamp(x | 0, 0, WORLD_W - 1);
    const ty = clamp(y | 0, 0, WORLD_H - 1);
    return this.biome[ty * WORLD_W + tx] as BiomeId;
  }
  solid(x: number, y: number): boolean {
    return (this.flagsAt(x, y) & F.SOLID) !== 0;
  }
  /** Circle against the tile grid, using the four corners of its bounding box. */
  blocked(x: number, y: number, r: number): boolean {
    return this.solid(x - r, y - r * 0.6) || this.solid(x + r, y - r * 0.6)
      || this.solid(x - r, y + r * 0.6) || this.solid(x + r, y + r * 0.6);
  }
  /** Straight-line walk across the grid. True when nothing opaque stands between the points. */
  sightline(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) * 2);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.flagsAt(x0 + dx * t, y0 + dy * t) & F.OPAQUE) return false;
    }
    return true;
  }
  chunkIndex(x: number, y: number): number {
    const cx = clamp((x / CHUNK) | 0, 0, CHUNKS_X - 1);
    const cy = clamp((y / CHUNK) | 0, 0, CHUNKS_Y - 1);
    return cy * CHUNKS_X + cx;
  }
  /** A chunk takes the biome found at its centre. Room names depend on this. */
  chunkBiome(cx: number, cy: number): BiomeKey {
    const b = this.biomeAt(cx * CHUNK + CHUNK / 2, cy * CHUNK + CHUNK / 2);
    return BIOME_IDS[b];
  }

  /* ---------------------------------------------------------------- generation */

  private paintBiomes(): void {
    const s = this.seed;
    for (let y = 0; y < WORLD_H; y++) {
      for (let x = 0; x < WORLD_W; x++) {
        const wx = x + (fbm(x / 22, y / 22, s + 1, 4) - 0.5) * 44;
        const wy = y + (fbm(x / 22, y / 22, s + 2, 4) - 0.5) * 44;
        let best = 1e9;
        let biome: BiomeId = B.SUNKEN;
        for (const c of CENTERS) {
          const dx = (wx - c[0]) * 0.92;
          const dy = wy - c[1];
          const d = dx * dx + dy * dy;
          if (d < best) {
            best = d;
            biome = c[2];
          }
        }
        const i = this.idx(x, y);
        this.biome[i] = biome;
        this.elevation[i] = fbm(x / 28, y / 28, s + 7, 4) * 255;
        this.terrain[i] = this.groundFor(biome, x, y);
        this.flags[i] = waterFlag(this.terrain[i] as number);
      }
    }
  }

  private groundFor(b: BiomeId, x: number, y: number): number {
    const s = this.seed;
    const n = fbm(x / 13, y / 13, s + 20 + b, 4);
    const m = fbm(x / 6, y / 6, s + 40 + b, 3);
    switch (b) {
      case B.GILDED:
        return n > 0.66 ? T.LIMESTONE : m < 0.3 ? T.ROAD : T.OCHRE;
      case B.SALT:
        return n > 0.7 ? T.DEEP : n > 0.62 ? T.BRINE : m < 0.33 ? T.MUD : T.SALT;
      case B.BLACKBOUGH:
        return n > 0.73 ? T.FLOOD : m > 0.5 ? T.MOSS : T.PEAT;
      case B.CINDER:
        return n > 0.7 ? T.SLAG : m > 0.53 ? T.IRON : T.BASALT;
      case B.SUNKEN:
        return n > 0.66 ? T.DEEP : n > 0.53 ? T.FLOOD : m > 0.52 ? T.COBBLE : T.MUD;
    }
  }

  private set(x: number, y: number, terrain: number, extra = 0): void {
    if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return;
    const i = this.idx(x, y);
    this.terrain[i] = terrain;
    this.flags[i] = waterFlag(terrain) | extra;
  }

  private carveRoads(): void {
    const hub = TOWNS[4] as Town;
    for (let i = 0; i < 4; i++) this.road(TOWNS[i] as Town, hub, 100 + i);
    this.road(TOWNS[0] as Town, TOWNS[3] as Town, 111);
    this.road(TOWNS[0] as Town, TOWNS[2] as Town, 112);
    this.road(TOWNS[2] as Town, TOWNS[1] as Town, 113);
    this.road(TOWNS[3] as Town, TOWNS[1] as Town, 114);
  }

  private road(a: Pt, b: Pt, seed: number, width = 1.6): void {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    const steps = Math.ceil(len * 2);
    // Long roads wander. A short track goes nearly straight to where it is going.
    const sway = 40 * clamp(len / 100, 0.2, 1);
    const line: Pt[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const off = (fbm(t * clamp(len / 15, 1.5, 7), seed, this.seed + seed, 3) - 0.5) * sway * Math.sin(t * Math.PI);
      line.push({ x: a.x + (b.x - a.x) * t + nx * off, y: a.y + (b.y - a.y) * t + ny * off });
    }
    for (const part of join(ease(line), this.roads)) {
      this.roads.push(part);
      for (const p of part) this.pave(p, width);
    }
  }
  /** Lays road over dry ground, and marks wet ground for a deck. */
  private pave(p: Pt, width: number, dry = false): void {
    const r = width + 0.65;
    for (let y = Math.floor(p.y - r); y <= p.y + r; y++) {
      for (let x = Math.floor(p.x - r); x <= p.x + r; x++) {
        if (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) > r || x < 1 || y < 1 || x >= WORLD_W - 1 || y >= WORLD_H - 1) continue;
        const k = this.idx(x, y);
        // Late tracks stop at town ground and never cut through a building.
        if ((this.flags[k] as number) & (F.PROP | F.SAFE)) continue;
        const cur = this.terrain[k] as number;
        const wet = cur === T.PLANK || waterFlag(cur) !== 0;
        const bm = this.biome[k];
        const paved = bm === B.SUNKEN ? T.COBBLE : bm === B.GILDED ? T.LIMESTONE : bm === B.CINDER ? T.IRON : T.ROAD;
        this.set(x, y, wet && !dry ? T.PLANK : paved, F.ROAD);
      }
    }
  }

  /** Works out one clean timber deck for each stretch of road over water, and trims the ground to fit it. */
  private buildDecks(): void {
    const wet = (p: Pt): boolean => {
      for (let k = 0; k < 5; k++) {
        const a = k * Math.PI * 0.5;
        const o = k === 4 ? 0 : 1.1;
        if (this.terrainAt(p.x + Math.cos(a) * o, p.y + Math.sin(a) * o) === T.PLANK) return true;
      }
      return false;
    };
    for (const line of this.roads) {
      for (let i = 0; i < line.length; i++) {
        if (!wet(line[i] as Pt)) continue;
        let end = i;
        // Carry on over any islet too small to be worth stepping down to.
        for (let k = i; k < line.length && k - end < 9 && !(this.flagsAt((line[k] as Pt).x, (line[k] as Pt).y) & F.SAFE); k++) if (wet(line[k] as Pt)) end = k;
        if (end - i < 8 && !(i === 0 || end === line.length - 1)) for (let k = Math.max(0, i - 2); k <= Math.min(line.length - 1, end + 2); k++) this.pave(line[k] as Pt, 1.9, true);
        else {
          const run = line.slice(Math.max(0, i - 2), end + 3);
          if (run.length > 3) this.decks.push(bays(corners(run)));
        }
        i = end;
      }
    }
    const under = new Uint8Array(this.terrain.length);
    for (const deck of this.decks) {
      const first = (deck[0] as Bay).from;
      const last = (deck[deck.length - 1] as Bay).to;
      for (const b of deck) {
        const xs = b.corners.map((c) => c.x);
        const ys = b.corners.map((c) => c.y);
        for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
          for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
            if (x < 1 || y < 1 || x >= WORLD_W - 1 || y >= WORLD_H - 1 || inset(b, x + 0.5, y + 0.5) < 0.08) continue;
            const k = this.idx(x, y);
            if ((this.flags[k] as number) & (F.PROP | F.SAFE)) continue;
            const soaked = this.terrain[k] === T.PLANK || waterFlag(this.terrain[k] as number) !== 0;
            const ends = Math.min(Math.hypot(x + 0.5 - first.x, y + 0.5 - first.y), Math.hypot(x + 0.5 - last.x, y + 0.5 - last.y));
            if (soaked || ends > 2.4) under[k] = 1;
          }
        }
      }
    }
    for (let k = 0; k < under.length; k++) {
      if (under[k]) {
        this.terrain[k] = T.PLANK;
        this.flags[k] = F.ROAD;
      } else if (this.terrain[k] === T.PLANK) {
        this.terrain[k] = this.wild[k] as number;
        this.flags[k] = waterFlag(this.wild[k] as number);
      }
    }
  }

  prop(kind: PropKind, x: number, y: number, variant = 0, flip = false): void {
    const biome = this.biomeAt(x, y);
    (this.props[this.chunkIndex(x, y)] as Prop[]).push({ kind, x, y, biome, variant, flip });
    const size = SOLID_PROPS[kind];
    if (!size) return;
    const [w, h] = size;
    const x0 = Math.round(x - w / 2);
    const y1 = Math.ceil(y) - 1;
    for (let ty = y1 - h + 1; ty <= y1; ty++) {
      for (let tx = x0; tx < x0 + w; tx++) {
        if (tx < 0 || ty < 0 || tx >= WORLD_W || ty >= WORLD_H) continue;
        const i = this.idx(tx, ty);
        this.flags[i] = (this.flags[i] as number) | F.SOLID | F.PROP | (OPAQUE.has(kind) ? F.OPAQUE : 0);
      }
    }
  }

  private spot(id: string, type: SpotType, x: number, y: number, town: TownId | null = null, npc?: NpcDef): void {
    const s: Spot = { id, type, x, y, biome: this.biomeAt(x, y), town };
    if (npc) s.npc = npc;
    this.spots.push(s);
  }

  private clearing(cx: number, cy: number, rx: number, ry: number, terrain: number, extra = 0): void {
    for (let y = Math.floor(cy - ry - 1); y <= cy + ry + 1; y++) {
      for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) {
        const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry) + (hash2(x, y, this.seed + 9) - 0.5) * 0.14;
        if (d < 1) this.set(x, y, terrain, F.ROAD | extra);
      }
    }
  }

  private buildTown(t: Town): void {
    const ground = t.biome === B.GILDED ? T.LIMESTONE : t.biome === B.SUNKEN ? T.COBBLE
      : t.biome === B.CINDER ? T.BASALT : t.biome === B.SALT ? T.ROAD : T.PEAT;
    this.clearing(t.x, t.y, 16, 13, ground, F.SAFE);
    // Worn patches, so a square never reads as one flat sheet.
    const worn = t.biome === B.GILDED ? T.OCHRE : t.biome === B.CINDER ? T.IRON : t.biome === B.BLACKBOUGH ? T.MOSS : T.MUD;
    for (let y = t.y - 13; y < t.y + 13; y++) {
      for (let x = t.x - 16; x < t.x + 16; x++) {
        if (!(this.flagsAt(x, y) & F.SAFE)) continue;
        const n = fbm(x / 5, y / 5, this.seed + 61, 3) + Math.hypot((x - t.x) / 16, (y - t.y) / 13) * 0.2;
        if (n > 0.66) this.set(x, y, worn, F.SAFE);
      }
    }
    const { y, id, biome } = t;
    const { m, swap, loft } = PLANS[id];
    const at = (ox: number): number => t.x + ox * m;
    this.prop('tavern', at(-7), y - 3, biome);
    this.spot(`${id}:tavern`, 'tavern', at(-7) + 0.6, y - 1.6, id);
    this.prop('house', at(7), y - 4, biome);
    if (loft !== 0) this.prop('house', at(loft), y - 7, biome + 5, true);
    this.prop('house', at(9), y + 6, biome, true);
    this.prop('house', at(-9), y + 7, biome + 5);
    this.prop('outpost', at(11), y + 1, biome);
    this.spot(`${id}:hq`, 'hq', at(11), y + 1.6, id);
    this.prop('board', at(-1), y - 2, 0);
    this.spot(`${id}:board`, 'board', at(-1), y - 1.4, id);
    this.prop('notice', at(2.5), y - 2, 0);
    this.spot(`${id}:contracts`, 'contracts', at(2.5), y - 1.4, id);
    const stall = swap ? -4.5 : 5;
    this.prop('stall', at(stall), y + (swap ? 3 : 2), biome);
    this.spot(`${id}:market`, 'market', at(stall), y + (swap ? 3.6 : 2.6), id);
    this.prop('crates', at(swap ? -7 : 7.5), y + (swap ? 3.4 : 2.4), 0);
    this.prop('brazier', at(0.5), y + 2, 1);
    this.spot(`${id}:hearth`, 'hearth', at(0.5), y + 2, id);
    this.prop('well', at(swap ? 5.5 : -4), y + 3, 0);
    const pot = swap ? 4 : -2.5;
    this.prop('cauldron', at(pot), y + 7, 0);
    this.spot(`${id}:cauldron`, 'cauldron', at(pot), y + 7.3, id);
    const barn = swap ? -3.5 : 3;
    this.prop('stable', at(barn), y + 9, biome);
    this.spot(`${id}:stable`, 'stable', at(barn), y + 9.6, id);
    this.prop('crates', at(-10.5), y - 2.4, 1);
    const lamps: readonly (readonly [number, number])[] = [[-12, 1], [12, -3], [-4, -6], [5, 6], [swap ? 7 : -6, 10], [-3.5, -1.8]];
    for (const [ox, oy] of lamps) this.prop('lamp', at(ox), y + oy, 0);
    const tower = biome === B.SUNKEN ? -13 : 13;
    const north = biome === B.SUNKEN ? -5 : -6;
    this.prop(biome === B.GILDED ? 'wardtower' : biome === B.SUNKEN ? 'belltower' : 'watchtower', at(tower), y + north, biome === B.GILDED || biome === B.SUNKEN ? 0 : biome);
    this.spot(`${id}:ward`, 'wardtower', at(tower), y + north + 0.6, id);
    for (const n of NPCS) if (n.town === id) this.spot(`npc:${n.id}`, 'npc', at(n.dx), y + n.dy, id, n);
  }

  /** Clears ground for a point of interest and joins it to its town by track. */
  private site(x: number, y: number, r: number, ground: number, town: Town, seed: number): void {
    this.road({ x, y }, { x: town.x, y: town.y + 4 }, seed, 0.9);
    this.clearing(x, y, r, r * 0.85, ground);
  }

  private buildLandmarks(): void {
    const [gilded, salt, black, cinder, sunken] = TOWNS as readonly [Town, Town, Town, Town, Town];
    // Gilded Marches: the aqueduct and its valve.
    this.site(32, 62, 5, T.LIMESTONE, gilded, 201);
    for (let i = 0; i < 6; i++) this.prop('aqueduct', 18 + i * 4, 58, i % 2);
    this.prop('valve', 33, 61, 0);
    this.spot('valve:gilded', 'valve', 33, 61.6);
    this.site(92, 24, 4, T.OCHRE, gilded, 202);
    this.prop('shrine', 92, 23, 0);
    this.spot('timebleed:gilded', 'timebleed', 92, 25.5);
    this.prop('timebleed', 92, 25.5);

    // Salt-Weep Flats: Red Seal excavation pit, rifts, a Time-Bleed.
    this.site(228, 122, 6, T.SALT, salt, 203);
    this.prop('dragonbone', 226, 120, 0);
    this.prop('dragonbone', 231, 123, 1, true);
    this.prop('tent', 224, 125, 1);
    this.prop('pit', 229, 121.5, 0);
    this.spot('cache:excavation', 'cache', 229, 122.4);
    this.site(172, 164, 4, T.SCAR, salt, 204);
    this.rift('salt:a', 172, 164);
    this.site(232, 168, 4, T.SCAR, salt, 205);
    this.rift('salt:b', 232, 168);
    this.site(182, 126, 4, T.SALT, salt, 206);
    this.prop('timebleed', 182, 126);
    this.spot('timebleed:salt', 'timebleed', 182, 126);
    this.site(214, 172, 4, T.SALT, salt, 207);
    this.statues(214, 172, 'salt');
    this.prop('aqueduct', 211, 128, 0);
    this.prop('valve', 213, 129, 0);
    this.spot('valve:salt', 'valve', 213, 129.6);

    // Blackbough Reach: mass graves, the Tenders' hollow, the Bitter Root camp.
    this.site(24, 118, 6, T.MOSS, black, 208);
    for (let i = 0; i < 9; i++) this.prop('grave', 20.5 + (i % 5) * 1.8, 116 + Math.floor(i / 5) * 2.2, i % 3);
    this.spot('echo:graves', 'echo', 24.5, 120);
    this.site(80, 160, 4, T.SCAR, black, 209);
    this.rift('blackbough:a', 80, 160);
    this.site(24, 164, 5, T.PEAT, black, 210);
    this.prop('tent', 21, 163, 0);
    this.prop('tent', 27, 162, 0, true);
    this.prop('cauldron', 24, 164, 0);
    this.spot('cauldron:coven', 'cauldron', 24, 164.4);
    this.site(74, 122, 4, T.MOSS, black, 211);
    this.prop('timebleed', 74, 122);
    this.spot('timebleed:blackbough', 'timebleed', 74, 122);

    // Cinder-Scars: Conclave relays, an open shipment, the sleeping Wyrm.
    this.site(170, 24, 5, T.BASALT, cinder, 212);
    this.prop('pylon', 168, 23, 0);
    this.prop('pylon', 173, 24, 1);
    this.spot('pylon:west', 'pylon', 168, 23.6);
    this.prop('crates', 171, 26, 2);
    this.spot('shipment:west', 'shipment', 171, 26.6);
    this.site(236, 58, 5, T.BASALT, cinder, 213);
    this.prop('pylon', 235, 57, 0);
    this.spot('pylon:east', 'pylon', 235, 57.6);
    this.prop('crates', 238, 59, 2);
    this.spot('shipment:east', 'shipment', 238, 59.6);
    this.site(232, 20, 9, T.IRON, cinder, 214);
    this.prop('wyrm', 232, 19, 0);
    this.spot('wyrm:vharoth', 'wyrm', 232, 20.8);
    this.prop('dragonbone', 224, 23, 0);
    this.site(170, 60, 4, T.SCAR, cinder, 215);
    this.rift('cinder:a', 170, 60);
    this.site(214, 74, 4, T.SCAR, cinder, 216);
    this.rift('cinder:b', 214, 74);

    // Sunken Parishes: rifts, statues, bell mirages, Time-Bleeds.
    this.site(152, 118, 4, T.SCAR, sunken, 217);
    this.rift('sunken:a', 152, 118);
    this.site(98, 116, 4, T.SCAR, sunken, 218);
    this.rift('sunken:b', 98, 116);
    this.site(142, 76, 4, T.COBBLE, sunken, 219);
    this.prop('belltower', 142, 74, 1);
    this.prop('timebleed', 142, 77);
    this.spot('timebleed:sunken', 'timebleed', 142, 77);
    this.site(118, 122, 4, T.COBBLE, sunken, 220);
    this.statues(118, 122, 'sunken');
    this.prop('aqueduct', 145, 96, 0);
    this.prop('valve', 143, 97, 0);
    this.spot('valve:sunken', 'valve', 143, 97.6);
    this.spot('falsebell:sunken', 'falsebell', 158, 104);
    this.spot('falsebell:salt', 'falsebell', 186, 170);
    this.spot('falsebell:blackbough', 'falsebell', 70, 148);

    // A checkpoint on each road out of the hub.
    this.gate('gilded', 92.5, 68, gilded, sunken);
    this.gate('salt', 164.5, 122, salt, sunken);
    this.gate('blackbough', 86.5, 120, black, sunken);
    this.gate('cinder', 162.5, 70, cinder, sunken);
  }

  private gate(id: string, nearX: number, nearY: number, a: Town, b: Town): void {
    // Snap to the road tile closest to the requested position.
    let best = 1e9;
    let gx = nearX;
    let gy = nearY;
    for (let y = Math.floor(nearY - 16); y < nearY + 16; y++) {
      for (let x = Math.floor(nearX - 16); x < nearX + 16; x++) {
        const f = this.flagsAt(x, y);
        if (!(f & F.ROAD) || f & (F.SAFE | F.SOLID)) continue;
        // Guards stand on firm ground, never out on a boardwalk.
        let damp = 0;
        for (let k = 0; k < 9; k++) if (this.terrainAt(x + ((k % 3) - 1) * 3, y + (Math.floor(k / 3) - 1) * 3) === T.PLANK) damp += 6;
        const d = Math.hypot(x - nearX, y - nearY) + Math.abs(Math.hypot(x - a.x, y - a.y) - Math.hypot(x - b.x, y - b.y)) * 0.15 + damp;
        if (d < best) {
          best = d;
          gx = x + 0.5;
          gy = y + 0.5;
        }
      }
    }
    this.clearing(gx, gy, 3.5, 2.6, T.ROAD);
    this.prop('checkpoint', gx, gy - 0.6, 0);
    this.prop('lamp', gx - 3, gy - 1, 0);
    this.spot(`checkpoint:${id}`, 'checkpoint', gx, gy);
  }

  private rift(id: string, x: number, y: number): void {
    this.prop('rift', x, y, 0);
    this.spot(`rift:${id}`, 'rift', x, y);
  }

  private statues(x: number, y: number, id: string): void {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4;
      this.prop('saltbound', x + Math.cos(a) * 2.6, y + Math.sin(a) * 1.9, i % 3, i % 2 === 0);
    }
    this.spot(`saltbound:${id}`, 'saltbound', x, y);
  }

  private buildSpawn(): void {
    const hub = TOWNS[4] as Town;
    this.road(SPAWN, { x: hub.x - 6, y: hub.y }, 301, 1.5);
    this.clearing(SPAWN.x, SPAWN.y, 5, 4, T.COBBLE, F.SAFE);
    this.prop('brazier', SPAWN.x + 1.5, SPAWN.y - 0.5, 0);
    this.spot('hearth:spawn', 'hearth', SPAWN.x + 1.5, SPAWN.y - 0.5);
    this.spot('echo:spawn', 'echo', SPAWN.x - 2.6, SPAWN.y - 1.2);
    this.prop('grave', SPAWN.x - 3.8, SPAWN.y - 1.6, 1);
    this.prop('fence', SPAWN.x - 3, SPAWN.y + 3, 0);
    this.prop('wreck', SPAWN.x + 4.2, SPAWN.y + 2.6, 0);
    this.spot('falsebell:spawn', 'falsebell', SPAWN.x + 13, SPAWN.y + 1);
    this.addFlora('saltFern', SPAWN.x + 3.2, SPAWN.y + 1.1);
    this.addFlora('saltFern', SPAWN.x - 0.6, SPAWN.y + 2.4);
  }

  private sealBorder(): void {
    for (let y = 0; y < WORLD_H; y++) {
      for (let x = 0; x < WORLD_W; x++) {
        const edge = Math.min(x, y, WORLD_W - 1 - x, WORLD_H - 1 - y);
        if (edge < 2 + hash2(x >> 1, y >> 1, this.seed) * 2) {
          this.set(x, y, T.DEEP);
        }
      }
    }
  }

  private scatterProps(): void {
    const s = this.seed + 500;
    for (let y = 3; y < WORLD_H - 3; y++) {
      for (let x = 3; x < WORLD_W - 3; x++) {
        const f = this.flags[this.idx(x, y)] as number;
        if (f & (F.SOLID | F.ROAD | F.SAFE | F.PROP)) continue;
        const wet = (f & F.WATER) !== 0;
        const r = hash2(x, y, s);
        const v = Math.floor(hash2(x, y, s + 1) * 3);
        const flip = hash2(x, y, s + 2) > 0.5;
        const px = x + 0.3 + hash2(x, y, s + 3) * 0.4;
        const py = y + 0.6 + hash2(x, y, s + 4) * 0.35;
        const grove = fbm(x / 9, y / 9, s + 5, 3);
        let kind: PropKind | null = null;
        switch (this.biome[this.idx(x, y)]) {
          case B.GILDED:
            if (r < 0.012 + (grove > 0.6 ? 0.05 : 0)) kind = 'oak';
            else if (r > 0.992) kind = 'rock';
            else if (r > 0.93) kind = 'tussock';
            break;
          case B.SALT:
            if (wet) { if (r < 0.12) kind = 'reeds'; }
            else if (r < 0.02 + (grove > 0.6 ? 0.05 : 0)) kind = 'deadtree';
            else if (r > 0.985) kind = 'saltrock';
            break;
          case B.BLACKBOUGH:
            if (wet) { if (r < 0.1) kind = 'reeds'; }
            else if (r < 0.055 + (grove > 0.5 ? 0.11 : 0)) kind = 'cedar';
            else if (r > 0.985) kind = 'stump';
            else if (r > 0.955) kind = 'vine';
            else if (r > 0.92) kind = 'tussock';
            break;
          case B.CINDER:
            if (r < 0.02 + (grove > 0.58 ? 0.09 : 0)) kind = 'obsidian';
            else if (r > 0.965) kind = 'rock';
            break;
          case B.SUNKEN:
            if (wet) { if (r < 0.09) kind = 'reeds'; }
            else if (r < 0.02) kind = 'willow';
            else if (r > 0.99) kind = 'wreck';
            else if (r > 0.978) kind = 'fence';
            else if (r > 0.968) kind = 'grave';
            else if (r > 0.93) kind = 'tussock';
            break;
        }
        if (kind) this.prop(kind, px, py, v, flip);
      }
    }
  }

  /** Marks every tile a walker can reach from the spawn, so nothing useful lands out of reach. */
  private floodReachable(): void {
    const queue = new Int32Array(WORLD_W * WORLD_H);
    let head = 0;
    let tail = 0;
    const start = this.idx(SPAWN.x | 0, SPAWN.y | 0);
    queue[tail++] = start;
    this.flags[start] = (this.flags[start] as number) | F.REACH;
    while (head < tail) {
      const i = queue[head++] as number;
      for (let k = 0; k < 4; k++) {
        const j = i + (k === 0 ? 1 : k === 1 ? -1 : k === 2 ? WORLD_W : -WORLD_W);
        const f = this.flags[j] as number;
        if (f & (F.SOLID | F.REACH)) continue;
        this.flags[j] = f | F.REACH;
        queue[tail++] = j;
      }
    }
  }

  private addFlora(kind: FloraId, x: number, y: number): void {
    (this.flora[this.chunkIndex(x, y)] as FloraNode[]).push({ id: this.floraId++, kind, x, y, biome: this.biomeAt(x, y) });
  }

  private scatterFlora(): void {
    const table: Record<BiomeId, readonly FloraId[]> = {
      [B.GILDED]: ['crownsClover', 'nightshade', 'crownsClover'],
      [B.SALT]: ['saltFern', 'choirReed', 'saltFern'],
      [B.BLACKBOUGH]: ['bellMoss', 'shroudVine', 'bellMoss'],
      [B.CINDER]: ['emberCap', 'wyrmThistle', 'emberCap'],
      [B.SUNKEN]: ['griefWillow', 'rotBloom', 'saltFern', 'griefWillow'],
    };
    for (let y = 4; y < WORLD_H - 4; y++) {
      for (let x = 4; x < WORLD_W - 4; x++) {
        const f = this.flags[this.idx(x, y)] as number;
        if (!(f & F.REACH) || f & (F.SAFE | F.PROP | F.SOLID)) continue;
        const wet = (f & F.WATER) !== 0;
        const chance = f & F.ROAD ? 0.004 : 0.019;
        if (this.rng() > chance) continue;
        const list = table[this.biome[this.idx(x, y)] as BiomeId];
        const kind = list[Math.floor(this.rng() * list.length)] as FloraId;
        if (wet && kind !== 'choirReed' && kind !== 'rotBloom') continue;
        this.addFlora(kind, x + 0.3 + this.rng() * 0.4, y + 0.4 + this.rng() * 0.4);
      }
    }
  }

  private scatterMobs(): void {
    const table: Record<BiomeId, readonly (readonly [string, number])[]> = {
      [B.GILDED]: [['boneMule', 3], ['cairnCrow', 2], ['ashStag', 1], ['hollowed', 1]],
      [B.SALT]: [['cairnCrow', 3], ['mireCarp', 3], ['graft', 2], ['hollowed', 3], ['dredgeHound', 1]],
      [B.BLACKBOUGH]: [['ashStag', 3], ['hollowBoar', 4], ['unbound', 1], ['graft', 1], ['hollowed', 2]],
      [B.CINDER]: [['cinderDrake', 3], ['glassBeetle', 4], ['vesperBat', 3], ['unbound', 2]],
      [B.SUNKEN]: [['hollowed', 4], ['lanternMoth', 3], ['dredgeHound', 2], ['graft', 1], ['mireCarp', 2]],
    };
    const perChunk = 9;
    for (let cy = 0; cy < CHUNKS_Y; cy++) {
      for (let cx = 0; cx < CHUNKS_X; cx++) {
        let placed = 0;
        for (let tries = 0; tries < 160 && placed < perChunk; tries++) {
          const x = cx * CHUNK + 2 + this.rng() * (CHUNK - 4);
          const y = cy * CHUNK + 2 + this.rng() * (CHUNK - 4);
          const f = this.flagsAt(x, y);
          if (!(f & F.REACH) || f & (F.SAFE | F.SOLID)) continue;
          // Leave the first walk to town quiet: a silhouette, not a wall of teeth.
          if (Math.hypot(x - SPAWN.x, y - SPAWN.y) < 13) continue;
          if (TOWNS.some((t) => Math.hypot((x - t.x) / 1.2, y - t.y) < 18)) continue;
          const biome = this.biomeAt(x, y);
          const list = table[biome];
          let roll = this.rng() * list.reduce((n, e) => n + e[1], 0);
          let kind = (list[0] as readonly [string, number])[0];
          for (const [k, w] of list) {
            roll -= w;
            if (roll <= 0) {
              kind = k;
              break;
            }
          }
          // Packs and ambushers den well away from the road a newcomer walks.
          const out = Math.hypot(x - SPAWN.x, y - SPAWN.y);
          if (out < 32 && (kind === 'dredgeHound' || kind === 'graft' || (kind === 'hollowed' && out < 20))) kind = 'lanternMoth';
          const wet = (f & F.WATER) !== 0;
          if ((kind === 'mireCarp') !== wet) continue;
          this.mobs.push({ kind, x, y, biome, chunk: cy * CHUNKS_X + cx });
          placed++;
        }
      }
    }
    // One Hollowed waits by the first False Bell.
    const hx = SPAWN.x + 13;
    const hy = SPAWN.y + 1;
    this.mobs.push({ kind: 'hollowed', x: hx, y: hy, biome: this.biomeAt(hx, hy), chunk: this.chunkIndex(hx, hy) });
  }
}

function waterFlag(terrain: number): number {
  switch (terrain) {
    case T.DEEP:
    case T.SLAG:
      return F.SOLID | F.WATER;
    case T.FLOOD:
    case T.BRINE:
      return F.WATER;
    default:
      return 0;
  }
}
