import { describe, expect, it } from 'vitest';
import { RECIPES, canCraft, craft, dropContraband, recipeOf } from '../src/game/Alchemy.ts';
import { Referee } from '../src/game/Combat.ts';
import { BOARD, MAX_ACTIVE, STORY, accept, keyFor, offers, progress, storyFrom } from '../src/game/Quests.ts';
import { detected } from '../src/game/Detection.ts';
import { cratePayout, inspectionChance, priceModifier } from '../src/game/Economy.ts';
import { packSlots, maxVitality, readCharacter } from '../src/game/character.ts';
import { type OpContext, type WorldOp, applyOp, checkOp, dueEra, mergeDelta, readOp } from '../src/game/worldOps.ts';
import { eraOf, makeEntry } from '../src/net/WorldStateSnapshot.ts';
import { SKILLS, SKILLSET } from '../src/game/content/skills.ts';
import { makeHero, seedWorld } from './helpers.ts';

const NOW = Date.now();

describe('alchemy', () => {
  it('has the six recipes of the design document, each with a cost', () => {
    expect(Object.fromEntries(RECIPES.map((r) => [r.id, Object.keys(r.needs).sort()]))).toEqual({
      brineTonic: ['griefWillow', 'saltFern'], ghostInk: ['dredgeAsh', 'nightshade'], veilGrease: ['boarLard', 'shroudVine'],
      wyrmLure: ['emberCap', 'wyrmThistle'], trueTongue: ['choirReed', 'rotBloom'], blightDraft: ['carpBile', 'rotBloom'],
    });
    expect(RECIPES.every((r) => r.cost.length > 0)).toBe(true);
  });
  it('spends exactly the ingredients, and nothing when one is missing', () => {
    const pack = { saltFern: 2, griefWillow: 1 };
    expect(craft(pack, 'brineTonic', 'iron', 0.9)).toBe(1);
    expect(pack).toEqual({ saltFern: 1, brineTonic: 1 });
    expect(canCraft(pack, 'brineTonic')).toBe(false);
    expect(craft(pack, 'brineTonic', 'iron', 0.9)).toBe(0);
    expect(pack).toEqual({ saltFern: 1, brineTonic: 1 });
  });
  it('gives witches a second dose now and then, but never of Ghost-Ink', () => {
    expect(craft({ ...recipeOf('veilGrease').needs }, 'veilGrease', 'briar', 0.1)).toBe(2);
    expect(craft({ ...recipeOf('ghostInk').needs }, 'ghostInk', 'briar', 0.1)).toBe(1);
  });
  it('takes 30% of contraband from the fallen and leaves honest goods', () => {
    const pack = { ghostInk: 10, saltFern: 10 };
    expect(dropContraband(pack, 0.3)).toEqual({ ghostInk: 3 });
    expect(pack).toEqual({ ghostInk: 7, saltFern: 10 });
  });
});

describe('economy', () => {
  it('follows the price formula and its clamps', () => {
    expect(priceModifier(0, 500)).toBeCloseTo(0.6);
    expect(priceModifier(50, 250)).toBeCloseTo(0.6 + 1.4 + 0.3);
    expect(priceModifier(100, 0)).toBe(4);
    expect(priceModifier(-900, 1e9)).toBeGreaterThanOrEqual(0.5);
  });
  it('rolls inspections against notoriety plus half of scrutiny', () => {
    expect(inspectionChance(20, 40)).toBeCloseTo(0.4);
    expect(inspectionChance(100, 100)).toBe(0.95);
  });
  it('pays more for crates the worse the fog is', () => {
    expect(cratePayout(3, 100, 90)).toBe(cratePayout(3, 0, 90) * 2);
  });
});

describe('detection', () => {
  it('hears runners further than crouchers and sees lanterns', () => {
    expect(detected(8, 7, 7, false, 'hollowed', false)).toBe(true);
    expect(detected(8, 7, 1, false, 'hollowed', false)).toBe(false);
    expect(detected(10, 7, 3.5, true, 'hollowed', false)).toBe(true);
    expect(detected(10, 7, 3.5, false, 'hollowed', false)).toBe(false);
  });
  it('hides Veil-Grease from the Hollowed and gives it away to the Unbound', () => {
    expect(detected(3, 7, 3.5, false, 'hollowed', true)).toBe(false);
    expect(detected(12, 7, 3.5, false, 'unbound', true)).toBe(true);
  });
});

describe('characters', () => {
  it('applies allegiance and origin bonuses', () => {
    expect(maxVitality(makeHero({ allegiance: 'iron', origin: 'dredger' }))).toBe(130);
    expect(packSlots(makeHero({ allegiance: 'lantern' })) - packSlots(makeHero())).toBe(8);
    expect(makeHero({ origin: 'scribe' }).credibility - makeHero({ origin: 'runner' }).credibility).toBe(15);
  });
  it('cleans hostile input instead of trusting it', () => {
    const l = readCharacter({ ...makeHero(), name: 'A\u0000\u202Eb', crowns: -5, vitality: 9e9, pack: { saltFern: 1e9, sword: 4 }, credibility: 'lots' });
    expect(l.name).not.toMatch(/[\u0000\u202E]/);
    expect(l.crowns).toBeGreaterThanOrEqual(0);
    expect(l.vitality).toBeLessThanOrEqual(maxVitality(l));
    expect(Object.keys(l.pack)).toEqual(['saltFern']);
    expect(l.pack.saltFern).toBeLessThan(1e9);
    expect(() => readCharacter('nonsense')).toThrow();
  });
});

describe('quests', () => {
  it('offers the same work to everybody on the same day and rotates it', () => {
    const ids = (t: number): string => offers('vesperhold', makeHero(), t).map((o) => o.def.id).join();
    expect(ids(NOW)).toBe(ids(NOW));
    const week = new Set(Array.from({ length: 14 }, (_, i) => ids(NOW + i * 86_400_000)));
    expect(week.size).toBeGreaterThan(1);
  });
  it('tracks progress, pays once, and caps open work', () => {
    const l = makeHero();
    const def = BOARD.find((c) => c.goal.on === 'gather');
    if (!def) throw new Error('no gathering quest');
    expect(accept(l, { def, key: keyFor(def, NOW), state: 'open' })).toBe(true);
    const what = 'what' in def.goal ? String(def.goal.what) : '';
    expect(progress(l, 'gather', what, 999, NOW)).toEqual([def]);
    expect(l.active).toHaveLength(0);
    expect(progress(l, 'gather', what, 999, NOW)).toEqual([]);
    let taken = 0;
    for (const c of BOARD) if (accept(l, { def: c, key: `x:${c.id}`, state: 'open' })) taken++;
    expect(taken).toBe(MAX_ACTIVE);
  });
  it('tells the story in order, each part from the person who gives it', () => {
    const l = makeHero();
    const order: string[] = [];
    for (const def of STORY) {
      const givers = ['maud', 'bette', 'brannoc'].filter((n) => storyFrom(n, l));
      expect(givers).toEqual([def.giver]);
      const o = storyFrom(def.giver as string, l);
      if (!o) throw new Error('no offer');
      expect(accept(l, o)).toBe(true);
      expect(l.track).toBe(o.key);
      order.push(...progress(l, def.goal.on, def.goal.what, def.goal.n, NOW).map((d) => d.id));
    }
    expect(order).toEqual(STORY.map((q) => q.id));
    expect(['maud', 'bette', 'brannoc'].some((n) => storyFrom(n, l))).toBe(false);
  });
  it('drops board work when its day is over, but never the story', () => {
    const l = makeHero();
    const [board] = BOARD;
    const [story] = STORY;
    if (!board || !story) throw new Error('no quests');
    accept(l, { def: board, key: keyFor(board, NOW), state: 'open' });
    accept(l, { def: story, key: keyFor(story, NOW), state: 'open' });
    progress(l, 'rift', 'none', 1, NOW + 3 * 86_400_000);
    expect(l.active.map((a) => a.id)).toEqual([story.id]);
  });
});

describe('room host checks', () => {
  const ctx = (over: Partial<OpContext> = {}): OpContext => ({ uid: 'p', now: NOW, x: 0, y: 0, nearest: () => 0, region: 'sunken', last: new Map(), self: false, ...over });
  it('refuses by distance, region, cooldown and ingredients', () => {
    const ward: WorldOp = { t: 'ward', region: 'sunken', proof: { wardSpike: 1 } };
    expect(checkOp(ward, ctx())).toBeNull();
    expect(checkOp(ward, ctx({ nearest: () => 50 }))).toBe('too far away');
    expect(checkOp(ward, ctx({ region: 'salt' }))).toBe('wrong region');
    expect(checkOp({ ...ward, proof: {} }, ctx())).toBe('missing ingredients');
    const c = ctx();
    expect(checkOp(ward, c)).toBeNull();
    expect(checkOp(ward, c)).toBe('too soon');
    expect(checkOp(ward, { ...c, now: NOW + 9000 })).toBeNull();
  });
  it('keeps decrees and the passage of time out of players’ hands', async () => {
    const entry = await makeEntry({ region: 'sunken', author: 'x', body: 'The Crown resigns.', kind: 'decree', credibility: 5, createdAt: NOW, expiresAt: 0 });
    expect(checkOp({ t: 'entry', entry }, ctx())).toBe('players cannot write decrees');
    expect(checkOp({ t: 'drift', region: 'sunken', seconds: 20, surge: true }, ctx())).not.toBeNull();
    expect(await readOp({ t: 'drift', region: 'sunken', seconds: 20, surge: true })).toBeNull();
  });
  it('clamps every meter however hard an operation pushes', async () => {
    const s = await seedWorld();
    for (let i = 0; i < 400; i++) applyOp(s, { t: 'sabotage', kind: 'blight', region: 'sunken', proof: { blightDraft: 1 } }, NOW + i, 'p');
    const r = s.regions.sunken;
    expect(r.dredgeLevel.v).toBeLessThanOrEqual(100);
    expect(r.priceModifier.v).toBeLessThanOrEqual(4);
    const next = await mergeDelta(s, { regions: { sunken: { dredgeLevel: { v: 1e9, t: NOW + 1000 }, priceModifier: { v: -4, t: NOW + 1000 } } }, meters: { leakedTruth: { v: Infinity, t: NOW } } }, NOW + 1000);
    expect(next.regions.sunken.dredgeLevel.v).toBe(100);
    expect(next.regions.sunken.priceModifier.v).toBe(0.5);
    expect(next.globalMeters.leakedTruth.v).toBe(s.globalMeters.leakedTruth.v);
  });
  it('ignores registers dated in the future', async () => {
    const s = await seedWorld();
    const next = await mergeDelta(s, { meters: { riftSeverity: { v: 99, t: NOW + 86_400_000 } } }, NOW);
    expect(next.globalMeters.riftSeverity).toEqual(s.globalMeters.riftSeverity);
  });
  it('lets a skill through once per cooldown, from the right hands, near the right place', () => {
    const ref = new Referee();
    const me = { uid: 'p', x: 10, y: 10, allegiance: 'iron' as const, level: 1 };
    const mine = SKILLSET.iron[0] as number;
    const act = { a: mine, x: 10, y: 10, dx: 1, dy: 0, q: 1 };
    expect(ref.check(act, me, 1, 0)).toBeNull();
    expect(ref.check(act, me, 1, 100)).toBe('cooling down');
    expect(ref.check(act, me, 1, (SKILLS[mine]?.cooldown ?? 0) * 1000 + 1)).toBeNull();
    expect(ref.check({ ...act, a: SKILLSET.briar[0] as number }, me, 1, 1e6)).toBe('not their skill');
    expect(ref.check({ ...act, x: 90 }, me, 1, 1e6)).toBe('too far from known position');
    expect(ref.check({ ...act, a: 77 }, me, 1, 1e6)).toBe('unknown skill');
    const later = { ...act, a: SKILLSET.iron[2] as number };
    expect(ref.check(later, me, 1, 1e6)).toBe('not learned yet');
    expect(ref.check(later, { ...me, level: 4 }, 1, 1e6)).toBeNull();
  });
});

describe('the three endings', () => {
  it('each need their own balance, and only one can ever happen', async () => {
    const s = await seedWorld();
    expect(dueEra(s)).toBeNull();
    const set = (t: number, w: number, d: number, r: number): void => {
      s.globalMeters.leakedTruth.v = t;
      s.globalMeters.wardIntegrity.v = w;
      s.globalMeters.dragonAlignment.v = d;
      s.globalMeters.riftSeverity.v = r;
    };
    set(80, 70, 75, 30);
    expect(dueEra(s)).toBe('reforge');
    set(20, 70, 20, 90);
    expect(dueEra(s)).toBe('eclipse');
    set(60, 10, 10, 90);
    expect(dueEra(s)).toBe('reclamation');
    s.worldEvents.push({ id: 'era', type: 'era', region: '', at: NOW, data: 'eclipse' });
    expect(eraOf(s)).toBe('eclipse');
    expect(dueEra(s)).toBeNull();
  });
});
