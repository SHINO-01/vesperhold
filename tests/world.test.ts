import { describe, expect, it } from 'vitest';
import { fbm, hashString, mulberry32 } from '../src/engine/Prng.ts';
import { CHUNK, CHUNKS_X, CHUNKS_Y, PLAYER_RADIUS, WORLD_H, WORLD_W } from '../src/game/constants.ts';
import { Pathfinder } from '../src/game/Pathfinder.ts';
import { Player } from '../src/game/Player.ts';
import { BIOME_IDS, F } from '../src/game/terrain.ts';
import { SPAWN, STARTS, TOWNS, World, firesidePlaces, freePlace, startSpot } from '../src/game/World.ts';
import { AoIManager, HYSTERESIS, chunkIndexOf, neighbourhood, roomName } from '../src/net/AoIManager.ts';
import { makeHero } from './helpers.ts';

const world = new World();

describe('seeded generation', () => {
  it('repeats a PRNG stream for a seed and differs between seeds', () => {
    const run = (s: number): number[] => {
      const r = mulberry32(s);
      return Array.from({ length: 200 }, () => r());
    };
    expect(run(42)).toEqual(run(42));
    expect(run(42)).not.toEqual(run(43));
    expect(run(7).every((v) => v >= 0 && v < 1)).toBe(true);
  });
  it('pins known values, so an engine change that would split peers fails here', () => {
    const r = mulberry32(1);
    expect([r(), r(), r()].map((v) => v.toFixed(6))).toEqual(['0.627074', '0.002736', '0.527447']);
    expect(hashString('dredge')).toBe(hashString('dredge'));
    expect(fbm(3.2, 8.1, 9, 4)).toBe(fbm(3.2, 8.1, 9, 4));
  });
  it('builds the same map twice', () => {
    const again = new World();
    expect(again.terrain).toEqual(world.terrain);
    expect(again.flags).toEqual(world.flags);
    expect(again.elevation).toEqual(world.elevation);
    expect(again.spots.map((s) => s.id)).toEqual(world.spots.map((s) => s.id));
    expect(again.flora.flat()).toEqual(world.flora.flat());
  });
  it('contains all five biomes, ten flora and every anomaly', () => {
    const biomes = new Set<number>();
    for (let y = 2; y < WORLD_H; y += 6) for (let x = 2; x < WORLD_W; x += 6) biomes.add(world.biomeAt(x, y));
    expect(biomes.size).toBe(BIOME_IDS.length);
    expect(new Set(world.flora.flat().map((f) => f.kind)).size).toBe(10);
    const types = new Set(world.spots.map((s) => s.type));
    for (const t of ['rift', 'timebleed', 'saltbound', 'falsebell', 'echo', 'wyrm', 'checkpoint', 'valve', 'pylon'] as const) expect(types.has(t)).toBe(true);
  });
});

describe('the first road', () => {
  it('has no packs or ambushers, and exactly one Hollowed to avoid', () => {
    const near = world.mobs.filter((m) => Math.hypot(m.x - SPAWN.x, m.y - SPAWN.y) < 20).map((m) => m.kind);
    expect(near.filter((k) => k === 'hollowed')).toHaveLength(1);
    expect(near).not.toContain('dredgeHound');
    expect(near).not.toContain('graft');
  });
});

describe('collision', () => {
  it('treats everything beyond the edge as solid', () => {
    for (const [x, y] of [[-1, 5], [5, -1], [WORLD_W + 1, 5], [5, WORLD_H + 1]] as const) expect(world.solid(x, y)).toBe(true);
  });
  it('starts new characters on open, safe ground with room between them', () => {
    const spots = STARTS.map((_, i) => startSpot((i + 0.5) / STARTS.length));
    const fern = world.flora.flat().filter((f) => Math.hypot(f.x - SPAWN.x, f.y - SPAWN.y) < 8);
    const fire = world.spots.find((s) => s.id === 'hearth:spawn') as { x: number; y: number };
    const path = new Pathfinder(world);
    spots.forEach((s, i) => {
      expect(world.blocked(s.x, s.y, PLAYER_RADIUS + 0.1), `spot ${i} is blocked`).toBe(false);
      expect(world.flagsAt(s.x, s.y) & F.SAFE, `spot ${i} is not safe`).not.toBe(0);
      expect(i === 0 || path.find(s.x, s.y, SPAWN.x, SPAWN.y), `spot ${i} is cut off`).toBe(true);
      expect(Math.hypot(s.x - fire.x, s.y - fire.y), `spot ${i} is in the fire`).toBeGreaterThan(1.2);
      for (const f of fern) expect(Math.hypot(s.x - f.x, s.y - f.y), `spot ${i} is on a plant`).toBeGreaterThan(0.8);
      for (const o of spots.slice(i + 1)) expect(Math.hypot(s.x - o.x, s.y - o.y), `spot ${i} is crowded`).toBeGreaterThan(1.5);
    });
    expect(startSpot(0)).toEqual({ x: SPAWN.x, y: SPAWN.y });
    expect(startSpot(0.9999)).toEqual(spots[spots.length - 1]);
  });
  it('has room to wake around every fire, and picks a place nobody is using', () => {
    const fires = world.spots.filter((s) => s.type === 'hearth');
    // One in each town, and the one where the road comes in.
    expect(fires).toHaveLength(TOWNS.length + 1);
    for (const fire of fires) {
      const places = firesidePlaces(world, fire);
      expect(places.length, fire.id).toBeGreaterThanOrEqual(8);
      const path = new Pathfinder(world);
      places.forEach((p, i) => {
        expect(world.blocked(p.x, p.y, PLAYER_RADIUS), `${fire.id} ${i} is blocked`).toBe(false);
        // Other players only accept a waking within four paces of a fire.
        expect(Math.hypot(p.x - fire.x, p.y - fire.y)).toBeLessThan(3.6);
        const q = places[(i + 1) % places.length] as { x: number; y: number };
        expect(path.find(p.x, p.y, q.x, q.y), `${fire.id} ${i} is cut off`).toBe(true);
        for (const o of places.slice(i + 1)) expect(Math.hypot(p.x - o.x, p.y - o.y), `${fire.id} ${i} is crowded`).toBeGreaterThan(1.4);
      });
      // Fill the fireside one by one. Nobody shares until there is nowhere left.
      const here: { x: number; y: number }[] = [];
      for (let i = 0; i < places.length; i++) {
        const p = freePlace(places, here, (i * 0.37) % 1);
        expect(p !== null && !here.includes(p), `${fire.id} reused a place`).toBe(true);
        if (p) here.push(p);
      }
      expect(freePlace(places, here, 0.5)).not.toBeNull();
    }
  });
  it('leaves the spawn open and connects it to every town', () => {
    expect(world.blocked(SPAWN.x, SPAWN.y, PLAYER_RADIUS)).toBe(false);
    const seen = new Uint8Array(WORLD_W * WORLD_H);
    const queue = [Math.floor(SPAWN.y) * WORLD_W + Math.floor(SPAWN.x)];
    seen[queue[0] as number] = 1;
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i] as number;
      for (const d of [1, -1, WORLD_W, -WORLD_W]) {
        const n = at + d;
        if (n < 0 || n >= seen.length || seen[n] || world.solid((n % WORLD_W) + 0.5, Math.floor(n / WORLD_W) + 0.5)) continue;
        seen[n] = 1;
        queue.push(n);
      }
    }
    const near = (x: number, y: number): boolean => {
      for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) if (seen[(Math.floor(y) + oy) * WORLD_W + Math.floor(x) + ox]) return true;
      return false;
    };
    for (const t of TOWNS) expect(near(t.x, t.y), t.name).toBe(true);
    for (const s of world.spots) expect(near(s.x, s.y), s.id).toBe(true);
  });
  it('never lets a walking player into a wall, whatever they press', () => {
    const p = new Player(world, makeHero());
    const r = mulberry32(99);
    let mx = 0;
    let my = 0;
    for (let i = 0; i < 20_000; i++) {
      if (i % 40 === 0) {
        const a = r() * Math.PI * 2;
        mx = Math.cos(a);
        my = Math.sin(a);
      }
      p.move(mx, my, r() > 0.5, 1 / 60);
      if (world.blocked(p.x, p.y, PLAYER_RADIUS * 0.98)) throw new Error(`inside a wall at ${p.x}, ${p.y}`);
    }
  });
  it('finds a path around obstacles', () => {
    const path = new Pathfinder(world);
    expect(path.find(SPAWN.x, SPAWN.y, SPAWN.x + 13, SPAWN.y + 1)).toBe(true);
    for (let i = 0; i < path.length; i++) expect(world.solid(path.xs[i] as number, path.ys[i] as number)).toBe(false);
  });
});

describe('area of interest', () => {
  it('names rooms by biome and chunk', () => {
    expect(roomName('sunken', 3, 2)).toBe('dredge-chunk-sunken-3-2');
    const names = new Set<string>();
    for (let cy = 0; cy < CHUNKS_Y; cy++) for (let cx = 0; cx < CHUNKS_X; cx++) names.add(roomName(world.chunkBiome(cx, cy), cx, cy));
    expect(names.size).toBe(CHUNKS_X * CHUNKS_Y);
  });
  it('subscribes to the active chunk and its eight neighbours only', () => {
    const n = neighbourhood(3, 2);
    expect(n).toHaveLength(9);
    expect(n[0]).toBe(chunkIndexOf(3, 2));
    expect(new Set(n).size).toBe(9);
    expect(neighbourhood(0, 0)).toHaveLength(4);
    expect(neighbourhood(4, 0)).toHaveLength(6);
  });
  it('does not thrash when someone paces along a border', () => {
    const a = new AoIManager();
    expect(a.update(CHUNK * 3 - 0.5, CHUNK * 2 + 5)).toBe(true);
    expect(a.update(CHUNK * 3 + 0.5, CHUNK * 2 + 5)).toBe(false);
    expect(a.update(CHUNK * 3 + HYSTERESIS + 0.1, CHUNK * 2 + 5)).toBe(true);
    expect(a.active).toBe(chunkIndexOf(3, 2));
  });
});
