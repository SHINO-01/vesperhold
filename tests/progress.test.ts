import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { BREACH_EVERY, BREACH_GOAL, BREACH_OPEN, Breach, SQUAD, breachAt, sealId } from '../src/game/Breach.ts';
import { CELLS_X, CELLS_Y, Explored, MAX_LEVEL, MAX_RANK, levelOf, levelPart, power, rankOf, xpAt, xpStep } from '../src/game/Progress.ts';
import { MobSim, type Target } from '../src/game/MobSim.ts';
import { Wayfinder } from '../src/game/Wayfinder.ts';
import { SPAWN, TOWNS, World } from '../src/game/World.ts';
import { Zones } from '../src/game/Zones.ts';
import { maxVitality, readCharacter } from '../src/game/character.ts';
import { type OpContext, applyOp, checkOp } from '../src/game/worldOps.ts';
import { decodeSave } from '../src/net/SaveStore.ts';
import { hydrate, makeEntry } from '../src/net/WorldStateSnapshot.ts';
import { makeHero, seedWorld } from './helpers.ts';

const world = new World();
const rifts = world.spots.filter((s) => s.type === 'rift');

describe('levels', () => {
  it('start at one, stop at the top, and add up', () => {
    expect(levelOf(0)).toBe(1);
    expect(levelOf(1e9)).toBe(MAX_LEVEL);
    for (let n = 1; n < MAX_LEVEL; n++) {
      expect(xpAt(n + 1) - xpAt(n)).toBe(xpStep(n));
      expect(levelOf(xpAt(n))).toBe(n);
      expect(levelOf(xpAt(n + 1) - 1)).toBe(n);
    }
    expect(levelPart(xpAt(3) + xpStep(3) / 2)).toBeCloseTo(0.5);
  });
  it('make a character tougher, and cannot be claimed past the cap', () => {
    const low = makeHero();
    const high = readCharacter({ ...makeHero(), xp: 1e12 });
    expect(maxVitality(high)).toBeGreaterThan(maxVitality(low));
    expect(levelOf(high.xp)).toBe(MAX_LEVEL);
    expect(power(9999)).toBe(power(MAX_LEVEL));
    expect(rankOf(1e9)).toBe(MAX_RANK);
  });
});

describe('exploration', () => {
  it('uncovers squares once and survives a save', () => {
    const e = new Explored();
    expect(e.at(100, 80)).toBe(false);
    expect(e.visit(100, 80)).toBe(9);
    expect(e.visit(100, 80)).toBe(0);
    const back = new Explored(e.save());
    expect(back.at(100, 80)).toBe(true);
    expect(back.count).toBe(9);
    expect(new Explored('not hex at all').count).toBeLessThanOrEqual(CELLS_X * CELLS_Y);
  });
  it('stays on the map in the corners', () => {
    const e = new Explored();
    expect(e.visit(0, 0)).toBe(4);
    expect(e.visit(255.9, 191.9)).toBe(4);
  });
});

describe('old saves', () => {
  it('keep their belongings and start with a level for what they had done', () => {
    const { xp, trades, seen, track, ...old } = makeHero();
    const l = readCharacter({ ...old, pack: { ledgerLeaf: 2 }, deeds: 40, done: ['short-weight@first'], active: [] });
    expect(l.pack).toEqual({ tornPage: 2 });
    expect(l.done).toEqual(['short-weight@story']);
    expect(levelOf(l.xp)).toBeGreaterThanOrEqual(4);
    expect(levelOf(l.xp)).toBeLessThanOrEqual(10);
  });
  it('refuse rubbish', async () => {
    await expect(decodeSave('VH1.nonsense')).rejects.toThrow();
  });
});

describe('breaches', () => {
  const start = 2_990_000 * BREACH_EVERY;
  it('come from the clock alone, so everybody sees the same one', () => {
    expect(breachAt(start + 1000, rifts)).toEqual(breachAt(start + 200_000, rifts));
    expect(breachAt(start + BREACH_OPEN + 1, rifts)).toBeNull();
    const seen = new Set(rifts.map((_, i) => breachAt(start + i * BREACH_EVERY, rifts)?.spot.id));
    expect(seen.size).toBe(rifts.length);
  });
  it('can only be closed by somebody standing there, once enough are dead', () => {
    const b = breachAt(start, rifts);
    if (!b) throw new Error('no breach');
    const { x, y } = b.spot;
    const ctx = (over: Partial<OpContext> = {}): OpContext => ({ uid: 'p', now: start, x, y, nearest: () => 0, region: 'sunken', last: new Map(), self: false, breach: { slot: b.slot, ready: true, x, y }, ...over });
    const op = { t: 'seal', region: 'sunken', slot: b.slot } as const;
    expect(checkOp(op, ctx())).toBeNull();
    expect(checkOp(op, ctx({ breach: null }))).toBe('no breach');
    expect(checkOp({ ...op, slot: b.slot + 1 }, ctx())).toBe('no breach');
    expect(checkOp(op, ctx({ x: x + 40 }))).toBe('too far away');
    expect(checkOp(op, ctx({ breach: { slot: b.slot, ready: false, x, y } }))).toBe('still coming');
  });
  it('are written into the world once, however many people close them', async () => {
    const s = await seedWorld();
    const n = s.worldEvents.length;
    for (const uid of ['a', 'b']) applyOp(s, { t: 'seal', region: 'salt', slot: 7 }, Date.now(), uid);
    expect(s.worldEvents.filter((e) => e.id === sealId(7))).toHaveLength(1);
    expect(s.worldEvents).toHaveLength(n + 1);
  });
  it('count kills up to the goal and never backwards', () => {
    const b = new Breach();
    b.start({ slot: 1, spot: rifts[0] as (typeof rifts)[number], ends: 0 }, false);
    b.count(4);
    b.count(2);
    expect(b.kills).toBe(4);
    b.count(99);
    expect(b.kills).toBe(BREACH_GOAL);
    expect(b.ready).toBe(true);
  });
  it('go easier on somebody who came alone, and break once enough are dead', () => {
    const spot = rifts[0] as (typeof rifts)[number];
    const at = (uid: string, dx: number): Target => ({ uid, x: spot.x + dx, y: spot.y, noise: 3.5, lantern: true, veiled: false, down: false, marked: false });
    const run = (targets: Target[]): { most: number; sim: MobSim } => {
      const sim = new MobSim(world, new Zones());
      let most = 0;
      sim.onStrike = (i, _t, damage) => {
        if (i >= sim.squad && i < sim.real && sim.def(i).id === 'hollowed') most = Math.max(most, damage);
      };
      sim.muster(spot.x, spot.y);
      for (let k = 0; k < 60 * 20; k++) {
        if (k % 6 === 0) sim.think(0.1, targets, targets.length);
        sim.step(1 / 60, targets);
      }
      return { most, sim };
    };
    const alone = run([at('a', 1)]);
    const together = run([at('a', 1), at('b', -1)]);
    expect(alone.most).toBeGreaterThan(0);
    expect(alone.most).toBeCloseTo(together.most * 0.6);
    const { sim } = alone;
    sim.surging = false;
    const me = [at('a', 1)];
    const gap = (): number => Math.min(...SQUAD.map((_, j) => Math.hypot((sim.x[sim.squad + j] as number) - spot.x - 1, (sim.y[sim.squad + j] as number) - spot.y)));
    const before = gap();
    for (let k = 0; k < 60 * 4; k++) {
      if (k % 6 === 0) sim.think(0.1, me, 1);
      sim.step(1 / 60, me);
    }
    expect(gap()).toBeGreaterThan(before + 2);
  });
});

describe('trails', () => {
  it('lead from the start to every town on foot', () => {
    const way = new Wayfinder(world);
    for (const t of TOWNS) {
      way.aim(t.x, t.y);
      let { x, y }: { x: number; y: number } = SPAWN;
      let steps = 0;
      while (Math.hypot(x - t.x, y - t.y) > 4 && steps++ < 200) {
        expect(way.leg(x, y, 5)).toBe(true);
        ({ x, y } = way.to);
        expect(world.solid(x, y)).toBe(false);
      }
      expect(steps).toBeLessThan(200);
    }
  });
});

describe('the town board', () => {
  it('drops an old wording of a notice when the published world has a new one', async () => {
    const base = await seedWorld();
    const first = base.chronicleEntries[0];
    if (!first) throw new Error('no notices');
    const { entryHash: _hash, ...rest } = first;
    const stale = await makeEntry({ ...rest, body: 'How it used to read.' });
    const mine = await makeEntry({ region: 'salt', author: 'Edda', body: 'Mine.', kind: 'record', credibility: 20, createdAt: Date.now(), expiresAt: 0 });
    const cache = { ...structuredClone(base), chronicleEntries: [stale, mine] };
    const bodies = hydrate(null, cache, base).state.chronicleEntries.map((e) => e.body);
    expect(bodies).toContain(first.body);
    expect(bodies).toContain('Mine.');
    expect(bodies).not.toContain('How it used to read.');
  });
});
