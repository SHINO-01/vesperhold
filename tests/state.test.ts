import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { SaveStore, decodeSave, encodeSave } from '../src/net/SaveStore.ts';
import { type WorldState, checksumOf, exportSnapshot, hydrate, importSnapshot, makeEntry, mergeWorld } from '../src/net/WorldStateSnapshot.ts';
import { makeHero, seedText, seedWorld } from './helpers.ts';

const NOW = Date.now();
const entry = (body: string, at = NOW): ReturnType<typeof makeEntry> =>
  makeEntry({ region: 'salt', author: 'Edda', body, kind: 'record', credibility: 20, createdAt: at, expiresAt: 0 });

describe('world snapshot', () => {
  it('accepts the committed baseline', async () => {
    const s = await seedWorld();
    expect(s.schemaVersion).toBe(1);
    expect(s.chronicleEntries.length).toBeGreaterThan(4);
  });
  it('survives an export and import, byte for byte the second time', async () => {
    const s = await seedWorld();
    const a = await exportSnapshot(s, NOW);
    const back = await importSnapshot(a, NOW);
    expect(back.chronicleEntries).toEqual(s.chronicleEntries);
    expect(back.regions).toEqual(s.regions);
    expect(await exportSnapshot(s, NOW)).toBe(a);
  });
  it('refuses a file that was edited by hand', async () => {
    await expect(importSnapshot(seedText.replace(/"worldVersion": \d+/, '"worldVersion": 9000'))).rejects.toThrow();
    await expect(importSnapshot('{}')).rejects.toThrow();
    await expect(importSnapshot('not json')).rejects.toThrow();
  });
  it('drops entries whose hash does not match their words', async () => {
    const s = await seedWorld();
    const forged = { ...(await entry('True.')), body: 'False.' };
    const raw = { ...s, chronicleEntries: [...s.chronicleEntries, forged] };
    const text = JSON.stringify({ ...raw, checksum: await checksumOf(raw) });
    const back = await importSnapshot(text).catch(() => null);
    expect(back?.chronicleEntries.some((e) => e.body === 'False.') ?? false).toBe(false);
  });
});

describe('merging', () => {
  const fork = async (): Promise<[WorldState, WorldState]> => {
    const a = await seedWorld();
    const b = structuredClone(a);
    a.chronicleEntries.push(await entry('Seen from the east bank.'));
    b.chronicleEntries.push(await entry('Seen from the west bank.', NOW - 5000));
    a.globalMeters.leakedTruth = { v: 40, t: NOW - 10 };
    b.globalMeters.leakedTruth = { v: 60, t: NOW };
    a.regions.salt.trust = { v: 5, t: NOW };
    b.regions.salt.trust = { v: 90, t: NOW - 10 };
    return [a, b];
  };
  it('keeps every entry once and the newest register', async () => {
    const [a, b] = await fork();
    const m = mergeWorld(a, b);
    expect(m.chronicleEntries).toHaveLength(a.chronicleEntries.length + 1);
    expect(m.globalMeters.leakedTruth.v).toBe(60);
    expect(m.regions.salt.trust.v).toBe(5);
  });
  it('is commutative, associative and idempotent', async () => {
    const [a, b] = await fork();
    const c = structuredClone(a);
    c.chronicleEntries.push(await entry('A third hand.', NOW - 9000));
    c.globalMeters.leakedTruth = { v: 61, t: NOW };
    const sum = (s: WorldState): Promise<string> => checksumOf({ ...s, exportedAt: 0, worldVersion: 0 });
    expect(await sum(mergeWorld(a, b))).toBe(await sum(mergeWorld(b, a)));
    expect(await sum(mergeWorld(mergeWorld(a, b), c))).toBe(await sum(mergeWorld(a, mergeWorld(b, c))));
    expect(await sum(mergeWorld(a, a))).toBe(await sum(mergeWorld(mergeWorld(a, a), a)));
  });
  it('hydrates in the order live, cache, static', async () => {
    const base = await seedWorld();
    const cache = structuredClone(base);
    cache.globalMeters.leakedTruth = { v: 33, t: NOW };
    expect(hydrate(null, null, base).source).toBe('static');
    expect(hydrate(null, cache, base).state.globalMeters.leakedTruth.v).toBe(33);
    expect(hydrate(null, cache, base).source).toBe('cache');
    const old = { ...structuredClone(cache), worldVersion: base.worldVersion - 1 };
    old.chronicleEntries = [...old.chronicleEntries, await entry('Only on this device.')];
    const h = hydrate(null, old, base);
    expect(h.source).toBe('static');
    expect(h.state.globalMeters.leakedTruth.v).toBe(base.globalMeters.leakedTruth.v);
    expect(h.state.chronicleEntries.some((e) => e.body === 'Only on this device.')).toBe(true);
    expect(hydrate(structuredClone(cache), null, base).source).toBe('live');
  });
});

describe('saved characters', () => {
  it('creates, seals, opens and saves accounts', async () => {
    const store = await SaveStore.open('t1');
    expect(store.backend).toBe('indexeddb');
    const acc = await store.create(makeHero({}, 'a'), 'low tide');
    expect(JSON.stringify(acc)).not.toContain('low tide');
    await expect(store.login('Edda', 'high tide')).rejects.toThrow('does not match');
    const back = await store.login(' edda ', 'low tide');
    back.hero.crowns = 77;
    await store.save(back.hero);
    expect((await store.login('Edda', 'low tide')).hero.crowns).toBe(77);
    await expect(store.create(makeHero({}, 'b'), null)).rejects.toThrow('already');
  });
  it('salts each account separately and refuses short passwords', async () => {
    const store = await SaveStore.open('t2');
    const a = await store.create(makeHero({ name: 'One' }, '1'), 'same words');
    const b = await store.create(makeHero({ name: 'Two' }, '2'), 'same words');
    expect(a.hash).not.toBe(b.hash);
    await expect(store.create(makeHero({ name: 'Six' }, '3'), 'abc')).rejects.toThrow('6');
  });
  it('puts a password on a character without losing it', async () => {
    const store = await SaveStore.open('t3');
    const g = await store.create(makeHero({ name: 'Guest' }, 'g'), null);
    expect(g.guest).toBe(true);
    const up = await store.upgrade('g', 'now sealed');
    expect(up.guest).toBe(false);
    expect(up.hero.name).toBe('Guest');
    await expect(store.login('Guest', 'wrong one')).rejects.toThrow();
  });
  it('caches the world', async () => {
    const store = await SaveStore.open('t4');
    expect(await store.loadWorld()).toBeNull();
    const w = await seedWorld();
    await store.saveWorld(w);
    expect((await store.loadWorld())?.regions).toEqual(w.regions);
  });
});

describe('hero codes', () => {
  it('carry a hero to another device', async () => {
    const l = makeHero({ name: 'Traveller' }, 'z');
    l.pack.brineTonic = 4;
    const code = await encodeSave(l);
    expect(code.startsWith('VH1.')).toBe(true);
    expect((await decodeSave(`  ${code}\n`)).pack.brineTonic).toBe(4);
    const store = await SaveStore.open('t5');
    const first = await store.importCode(code);
    const second = await store.importCode(code);
    expect(first.id).not.toBe(second.id);
    expect(second.name).toBe('Traveller 2');
  });
  it('fail loudly when damaged', async () => {
    const code = await encodeSave(makeHero());
    const i = 20;
    const bad = code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1);
    await expect(decodeSave(bad)).rejects.toThrow();
    await expect(decodeSave('VH1.')).rejects.toThrow();
    await expect(decodeSave('hello')).rejects.toThrow();
  });
});
