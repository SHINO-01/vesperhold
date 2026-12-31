import { afterEach, describe, expect, it, vi } from 'vitest';
import { Game } from '../src/game/Game.ts';
import { SPAWN, World, firesidePlaces } from '../src/game/World.ts';
import { MobPacket, PF, POSE_BYTES, decodeMobs, decodePose, encodePose } from '../src/net/codec.ts';
import { HostElection } from '../src/net/HostElection.ts';
import { pack, unpack } from '../src/net/msgpack.ts';
import { P2PMeshAdapter } from '../src/net/P2PMeshAdapter.ts';
import { SnapshotInterpolator } from '../src/net/SnapshotInterpolator.ts';
import { makeEntry } from '../src/net/WorldStateSnapshot.ts';
import { Hub, makeHero, seedWorld, settle } from './helpers.ts';

const world = new World();

describe('host election', () => {
  it('prefers the oldest member, then the smaller id, in any order of arrival', () => {
    const members: [string, number][] = [['c', 5], ['b', 3], ['a', 3], ['d', 9]];
    for (const order of [[0, 1, 2, 3], [3, 2, 1, 0], [2, 0, 3, 1]]) {
      const e = new HostElection();
      for (const i of order) e.set(...(members[i] as [string, number]));
      expect(e.host).toBe('a');
      e.delete('a');
      expect(e.host).toBe('b');
    }
    expect(new HostElection().host).toBeNull();
  });
});

describe('wire formats', () => {
  it('packs a pose into ten bytes within half a hundredth of a tile', () => {
    const view = new DataView(new ArrayBuffer(POSE_BYTES));
    encodePose({ seq: 70_000, x: 255.873, y: 0.004, dir: 3, flags: PF.LANTERN | PF.BRACE | PF.VEIL, hp: 88 }, view);
    const out = { seq: 0, x: 0, y: 0, dir: 0, flags: 0, hp: 0 };
    expect(decodePose(view.buffer, out)).toBe(true);
    expect(out.x).toBeCloseTo(255.873, 2);
    expect(out).toMatchObject({ seq: 70_000 & 0xffff, dir: 3, flags: PF.LANTERN | PF.BRACE | PF.VEIL, hp: 88 });
    expect(decodePose(new ArrayBuffer(9), out)).toBe(false);
  });
  it('round-trips creature snapshots and rejects truncated ones', () => {
    const p = new MobPacket();
    p.begin(17, 4);
    p.add(3, 12.5, 90, 0.001, 2);
    p.add(400, 200, 7, 0, 8);
    const bytes = p.finish();
    const got: number[][] = [];
    expect(decodeMobs(bytes, (m) => got.push([m.id, m.x, m.y, Number(m.hp > 0), m.state]))).toBe(17);
    expect(got).toEqual([[3, 12.5, 90, 1, 2], [400, 200, 7, 0, 8]]);
    expect(decodeMobs(bytes.slice(0, 9), () => {})).toBe(-1);
  });
  it('speaks MessagePack for the Go server', () => {
    const v = { a: [1, -1, 127, 128, -33, 65536, 1.5, null, true], s: 'Dreñdge — ᛞ', long: 'x'.repeat(300), n: { deep: [] } };
    expect(unpack(pack(v))).toEqual(v);
    expect([...pack([1, 'a'])]).toEqual([0x92, 0x01, 0xa1, 0x61]);
    expect(unpack(pack(1_790_000_000_000))).toBe(1_790_000_000_000);
    expect(() => unpack(new Uint8Array([0x92, 0x01]))).toThrow();
  });
});

describe('interpolation', () => {
  it('plays movement back 100 ms late and restarts after a jump', () => {
    const s = new SnapshotInterpolator();
    s.push(0, 0, 0);
    s.push(100, 1, 0);
    s.push(200, 2, 0);
    s.sample(250);
    expect(s.x).toBeCloseTo(1.5);
    expect(s.speed).toBeCloseTo(10);
    s.push(300, 90, 90);
    expect([s.x, s.y]).toEqual([90, 90]);
  });
});

describe('fights', () => {
  it('never lets a whole pack strike one person at once', async () => {
    const g = new Game(world, makeHero(), await seedWorld(), new P2PMeshAdapter(new Hub().client('solo'), world, 'solo'));
    await g.start();
    const pack = [...Array(g.mobs.real).keys()].filter((i) => g.mobs.def(i).id === 'dredgeHound').slice(0, 6);
    const first = pack[0] as number;
    g.player.teleport(g.mobs.x[first] as number, g.mobs.y[first] as number);
    for (const i of pack) {
      g.mobs.x[i] = g.player.x + Math.cos(i) * 2;
      g.mobs.y[i] = g.player.y + Math.sin(i) * 2;
    }
    const from = g.player.vitality;
    let seconds = 0;
    while (g.player.down < 0 && seconds < 30) {
      g.frame(1 / 60, { moveX: 0, moveY: 0, sprint: false });
      seconds += 1 / 60;
    }
    expect(g.player.vitality).toBeLessThan(from);
    expect(seconds).toBeGreaterThan(6);
    g.net.close();
  });
});

describe('peer mesh', () => {
  const open: Game[] = [];
  afterEach(() => {
    for (const g of open.splice(0)) g.net.close();
  });
  const join = async (hub: Hub, name: string, dx = 0): Promise<{ g: Game; cut: () => void }> => {
    const t = hub.client(name);
    const hero = makeHero({ name }, name);
    hero.x = SPAWN.x + dx;
    const g = new Game(world, hero, await seedWorld(), new P2PMeshAdapter(t, world, `uid-${name}`));
    open.push(g);
    await g.start();
    await settle(6);
    return { g, cut: t.cut };
  };
  const still = { moveX: 0, moveY: 0, sprint: false };
  /** Runs everybody for a while. Poses are paced by the real clock, so this waits on it. */
  const run = async (games: Game[], ms: number, controls: Partial<Record<number, typeof still>> = {}): Promise<void> => {
    const end = performance.now() + ms;
    let last = performance.now();
    while (performance.now() < end) {
      await new Promise((r) => setTimeout(r, 8));
      const now = performance.now();
      games.forEach((g, i) => g.frame((now - last) / 1000, controls[i] ?? still));
      last = now;
    }
  };

  it('subscribes to nine rooms and lets the first arrival host', async () => {
    const hub = new Hub();
    const a = await join(hub, 'ann');
    await new Promise((r) => setTimeout(r, 5));
    const b = await join(hub, 'bea', 1);
    expect(hub.rooms.size).toBe(9);
    expect([...hub.rooms.keys()].every((k) => /^dredge-chunk-(gilded|salt|blackbough|cinder|sunken)-\d-\d$/.test(k))).toBe(true);
    expect(a.g.net.peers.size).toBe(1);
    expect(b.g.net.peers.get('uid-ann')?.card.name).toBe('ann');
    const c = a.g.chunk();
    expect([a.g.net.isHost(c), b.g.net.isHost(c)]).toEqual([true, false]);
  });

  it('shares movement at ten poses a second or fewer', async () => {
    const hub = new Hub();
    const a = await join(hub, 'ann');
    const b = await join(hub, 'bea', 1);
    hub.traffic.length = 0;
    await run([a.g, b.g], 1000, { 0: { moveX: 0, moveY: -1, sprint: false } });
    const poses = hub.traffic.filter((m) => m.from === 'ann' && m.ch === 'pose');
    expect(poses.length).toBeGreaterThan(4);
    expect(poses.length).toBeLessThanOrEqual(11);
    const seen = b.g.net.peers.get('uid-ann');
    expect(Math.hypot((seen?.pose.x ?? 0) - a.g.player.x, (seen?.pose.y ?? 0) - a.g.player.y)).toBeLessThan(0.8);
  });

  it('carries a guest’s entry through the host to everyone', async () => {
    const hub = new Hub();
    const a = await join(hub, 'ann');
    const b = await join(hub, 'bea', 1);
    await run([a.g, b.g], 250);
    const entry = await makeEntry({ region: b.g.regionId(), author: 'bea', body: 'The bell has no tongue.', kind: 'record', credibility: 10, createdAt: Date.now(), expiresAt: 0 });
    b.g.net.op(b.g.chunk(), { t: 'entry', entry });
    await settle();
    for (const { g } of [a, b]) expect(g.state.chronicleEntries.some((e) => e.entryHash === entry.entryHash)).toBe(true);
  });

  it('wakes the fallen beside the fire, clear of whoever is there, where others can see them', async () => {
    const hub = new Hub();
    const a = await join(hub, 'ann');
    const b = await join(hub, 'bea', 1);
    const fire = world.spots.find((s) => s.id === 'hearth:spawn') as { x: number; y: number };
    const places = firesidePlaces(world, fire);
    // Ann stands on the place a middling roll would have given Bea.
    const taken = places[Math.floor(places.length / 2)] as { x: number; y: number };
    a.g.player.teleport(taken.x, taken.y);
    await run([a.g, b.g], 350);
    b.g.player.vitality = 0;
    b.g.player.fall();
    await run([a.g, b.g], 250);
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    b.g.yield();
    roll.mockRestore();
    const p = b.g.player;
    expect(p.down).toBeLessThan(0);
    expect(Math.hypot(p.x - fire.x, p.y - fire.y)).toBeLessThan(3.6);
    expect(Math.hypot(p.x - a.g.player.x, p.y - a.g.player.y)).toBeGreaterThan(1.2);
    await run([a.g, b.g], 350);
    const seen = a.g.net.peers.get('uid-bea');
    expect(Math.hypot((seen?.pose.x ?? 0) - p.x, (seen?.pose.y ?? 0) - p.y)).toBeLessThan(0.3);
  });

  it('promotes the next peer when the host vanishes, keeping the world', async () => {
    const hub = new Hub();
    const a = await join(hub, 'ann');
    await new Promise((r) => setTimeout(r, 5));
    const b = await join(hub, 'bea', 1);
    await new Promise((r) => setTimeout(r, 5));
    const c = await join(hub, 'cat', -1);
    a.g.net.op(a.g.chunk(), { t: 'entry', entry: await makeEntry({ region: a.g.regionId(), author: 'ann', body: 'Last words.', kind: 'record', credibility: 10, createdAt: Date.now(), expiresAt: 0 }) });
    await settle();
    a.cut();
    await settle(6);
    const at = b.g.chunk();
    expect([b.g.net.isHost(at), c.g.net.isHost(at)]).toEqual([true, false]);
    expect(b.g.net.peers.has('uid-ann')).toBe(false);
    expect(c.g.state.chronicleEntries.some((e) => e.body === 'Last words.')).toBe(true);
    const next = await makeEntry({ region: c.g.regionId(), author: 'cat', body: 'We carry on.', kind: 'record', credibility: 10, createdAt: Date.now(), expiresAt: 0 });
    await run([b.g, c.g], 250);
    c.g.net.op(at, { t: 'entry', entry: next });
    await settle();
    expect(b.g.state.chronicleEntries.some((e) => e.body === 'We carry on.')).toBe(true);
  });

  it('ignores a guest who claims to rule, teleports, or speaks nonsense', async () => {
    const hub = new Hub();
    const a = await join(hub, 'ann');
    await new Promise((r) => setTimeout(r, 5));
    const b = await join(hub, 'bea', 1);
    await run([a.g, b.g], 250);
    const room = [...hub.rooms.keys()].find((k) => k.endsWith(`-${a.g.chunk() % 8}-${Math.floor(a.g.chunk() / 8)}`)) as string;
    const ann = hub.rooms.get(room)?.find((m) => m.link === 'ann');
    const before = { hp: a.g.player.vitality, truth: a.g.state.globalMeters.leakedTruth.v };
    ann?.h.onMessage('bea', 'msg', JSON.stringify({ k: 'hurt', to: 'uid-ann', d: 500, c: 0, m: 1 }));
    ann?.h.onMessage('bea', 'msg', JSON.stringify({ k: 'delta', d: { meters: { leakedTruth: { v: 99, t: Date.now() } } } }));
    ann?.h.onMessage('bea', 'msg', '{{{');
    ann?.h.onMessage('stranger', 'msg', JSON.stringify({ k: 'chat', t: 'boo' }));
    const known = a.g.net.peers.get('uid-bea')?.pose.x ?? 0;
    const view = new DataView(new ArrayBuffer(POSE_BYTES));
    // A hearth stands here, which only somebody who had fallen could wake beside.
    encodePose({ seq: 9000, x: 200, y: 150, dir: 0, flags: 0, hp: 100 }, view);
    ann?.h.onMessage('bea', 'pose', view.buffer as ArrayBuffer);
    await settle();
    expect(a.g.player.vitality).toBe(before.hp);
    expect(a.g.state.globalMeters.leakedTruth.v).toBe(before.truth);
    expect(a.g.net.peers.get('uid-bea')?.pose.x).toBeCloseTo(known, 1);
  });
});
