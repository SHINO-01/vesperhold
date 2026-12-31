/**
 * The simulation. A fixed 60 Hz step for movement and a 10 Hz beat for decisions, wired to
 * whichever backend carries the world. Rendering and sound only ever read from here.
 */
import type { ActMsg, BackendAdapter, BackendEvents, PeerCard, RemotePeer, RulingMsg, SocialMsg } from '../net/BackendAdapter.ts';
import { MobPacket, PF, type Pose, decodeMobs } from '../net/codec.ts';
import {
  type ChronicleEntry, type EntryKind, type Era, type RegionId, type RegionState, type WorldState, eraOf, makeEntry, mergeWorld, redactedHashes,
} from '../net/WorldStateSnapshot.ts';
import { contrabandIn, dropContraband, give, take } from './Alchemy.ts';
import { Referee, centreX, centreY, hits, resolve } from './Combat.ts';
import { type Goal, type Offer, STORY, accept, expire, nextStory, progress } from './Quests.ts';
import { Breach, BREACH_GOAL, BREACH_RANGE, breachAt, sealId } from './Breach.ts';
import { Guide } from './Guide.ts';
import { Party, SHARE_RANGE } from './Party.ts';
import { Explored, KILL_XP, MAX_XP, SKILL_LEVEL, type TradeId, XP, levelOf, rankOf } from './Progress.ts';
import { ACTIVE, CONTRABAND_LOSS, FIXED_DT, HITSTOP, HOST_TICK, MAX_FRAME_DT, RECOVERY, TELEGRAPH, clamp } from './constants.ts';
import type { FactionId } from './content/factions.ts';
import { EDIBLE, ITEMS, type ItemId } from './content/items.ts';
import { GRAFT_CALLS, HOLLOW_MURMURS } from './content/lore.ts';
import { SKILLS, SKILLSET } from './content/skills.ts';
import { inspected } from './Economy.ts';
import { Dealings } from './Dealings.ts';
import { Ftue } from './Ftue.ts';
import { type AudioHooks, type FxHooks, type UiHooks, silentAudio, silentFx, silentUi } from './hooks.ts';
import { EMOTES } from './content/emotes.ts';
import { Interactions, type Use } from './Interactions.ts';
import { type Character, type Pack, packSlots, usedSlots, cleanText } from './character.ts';
import { MS, MobSim, type Target } from './MobSim.ts';
import { Pathfinder } from './Pathfinder.ts';
import { Player } from './Player.ts';
import { BIOME_IDS } from './terrain.ts';
import { LANDMARKS, RIFT_NAMES, SPAWN, type Spot, type SpotType, TOWNS, type World, firesidePlaces, freePlace } from './World.ts';
import { type OpContext, type WorldDelta, type WorldOp, applyOp, checkOp, mergeDelta } from './worldOps.ts';
import { Zones, ZONES } from './Zones.ts';

const MAX_TARGETS = 32;
const DRIFT_SECONDS = 20;
/** One in-world day lasts twenty minutes, read from the wall clock so every peer agrees. */
export const DAY_MS = 20 * 60_000;
export const daylightAt = (now: number): number => {
  const c = 0.5 - 0.5 * Math.cos(((now % DAY_MS) / DAY_MS) * Math.PI * 2);
  return clamp(0.08 + c * 1.15, 0.08, 1);
};
const SIPHON = SKILLS.findIndex((s) => s.id === 'siphon');
const WHISTLE = SKILLS.findIndex((s) => s.id === 'whistle');

export interface Controls { moveX: number; moveY: number; sprint: boolean }

export class Game implements BackendEvents {
  readonly world: World;
  readonly hero: Character;
  readonly player: Player;
  readonly zones = new Zones();
  readonly mobs: MobSim;
  readonly path: Pathfinder;
  readonly net: BackendAdapter;
  readonly uses: Interactions;
  readonly ftue: Ftue;
  readonly deals: Dealings;
  readonly guide: Guide;
  readonly party: Party;
  readonly breach = new Breach();
  readonly explored: Explored;
  ui: UiHooks = silentUi;
  audio: AudioHooks = silentAudio;
  fx: FxHooks = silentFx;
  state: WorldState;
  /** Entries the Censors, or a player with Ghost-Ink, have struck out. */
  readonly redacted = new Set<string>();
  era: Era | null = null;
  /** Last Time-Bleed account taken down, offered as the text of a leak. */
  testimony = '';

  use: Use | null = null;
  holding = 0;
  time = 0;
  daylight = daylightAt(Date.now());
  /** Local fog strength, 0 to 1: the region plus any fissure nearby. */
  dredge = 0;
  tension = 0;
  tavern: Spot | null = null;
  alpha = 0;
  onSave: (l: Character) => void = () => {};
  onWorldSave: (w: WorldState) => void = () => {};
  /** Loads the ground at the far end of a long journey before the traveller is seen standing on it. */
  onJourney: (x: number, y: number) => void = () => {};

  private acc = 0;
  private beatAcc = 0;
  private beatNo = 0;
  private hitstop = 0;
  private drift = 0;
  private saveT = 10;
  private worldDirty = false;
  private readonly targets: Target[] = [];
  private targetN = 1;
  private readonly packet = new MobPacket();
  private readonly referee = new Referee();
  private readonly hostClock = new Map<string, number>();
  private readonly myClock = new Map<string, number>();
  private readonly assisted = new Map<number, number>();
  private readonly pose: Pose = { seq: 0, x: 0, y: 0, dir: 0, flags: 0, hp: 100 };
  private readonly spots = new Map<string, Spot>();
  private readonly rifts: Spot[];
  /** Until this time, corrections to where we stand are ignored, because we have just travelled. */
  private settling = 5;
  private queue: Promise<void> = Promise.resolve();
  private lastCast = -1;
  private lastCastAt = 0;

  /* click to move */
  private routeI = 0;
  private routeN = 0;
  private stuck = 0;
  private pendingUse: string | null = null;
  private chase = -1;

  /* pacing for sounds and scares */
  private stepD = 0;
  private bellT = 6;
  private chimeT = 0;
  private hauntT = 8;
  private callT = 5;
  private gate: string | null = null;

  constructor(world: World, hero: Character, state: WorldState, net: BackendAdapter) {
    this.world = world;
    this.hero = hero;
    this.state = state;
    this.net = net;
    this.player = new Player(world, hero);
    this.mobs = new MobSim(world, this.zones);
    this.path = new Pathfinder(world);
    this.uses = new Interactions(this);
    this.ftue = new Ftue(this);
    this.deals = new Dealings(this);
    this.guide = new Guide(this);
    this.party = new Party(this);
    this.explored = new Explored(hero.seen);
    this.explored.visit(hero.x, hero.y);
    this.rifts = world.spots.filter((s) => s.type === 'rift');
    expire(hero, Date.now());
    if (!hero.active.some((a) => a.key === hero.track)) hero.track = hero.active[0]?.key ?? '';
    for (const s of world.spots) this.spots.set(s.id, s);
    for (let i = 0; i < MAX_TARGETS; i++) this.targets.push({ uid: '', x: 0, y: 0, noise: 0, lantern: false, veiled: false, down: true, marked: false });
    this.mobs.onStrike = (i, t, damage, dread) => {
      if (i >= this.mobs.real) {
        this.player.mend(0, -dread);
        this.audio.cue('voice', this.player.x, this.player.y);
        return;
      }
      this.net.ruling(this.mobs.chunk[i] as number, { k: 'hurt', to: t.uid, d: damage, c: dread, m: i });
    };
    this.refreshDerived();
  }

  async start(): Promise<void> {
    await this.net.connect(this.card(), this, this.player.x, this.player.y);
    this.syncTargets();
    this.watchBreach(Date.now());
    this.guide.aim();
  }
  get level(): number {
    return levelOf(this.hero.xp);
  }
  private card(): PeerCard {
    const { name, title, look, allegiance } = this.hero;
    return { uid: this.net.uid, name, title, look, allegiance, level: this.level };
  }
  snapshot(): WorldState {
    return this.state;
  }
  spot(id: string): Spot | undefined {
    return this.spots.get(id);
  }
  chunk(): number {
    return this.world.chunkIndex(this.player.x, this.player.y);
  }
  regionId(): RegionId {
    return BIOME_IDS[this.world.biomeAt(this.player.x, this.player.y)];
  }
  region(id: RegionId = this.regionId()): RegionState {
    return this.state.regions[id];
  }

  /* ================================================================ frame */

  /** Advances the simulation by one rendered frame. */
  frame(dt: number, c: Controls): void {
    const d = Math.min(dt, MAX_FRAME_DT);
    this.time += d;
    if (this.hitstop > 0) {
      this.hitstop -= d;
      return;
    }
    this.acc += d;
    while (this.acc >= FIXED_DT) {
      this.acc -= FIXED_DT;
      this.step(c);
    }
    this.alpha = this.acc / FIXED_DT;
  }

  private step(c: Controls): void {
    const p = this.player;
    p.timers(FIXED_DT);
    let mx = c.moveX;
    let my = c.moveY;
    if (mx !== 0 || my !== 0) this.stopRoute();
    else if (this.routeI < this.routeN) {
      const dx = (this.path.xs[this.routeI] as number) - p.x;
      const dy = (this.path.ys[this.routeI] as number) - p.y;
      const l = Math.hypot(dx, dy);
      if (l < 0.18) {
        this.routeI++;
        if (this.routeI >= this.routeN) this.arrive();
      } else {
        mx = dx / l;
        my = dy / l;
      }
    }
    p.move(mx, my, c.sprint, FIXED_DT);
    if (this.routeI < this.routeN) {
      this.stuck = p.speed < 0.3 && p.casting < 0 ? this.stuck + FIXED_DT : 0;
      if (this.stuck > 0.6) this.stopRoute();
    }
    this.footsteps();
    this.advanceCast(FIXED_DT);
    if (this.targets[0]) {
      this.targets[0].x = p.x;
      this.targets[0].y = p.y;
    }
    this.mobs.step(FIXED_DT, this.targets);
    this.zones.step(FIXED_DT);
    this.beatAcc += FIXED_DT;
    if (this.beatAcc >= HOST_TICK - 1e-6) {
      this.beatAcc -= HOST_TICK;
      this.beat();
    }
  }

  private footsteps(): void {
    const p = this.player;
    if (p.speed < 0.3) return;
    this.stepD += p.speed * FIXED_DT;
    if (this.stepD < (p.sprint ? 1.25 : 0.95)) return;
    this.stepD = 0;
    const biome = this.world.biomeAt(p.x, p.y);
    this.audio.cue(p.water ? 'water' : biome === 0 || biome === 3 || p.safe ? 'stone' : 'mud', p.x, p.y, p.crouch ? 0.25 : p.sprint ? 0.9 : 0.55);
    if (p.water) this.fx.burst(p.x, p.y, 2, 3, 0x9fb0b4, false);
  }

  /* ================================================================ ten times a second */

  private beat(): void {
    const n = ++this.beatNo;
    const now = Date.now();
    const p = this.player;
    this.daylight = daylightAt(now);
    this.net.updateInterest(p.x, p.y);
    this.syncTargets();
    for (let c = 0; c < 48; c++) this.mobs.hosted[c] = this.net.isHost(c) ? 1 : 0;
    this.mobs.think(HOST_TICK, this.targets, this.targetN);
    this.fields(n);
    this.sendMobs(n);
    this.sendPose();
    this.body();
    this.pursue();
    this.surroundings();
    this.ftue.tick();
    if (this.guide.on && this.ftue.step) this.guide.aim();
    this.holdUse();
    this.net.tick(performance.now());
    if (n % 10 === 0) this.second(now);
  }

  private syncTargets(): void {
    const p = this.player;
    const me = this.targets[0] as Target;
    me.uid = this.net.uid;
    me.x = p.x;
    me.y = p.y;
    me.noise = p.noise;
    me.lantern = p.lantern;
    me.veiled = p.veil > 0;
    me.down = p.down >= 0;
    me.marked = this.hero.allegiance === 'iron' || (this.hero.pack.drakeScale ?? 0) > 0 || (this.hero.pack.boneShard ?? 0) > 0;
    let i = 1;
    for (const peer of this.net.peers.values()) {
      if (i >= MAX_TARGETS) break;
      if (peer.lastSeen === 0) continue;
      const t = this.targets[i++] as Target;
      const f = peer.pose.flags;
      t.uid = peer.card.uid;
      t.x = peer.pose.x;
      t.y = peer.pose.y;
      t.noise = f & PF.SPRINT ? 7 : f & PF.CROUCH ? 1 : 3.5;
      t.lantern = (f & PF.LANTERN) !== 0;
      t.veiled = (f & PF.VEIL) !== 0;
      t.down = (f & PF.DOWN) !== 0;
      t.marked = peer.card.allegiance === 'iron';
    }
    this.targetN = i;
  }

  private sendPose(): void {
    const p = this.player;
    const o = this.pose;
    o.x = p.x;
    o.y = p.y;
    o.dir = p.dir;
    o.hp = (p.vitality / p.max) * 100;
    o.flags = (p.crouch ? PF.CROUCH : 0) | (p.lantern ? PF.LANTERN : 0) | (p.sprint ? PF.SPRINT : 0) | (p.down >= 0 ? PF.DOWN : 0)
      | (p.casting >= 0 ? PF.STRIKE : 0) | (p.mule ? PF.MULE : 0) | (p.veil > 0 ? PF.VEIL : 0) | (p.brace > 0 ? PF.BRACE : 0);
    this.net.sendPose(o, performance.now());
  }

  private sendMobs(n: number): void {
    if (this.net.peers.size === 0) return;
    const m = this.mobs;
    for (let c = 0; c < 48; c++) {
      if (!m.hosted[c]) continue;
      const key = (n + c) % 20 === 0;
      this.packet.begin(c, n);
      for (let i = 0; i < m.real; i++) {
        if (m.chunk[i] !== c || (!m.active[i] && !key) || !m.changed(i, key)) continue;
        this.packet.add(i, m.x[i] as number, m.y[i] as number, (m.hp[i] as number) / m.def(i).hp, m.wire(i));
      }
      if (this.packet.size > 0) this.net.sendMobs(c, this.packet.finish());
    }
  }

  /** Lingering ground effects bite twice a second, for creatures this peer hosts. */
  private fields(n: number): void {
    if (n % 5 !== 0) return;
    const z = this.zones;
    const m = this.mobs;
    for (let k = 0; k < ZONES; k++) {
      if ((z.life[k] as number) <= 0) continue;
      const dmg = Math.round(z.damage[k] as number);
      for (let i = 0; i < m.real; i++) {
        if (!m.active[i] || !m.alive(i) || !m.runs(i)) continue;
        if (Math.hypot((m.x[i] as number) - (z.x[k] as number), (m.y[i] as number) - (z.y[k] as number)) > (z.r[k] as number)) continue;
        if (z.kind[k] === 5) continue;
        const slain = m.damage(i, dmg, 0, z.kind[k] === 0 ? 0 : 0.8, z.x[k] as number, z.y[k] as number);
        if (dmg > 0) this.ruleHit(i, dmg, slain, z.owner[k] as string);
      }
    }
  }

  /** Vitals: what the fog takes and what warmth gives back. */
  private body(): void {
    const p = this.player;
    const dt = HOST_TICK;
    if (p.down >= 0) {
      if (p.down === 0) this.wake();
      return;
    }
    const biome = this.world.biomeAt(p.x, p.y);
    let drain = 0;
    p.warm = false;
    this.tavern = null;
    p.indoors = false;
    let riftNear = 0;
    for (const s of this.world.spots) {
      const dx = s.x - p.x;
      const dy = s.y - p.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 64) continue;
      const d = Math.sqrt(d2);
      if (s.type === 'hearth' && d < 4) p.warm = true;
      else if (s.type === 'tavern' && d < 4.6) {
        this.tavern = s;
        p.indoors = true;
      } else if (s.type === 'rift') riftNear = Math.max(riftNear, 1 - d / 8);
      else if (s.type === 'saltbound' && d < 5) {
        drain += 1.5;
        this.learn('anomaly:saltBound');
      } else if (s.type === 'wyrm') p.warm = true;
    }
    this.dredge = clamp(this.region().dredgeLevel.v / 100 + riftNear * 0.4 - (p.safe ? 0.25 : 0), 0, 1);
    if (p.safe || p.warm) {
      const warmth = p.indoors ? 5 : p.warm ? 3 : 1.2;
      p.mend(p.indoors ? 2.4 * dt : 0.6 * dt, warmth * dt);
    } else {
      drain += this.dredge * 0.42 + riftNear * 1.5 + (p.lantern ? 0 : this.daylight < 0.4 ? 0.35 : 0.1);
      if (biome === 3 && this.hero.allegiance === 'conclave') drain *= 0.45;
    }
    const bloom = this.uses.floraNear(p.x, p.y, 2.1, 'rotBloom');
    if (bloom) {
      drain += 2.6;
      this.learn('anomaly:rotBloomCloud');
    }
    if (this.zones.at('anchor', p.x, p.y) >= 0) drain = -2;
    p.composure = clamp(p.composure - drain * dt, 0, 100);
    if (p.composure <= 0) {
      p.vitality = Math.max(0, p.vitality - 2 * dt);
      p.hurtFlash = Math.max(p.hurtFlash, 0.25);
      if (p.vitality <= 0) p.fall();
    }
    if (p.down >= 0) this.fell();
  }

  private fell(): void {
    this.stopRoute();
    this.audio.cue('down', this.player.x, this.player.y);
    if (this.net.peers.size > 0) this.ui.toast('Anyone nearby can still get you back on your feet.', 'bad');
    this.ui.close();
  }
  /** Gives up the wait and wakes at the last hearth. */
  yield(): void {
    if (this.player.down >= 0) this.wake();
  }
  private wake(): void {
    const p = this.player;
    const lost = dropContraband(this.hero.pack, CONTRABAND_LOSS);
    const names = (Object.keys(lost) as ItemId[]).map((k) => `${lost[k]} ${ITEMS[k].name}`);
    if (this.hero.crates > 0) {
      this.hero.crates--;
      names.push('1 salt crate');
      p.setMule(this.hero.crates > 0);
    }
    const fire = this.spots.get(this.hero.hearth) ?? this.spots.get('hearth:spawn') ?? SPAWN;
    const others = [...this.net.peers.values()].filter((o) => o.lastSeen > 0).map((o) => o.pose);
    const at = freePlace(firesidePlaces(this.world, fire), others) ?? { x: fire.x - 0.4, y: fire.y + 1.1 };
    p.teleport(at.x, at.y);
    if (this.world.blocked(p.x, p.y, 0.28)) p.unstick();
    p.stand(p.max * 0.55);
    p.composure = Math.max(p.composure, 45);
    this.ui.toast(names.length ? `Someone dragged you to the fire, and went through your pack on the way. You've lost ${names.join(', ')}.` : 'Someone dragged you back to the fire.', 'bad');
    this.ui.changed();
    this.save();
  }

  /** Sounds, warnings, scares and checkpoints. */
  private surroundings(): void {
    const p = this.player;
    const m = this.mobs;
    const dt = HOST_TICK;
    let threat = 0;
    let strange = 1e9;
    for (let i = 0; i < m.real; i++) {
      if (!m.active[i] || !m.alive(i)) continue;
      const d = Math.hypot((m.x[i] as number) - p.x, (m.y[i] as number) - p.y);
      if (d > 14) continue;
      const def = m.def(i);
      if (d < 7) this.learn(def.fauna ? `mob:${def.id}` : `anomaly:${def.id}`);
      if (!def.fauna && d < strange) strange = d;
      const s = m.state[i] as number;
      if (s >= MS.CHASE && s <= MS.RECOVER) threat = Math.max(threat, 1 - d / 14);
    }
    this.tension += (threat - this.tension) * (threat > this.tension ? 0.3 : 0.03);

    // Graft and Hollowed voices.
    this.callT -= dt;
    if (this.callT <= 0) {
      this.callT = 5 + Math.random() * 6;
      for (let i = 0; i < m.real; i++) {
        if (!m.active[i] || !m.alive(i)) continue;
        const d = Math.hypot((m.x[i] as number) - p.x, (m.y[i] as number) - p.y);
        const id = m.def(i).id;
        if (id === 'graft' && m.state[i] === MS.LURK && d < 11) {
          this.fx.bubble(`mob:${i}`, GRAFT_CALLS[i % GRAFT_CALLS.length] as string, true);
          this.audio.cue('voice', m.x[i] as number, m.y[i] as number, 0.8);
          this.ui.caption('[Someone calls for help]');
          break;
        }
        if (id === 'hollowed' && d < 8 && Math.random() < 0.6) {
          this.fx.bubble(`mob:${i}`, HOLLOW_MURMURS[i % HOLLOW_MURMURS.length] as string, true);
          this.audio.cue('voice', m.x[i] as number, m.y[i] as number, 0.4);
          break;
        }
      }
    }

    // Bell-Moss warns its carrier. The Coven hears it sooner.
    this.chimeT -= dt;
    if (this.chimeT <= 0 && (this.hero.pack.bellMoss ?? 0) > 0 && strange < (this.hero.allegiance === 'briar' ? 13 : 9)) {
      this.chimeT = 4.5;
      this.audio.cue('chime', p.x, p.y);
      this.ui.caption('[Bell-Moss chimes]');
    }

    // False Bells, and the real one in Vesperhold.
    this.bellT -= dt;
    if (this.bellT <= 0) {
      this.bellT = 13 + Math.random() * 8;
      let rung = false;
      for (const s of this.world.spots) {
        if (s.type !== 'falsebell' || Math.hypot(s.x - p.x, s.y - p.y) > 26) continue;
        this.audio.cue('falseBell', s.x, s.y);
        this.ui.caption(`[A bell to the ${compass(s.x - p.x, s.y - p.y)}]`);
        rung = true;
        break;
      }
      const town = TOWNS.find((t) => Math.hypot(t.x - p.x, t.y - p.y) < 24);
      if (!rung && town && town.id !== 'vesperhold') this.audio.cue('bell', town.x, town.y, 0.6);
    }

    // Below 35 Composure the mind starts supplying its own company.
    this.hauntT -= dt;
    if (this.hauntT <= 0) {
      this.hauntT = 7 + Math.random() * 7;
      if (p.composure < 35 && !p.safe && p.down < 0) {
        const a = Math.random() * Math.PI * 2;
        if (Math.random() < 0.55) this.mobs.haunt(p.x + Math.cos(a) * 8, p.y + Math.sin(a) * 6);
        this.audio.cue('falseBell', p.x + Math.cos(a) * 9, p.y + Math.sin(a) * 9, 0.7);
        this.ui.caption('[A bell, very close]');
      }
    }

    for (const t of TOWNS) if (Math.hypot(t.x - p.x, t.y - p.y) < 14) this.learn(`place:${t.id}`);
    for (const t of LANDMARKS) if (Math.hypot(t.x - p.x, t.y - p.y) < 7) this.learn(`place:${t.id}`);
    if (p.down < 0) this.xp(this.explored.visit(p.x, p.y) * XP.cell);
    this.checkpoints();
  }

  private checkpoints(): void {
    const p = this.player;
    let near: Spot | null = null;
    for (const s of this.world.spots) if (s.type === 'checkpoint' && Math.hypot(s.x - p.x, s.y - p.y) < 3.4) near = s;
    if (!near) {
      this.gate = null;
      return;
    }
    if (this.gate === near.id) return;
    this.gate = near.id;
    const l = this.hero;
    if (l.allegiance === 'iron') {
      this.ui.toast("The guard sees your tabard and waves you through.", 'plain');
      return;
    }
    let scrutiny = this.region().scrutiny.v;
    // A quiet, unlit traveller draws less interest. A loaded mule draws more.
    if (p.crouch && !p.lantern) scrutiny *= 0.4;
    if (p.mule) scrutiny += 24;
    scrutiny *= 1 - rankOf(l.trades.haul) * 0.03;
    if (!inspected(l.notoriety.iron, scrutiny, Math.random())) {
      this.ui.toast('The guards can\'t be bothered to search you.', 'plain');
      return;
    }
    const held = contrabandIn(l.pack);
    if (held.length === 0 && l.crates === 0) {
      l.notoriety.iron = Math.max(0, l.notoriety.iron - 2);
      this.ui.toast('They go through your whole pack and find nothing.', 'plain');
      return;
    }
    let count = 0;
    for (const id of held) {
      count += l.pack[id] ?? 0;
      delete l.pack[id];
    }
    const fine = Math.min(l.crowns, 10 + count * 3 + l.crates * 15);
    l.crowns -= fine;
    if (l.crates > 0) {
      l.crates = 0;
      p.setMule(false);
    }
    this.notoriety('iron', 12);
    p.mend(0, -10);
    this.audio.cue('error', p.x, p.y);
    this.ui.toast(`The guards took your contraband and fined you ${fine} crowns.`, 'bad');
    this.ui.changed();
    this.save();
  }

  private second(now: number): void {
    // The player hosting this chunk also turns the region's slow wheel.
    const c = this.chunk();
    if (this.net.isHost(c) && ++this.drift >= DRIFT_SECONDS) {
      this.drift = 0;
      const surge = Math.random() < 0.004 + (this.state.globalMeters.riftSeverity.v / 100) * 0.012;
      this.commit(c, { t: 'drift', region: this.regionId(), seconds: DRIFT_SECONDS, surge }, this.net.uid, now);
      if (surge) {
        this.ui.toast('The ground shakes. The fog is getting worse around here.', 'bad');
        this.audio.cue('thunder', this.player.x, this.player.y);
        this.fx.shake(1);
      }
    }
    this.watchBreach(now);
    this.party.tick();
    this.guide.aim();
    const l = this.hero;
    for (const f in l.notoriety) l.notoriety[f as FactionId] = Math.max(0, l.notoriety[f as FactionId] - 0.012);
    if (--this.saveT <= 0) this.save();
  }

  /* ================================================================ breaches */

  /** Opens, follows and closes the breach the clock says is on. */
  private watchBreach(now: number): void {
    const b = this.breach;
    const next = breachAt(now, this.rifts);
    if (next?.slot !== b.now?.slot) {
      if (b.now && !next) {
        if (b.joined && !b.sealed) this.ui.toast('The breach ran itself out before anyone could close it.', 'bad');
        b.now = null;
        this.mobs.disband();
      }
      if (next) {
        const done = this.state.worldEvents.some((e) => e.id === sealId(next.slot));
        b.start(next, done);
        this.mobs.disband();
        if (!done) {
          this.mobs.muster(next.spot.x, next.spot.y);
          const p = this.player;
          // Newcomers have enough to look at.
          if (!this.ftue.step) this.ui.toast(`A breach has opened at ${breachName(next.spot)}, ${Math.round(Math.hypot(next.spot.x - p.x, next.spot.y - p.y))} paces ${compass(next.spot.x - p.x, next.spot.y - p.y)}.`, 'gold');
          if (!this.ftue.step) this.audio.cue('thunder', p.x, p.y, 0.7);
        }
      }
      this.ui.changed();
      return;
    }
    if (!b.open || !b.now) return;
    this.mobs.surging = !b.ready;
    if (this.state.worldEvents.some((e) => e.id === sealId((b.now as { slot: number }).slot))) this.sealBreach();
  }
  private sealBreach(): void {
    const b = this.breach;
    const at = b.now?.spot;
    if (!at || b.sealed) return;
    b.sealed = true;
    const p = this.player;
    for (let i = this.mobs.squad; i < this.mobs.real; i++) if (this.mobs.alive(i)) this.fx.burst(this.mobs.x[i] as number, this.mobs.y[i] as number, 20, 12, 0x9a7ad0, true);
    this.mobs.disband();
    this.fx.burst(at.x, at.y, 14, 34, 0x9a7ad0, true);
    if ((b.joined || Math.hypot(at.x - p.x, at.y - p.y) < BREACH_RANGE) && b.now && this.hero.breach !== b.now.slot) {
      this.hero.breach = b.now.slot;
      this.hero.crowns += 45;
      this.hero.credibility = Math.min(100, this.hero.credibility + 2);
      this.hero.deeds++;
      this.ui.toast(`The breach at ${breachName(at)} is closed. 45 crowns from the Order, and they looked sick about paying it.`, 'gold');
      this.xp(XP.breach);
      this.gain('rawSalt', 2);
      this.advance('breach', 'seal', 1);
      this.save();
    } else this.ui.toast(`Somebody closed the breach at ${breachName(at)}.`);
    this.ui.changed();
  }
  /** Tries to close the breach. The host checks again. */
  closeBreach(): boolean {
    const b = this.breach.now;
    if (!b || !this.op({ t: 'seal', region: this.regionId(), slot: b.slot })) return false;
    this.breach.joined = true;
    this.player.mend(0, -14);
    return true;
  }

  /* ================================================================ using things */

  private holdUse(): void {
    const p = this.player;
    if (p.down >= 0) {
      this.use = null;
      this.holding = 0;
      return;
    }
    if (this.holding > 0 && this.use) {
      const u = this.use;
      if (p.speed > 0.4 || p.casting >= 0 || Math.hypot(u.x - p.x, u.y - p.y) > 8) {
        this.holding = 0;
        return;
      }
      this.holding += HOST_TICK / u.hold;
      if (this.holding >= 1) {
        this.holding = 0;
        u.run();
        this.ui.changed();
        this.use = this.uses.scan(p.x, p.y);
      }
      return;
    }
    if (this.beatNo % 2 === 0) this.use = this.uses.scan(p.x, p.y);
  }
  interact(): void {
    if (this.player.down >= 0) return;
    this.use = this.uses.scan(this.player.x, this.player.y);
    const u = this.use;
    if (!u || this.holding > 0) return;
    this.player.face(u.x - this.player.x, u.y - this.player.y);
    if (u.hold <= 0) {
      u.run();
      this.ui.changed();
    } else {
      this.stopRoute();
      this.holding = 0.001;
    }
  }

  /** Ground click: fight what is there, use what is there, or walk there. */
  click(x: number, y: number): void {
    const p = this.player;
    if (p.down >= 0) return;
    this.chase = -1;
    this.pendingUse = null;
    let best = -1;
    let bestD = 1;
    for (let i = 0; i < this.mobs.count; i++) {
      if (!this.mobs.active[i] || !this.mobs.alive(i)) continue;
      const d = Math.hypot((this.mobs.x[i] as number) - x, (this.mobs.y[i] as number) - y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      this.chase = best;
      this.pursue();
      return;
    }
    const u = this.uses.scan(x, y, -0.7);
    if (u) {
      this.pendingUse = u.id;
      if (this.uses.scan(p.x, p.y)?.id === u.id) {
        this.arrive();
        return;
      }
      this.go(u.x, u.y + 0.4);
      return;
    }
    this.go(x, y);
  }
  private go(x: number, y: number): void {
    this.stuck = 0;
    this.routeI = 0;
    this.routeN = this.path.find(this.player.x, this.player.y, x, y) ? this.path.length : 0;
  }
  private arrive(): void {
    this.routeN = 0;
    if (!this.pendingUse) return;
    this.pendingUse = null;
    this.interact();
  }
  stopRoute(): void {
    this.routeI = this.routeN = 0;
    this.pendingUse = null;
    this.chase = -1;
  }
  private pursue(): void {
    const i = this.chase;
    if (i < 0) return;
    if (!this.mobs.alive(i) || this.player.down >= 0) {
      this.chase = -1;
      return;
    }
    const mx = this.mobs.x[i] as number;
    const my = this.mobs.y[i] as number;
    const d = Math.hypot(mx - this.player.x, my - this.player.y);
    if (d > 14) this.chase = -1;
    else if (d < 1.6) {
      this.routeN = 0;
      this.cast(0, mx, my);
    } else if (this.beatNo % 3 === 0 || this.routeI >= this.routeN) this.go(mx, my);
  }

  /** Aim for hands without a pointer: the nearest living thing within reach, else straight ahead. */
  aim(out: { x: number; y: number }, reach = 7.5): boolean {
    const p = this.player;
    let best = reach;
    let found = false;
    out.x = p.x + Math.sin(p.heading) * 2;
    out.y = p.y + Math.cos(p.heading) * 2;
    for (let i = 0; i < this.mobs.count; i++) {
      if (!this.mobs.active[i] || !this.mobs.alive(i)) continue;
      const x = this.mobs.x[i] as number;
      const y = this.mobs.y[i] as number;
      const d = Math.hypot(x - p.x, y - p.y);
      if (d >= best) continue;
      best = d;
      found = true;
      out.x = x;
      out.y = y;
    }
    return found;
  }
  /** Pulls a point on the ground onto the creature standing beside it, if there is one. */
  snap(out: { x: number; y: number }, within = 1.5): boolean {
    let best = within;
    let at = -1;
    for (let i = 0; i < this.mobs.count; i++) {
      if (!this.mobs.active[i] || !this.mobs.alive(i)) continue;
      const d = Math.hypot((this.mobs.x[i] as number) - out.x, (this.mobs.y[i] as number) - out.y);
      if (d >= best) continue;
      best = d;
      at = i;
    }
    if (at < 0) return false;
    out.x = this.mobs.x[at] as number;
    out.y = this.mobs.y[at] as number;
    return true;
  }

  /* ================================================================ skills */

  /** Slot 0 is the plain strike, 1 to 3 the allegiance skills. The aim is a point on the ground. */
  useSkill(slot: number, x: number, y: number): void {
    const need = slot === 0 ? 1 : SKILL_LEVEL[slot - 1] ?? 1;
    if (this.level < need) {
      this.ui.toast(`You learn that at level ${need}.`);
      return;
    }
    const id = slot === 0 ? 0 : SKILLSET[this.hero.allegiance][slot - 1];
    if (id !== undefined) this.cast(id, x, y);
  }
  private cast(id: number, x: number, y: number): void {
    const p = this.player;
    const def = SKILLS[id];
    if (!def || p.down >= 0 || p.casting >= 0 || (p.cd[id] as number) > 0) return;
    const dx = x - p.x;
    const dy = y - p.y;
    const l = Math.hypot(dx, dy);
    if (l > 0.05) {
      p.aimX = dx / l;
      p.aimY = dy / l;
      p.face(dx, dy);
    }
    p.aimQ = l;
    p.casting = id;
    p.castT = 0;
    p.fired = false;
    p.cd[id] = def.cooldown;
    this.holding = 0;
  }
  private advanceCast(dt: number): void {
    const p = this.player;
    if (p.casting < 0) return;
    p.castT += dt;
    if (!p.fired && p.castT >= TELEGRAPH) {
      p.fired = true;
      this.fire(p.casting);
    }
    if (p.castT >= TELEGRAPH + ACTIVE + RECOVERY) p.casting = -1;
  }
  private readonly act: ActMsg = { a: 0, x: 0, y: 0, dx: 0, dy: 1, q: 0 };
  private readonly chunkSeen = new Uint8Array(48);
  private fire(id: number): void {
    const p = this.player;
    const def = SKILLS[id];
    if (!def) return;
    const a = this.act;
    a.a = id;
    a.x = p.x;
    a.y = p.y;
    a.dx = p.aimX;
    a.dy = p.aimY;
    a.q = Math.min(20, p.aimQ);
    this.lastCast = id;
    this.lastCastAt = this.time;
    this.showCast(a, this.net.uid);
    if (def.guard) p.brace = def.guard;
    if (def.shape.kind === 'self') p.mend(def.heal ?? 0, def.calm ?? 0);
    if (id === WHISTLE && p.mule) p.setMule(true);
    // Hallucinations break when struck, and only their owner can strike them.
    const m = this.mobs;
    for (let i = m.real; i < m.count; i++) {
      if (!m.alive(i) || !hits(m, i, def, a)) continue;
      m.vanish(i);
      this.fx.burst(m.x[i] as number, m.y[i] as number, 30, 14, 0x8d8a90, false);
      this.ui.toast('There was nobody there. Your nerves are going. Get some light, or some sleep.', 'plain');
    }
    // Creatures answer to the host of the chunk they were born in, which may not be this one.
    this.chunkSeen.fill(0);
    this.chunkSeen[this.chunk()] = 1;
    for (let i = 0; i < m.real; i++) {
      if (m.active[i] && m.alive(i) && Math.abs((m.x[i] as number) - p.x) + Math.abs((m.y[i] as number) - p.y) < 14) this.chunkSeen[m.chunk[i] as number] = 1;
    }
    for (let c = 0; c < 48; c++) if (this.chunkSeen[c]) this.net.act(c, a);
  }
  /** Draws an action and lays down any field it leaves. Every peer does this for every cast it hears of. */
  private showCast(a: ActMsg, owner: string): void {
    const def = SKILLS[a.a];
    if (!def) return;
    const x = centreX(def, a);
    const y = centreY(def, a);
    if (def.shape.kind === 'zone' && def.field && def.shape.linger > 0) {
      const biting = def.field === 'thorns' || def.field === 'salt' || def.field === 'light' ? def.damage * 0.16 : 0;
      this.zones.add(def.field, x, y, def.shape.radius, def.shape.linger, def.color, biting, owner);
    }
    this.fx.cast(def, a);
    this.audio.cue(def.id === 'whistle' ? 'whistle' : def.field === 'light' ? 'flare' : def.shape.kind === 'arc' ? 'swing' : 'cast', x, y);
  }

  onAct(uid: string, chunk: number, act: ActMsg): void {
    const peer = this.net.peers.get(uid);
    const self = uid === this.net.uid;
    if (!self && !peer) return;
    const caster = self
      ? { uid, x: this.player.x, y: this.player.y, allegiance: this.hero.allegiance, level: this.level }
      : { uid, x: (peer as RemotePeer).pose.x, y: (peer as RemotePeer).pose.y, allegiance: (peer as RemotePeer).card.allegiance, level: (peer as RemotePeer).card.level };
    if (this.referee.check(act, caster, chunk, performance.now()) !== null) return;
    const def = SKILLS[act.a];
    if (!def) return;
    resolve(this.mobs, chunk, def, act, caster.level, (i, dmg, slain) => this.ruleHit(i, dmg, slain, uid));
    if (this.world.chunkIndex(act.x, act.y) !== chunk) return;
    this.net.ruling(chunk, { k: 'cast', by: uid, a: act.a, x: act.x, y: act.y, dx: act.dx, dy: act.dy, q: act.q });
    if (def.shape.kind === 'self' && (def.heal || def.calm)) {
      for (let i = 0; i < this.targetN; i++) {
        const t = this.targets[i] as Target;
        if (t.uid !== uid && Math.hypot(t.x - act.x, t.y - act.y) <= def.shape.radius) this.net.ruling(chunk, { k: 'aid', to: t.uid, d: def.heal ?? 0, c: def.calm ?? 0 });
      }
    }
  }
  private ruleHit(i: number, dmg: number, slain: boolean, by: string): void {
    const c = this.mobs.chunk[i] as number;
    this.net.ruling(c, { k: 'hit', m: i, d: dmg, by });
    if (slain) this.net.ruling(c, { k: 'slain', m: i, by, n: i >= this.mobs.squad ? this.breach.kills + 1 : 0 });
  }

  onRuling(_chunk: number, r: RulingMsg): void {
    const me = this.net.uid;
    const m = this.mobs;
    switch (r.k) {
      case 'hit': {
        if (r.m >= m.real) return;
        const x = m.x[r.m] as number;
        const y = m.y[r.m] as number;
        m.flash[r.m] = 0.14;
        this.fx.float(String(r.d), x, y, r.by === me ? 0xf0dfb4 : 0x9d9686);
        this.fx.burst(x, y, 22, 5, m.def(r.m).fauna ? 0x7a3a30 : 0x8d8894, false);
        this.audio.cue('hit', x, y);
        if (r.by === me) {
          this.assisted.set(r.m, this.time);
          if (r.m >= m.squad) this.breach.joined = true;
          this.hitstop = HITSTOP;
          this.fx.shake(0.35);
          if (this.lastCast === SIPHON && this.time - this.lastCastAt < 1) this.player.mend(SKILLS[SIPHON]?.heal ?? 0, 0);
        }
        return;
      }
      case 'slain': {
        if (r.m >= m.real) return;
        const x = m.x[r.m] as number;
        const y = m.y[r.m] as number;
        if (m.alive(r.m)) m.kill(r.m);
        const def = m.def(r.m);
        this.fx.burst(x, y, 20, 18, def.fauna ? 0x6a5a48 : 0x9a94a2, false);
        this.audio.cue('slain', x, y);
        // Anyone who drew blood in the last quarter minute shares the credit and rolls their own loot.
        const fought = this.time - (this.assisted.get(r.m) ?? -1e9) <= 15;
        this.assisted.delete(r.m);
        if (r.m >= m.squad) {
          this.breach.count(r.n);
          this.ui.changed();
          if (this.breach.ready) {
            this.mobs.surging = false;
            if (Math.hypot(x - this.player.x, y - this.player.y) < 30) this.ui.toast("That's enough of them. The rest are running, so get to the rift and close it.", 'gold');
          }
        }
        if (fought) this.loot(r.m, x, y);
        // The rest of a group shares the credit, but not the loot.
        else if (this.party.has(r.by) && Math.hypot(x - this.player.x, y - this.player.y) < SHARE_RANGE) this.credit(r.m);
        return;
      }
      case 'hurt': {
        const kind = m.def(Math.min(r.m, m.count - 1)).id;
        if (r.to !== me) {
          this.audio.cue('hurt', m.x[r.m] ?? 0, m.y[r.m] ?? 0, 0.6);
          return;
        }
        const p = this.player;
        if (p.safe || p.down >= 0 || this.time < this.settling) return;
        const lost = p.hurt(r.d, r.c);
        if (lost <= 0) return;
        this.fx.float(`-${Math.round(lost)}`, p.x, p.y, 0xd9694f);
        this.fx.shake(0.8);
        this.audio.cue(kind === 'vesperBat' ? 'screech' : 'hurt', p.x, p.y);
        if (!this.use?.steady) this.holding = 0;
        if (p.down >= 0) this.fell();
        return;
      }
      case 'aid':
        if (r.to !== me) return;
        this.player.mend(r.d, r.c);
        this.fx.float('healed', this.player.x, this.player.y, 0xb9c98a);
        return;
      case 'cast':
        if (r.by !== me) this.showCast({ a: r.a, x: r.x, y: r.y, dx: r.dx, dy: r.dy, q: r.q }, r.by);
        return;
      case 'fix':
        if (r.to === me && this.time > this.settling && !this.world.blocked(r.x, r.y, 0.2)) this.player.teleport(r.x, r.y);
    }
  }
  private loot(i: number, x: number, y: number): void {
    const def = this.mobs.def(i);
    for (const [id, chance] of def.loot) if (Math.random() < chance) this.gain(id, 1);
    if (!def.fauna) this.learn(`anomaly:${def.id}`);
    else this.learn(`mob:${def.id}`);
    this.fx.burst(x, y, 10, 5, 0xd6b46a, true);
    this.credit(i);
  }
  private credit(i: number): void {
    const { id } = this.mobs.def(i);
    this.xp(KILL_XP[id]);
    this.advance('slay', id, 1);
  }

  /* ================================================================ items */

  gain(id: ItemId, n: number): boolean {
    const l = this.hero;
    const before = l.pack[id] ?? 0;
    give(l.pack, id, n);
    if (usedSlots(l.pack) > packSlots(l)) {
      if (before === 0) delete l.pack[id];
      else l.pack[id] = before;
      this.ui.toast('Your pack is full. Taverns will store things for you.', 'bad');
      return false;
    }
    this.fx.float(`+${n} ${ITEMS[id].name}`, this.player.x, this.player.y, 0xd8c79a);
    this.ui.changed();
    return true;
  }
  spend(id: ItemId, n: number): boolean {
    return take(this.hero.pack, id, n);
  }
  /** Uses one item from the pack. */
  consume(id: ItemId): void {
    const p = this.player;
    if (p.down >= 0 || p.quickCd > 0 || (this.hero.pack[id] ?? 0) < 1) return;
    const food = EDIBLE[id];
    const say = (t: string): void => this.ui.toast(t, 'plain');
    if (food) p.mend(food.vitality ?? 0, food.composure ?? 0);
    else if (id === 'brineTonic') {
      p.mend(0, 100);
      p.parched = 20;
      say("Your head clears. Your mouth feels like sand, and you'll be slow and noisy for 20 seconds.");
    } else if (id === 'veilGrease') {
      p.veil = 120;
      say("You stink of boar fat and vine. The Hollowed won't notice you for two minutes. Watch out for Unbound.");
    } else if (id === 'trueTongue') {
      p.tongue = 60;
      p.mend(0, -30);
      say('Talk to someone in the next minute and they\'ll have to tell you the truth.');
    } else if (id === 'wyrmLure') {
      this.zones.add('lure', p.x + p.aimX * 2, p.y + p.aimY * 2, 13, 18, 0xc9622e, 0, this.net.uid);
      say('The incense is lit. Every animal nearby is coming to have a look.');
      this.audio.cue('flare', p.x, p.y);
    } else if (id === 'blightDraft') {
      say("You're not drinking that. It goes in an aqueduct basin.");
      return;
    } else if (id === 'tornPage') {
      this.deals.readPage();
      return;
    } else return;
    this.spend(id, 1);
    p.quickCd = 1.2;
    this.audio.cue('brew', p.x, p.y, 0.6);
    this.ui.changed();
  }

  /* ================================================================ standing */

  notoriety(f: FactionId, by: number): void {
    this.hero.notoriety[f] = clamp(this.hero.notoriety[f] + by, 0, 100);
  }
  learn(id: string): void {
    const c = this.hero.codex;
    if (c.includes(id)) return;
    c.push(id);
    const place = id.startsWith('place:');
    const truth = id.startsWith('truth:');
    if (id !== 'place:post') this.xp(place ? XP.place : truth ? XP.truth : XP.codex);
    if (place) {
      const at = TOWNS.find((t) => `place:${t.id}` === id) ?? LANDMARKS.find((t) => `place:${t.id}` === id);
      // The place you start in is not a discovery.
      if (at && id !== 'place:post') {
        this.ui.toast(`Found ${at.name}. ${XP.place} experience.`, 'good');
        this.audio.cue('chime', this.player.x, this.player.y, 0.5);
      }
    }
    this.advance('find', id, 1);
    this.ui.changed();
  }

  /** Adds experience, and everything that comes with a new level. */
  xp(n: number): void {
    const l = this.hero;
    if (n <= 0 || l.xp >= MAX_XP) return;
    const was = this.level;
    l.xp = Math.min(MAX_XP, l.xp + n);
    const now = this.level;
    this.ui.changed();
    if (now === was) return;
    this.player.grow(l);
    this.net.announce(this.card());
    const at = SKILL_LEVEL.findIndex((need) => need > was && need <= now);
    const skill = at < 0 ? undefined : SKILLS[SKILLSET[l.allegiance][at] as number];
    this.ui.toast(skill ? `Level ${now}. You can use ${skill.name} now (${at + 1}).` : `Level ${now}. You hit harder and take more killing.`, 'gold');
    this.audio.cue('seal', this.player.x, this.player.y);
    this.fx.burst(this.player.x, this.player.y, 20, 26, 0xf0c566, true);
    this.save();
  }
  practise(t: TradeId, points: number): void {
    const l = this.hero;
    const was = rankOf(l.trades[t]);
    l.trades[t] += points;
    const now = rankOf(l.trades[t]);
    if (now > was) this.ui.toast(`${t === 'forage' ? 'Foraging' : t === 'brew' ? 'Brewing' : 'Hauling'} is now rank ${now}.`, 'good');
  }

  /** Takes on a quest. Something already found counts straight away. */
  take(o: Offer): boolean {
    if (!accept(this.hero, o)) {
      if (o.state === 'open') this.ui.toast("You've got eight quests on the go. Finish one or drop one first.", 'bad');
      return false;
    }
    this.audio.cue('paper', this.player.x, this.player.y);
    this.ftue.did('contract');
    const { goal } = o.def;
    if (goal.on === 'find' && this.hero.codex.includes(goal.what)) this.advance('find', goal.what, 1);
    this.guide.aim();
    this.ui.changed();
    this.save();
    return true;
  }
  follow(key: string): void {
    this.hero.track = this.hero.track === key ? '' : key;
    this.guide.aim();
    this.ui.changed();
  }
  /** Pays the carter and steps off in another town. */
  journey(x: number, y: number): void {
    this.stopRoute();
    this.settling = this.time + 4;
    this.player.teleport(x, y);
    if (this.world.blocked(x, y, 0.28)) this.player.unstick();
    this.onJourney(this.player.x, this.player.y);
    this.save();
  }
  advance(on: Goal['on'], what: string, n: number): void {
    for (const d of progress(this.hero, on, what, n, Date.now())) {
      this.audio.cue('coin', this.player.x, this.player.y);
      this.ui.toast(`Done: ${d.name}. ${d.crowns} crowns and ${d.xp} experience.`, 'gold');
      this.xp(d.xp);
      if (d.span === 'story') {
        const next = nextStory(this.hero);
        const who = next && this.world.spots.find((s) => s.npc?.id === next.def.giver)?.npc;
        if (who) this.ui.toast(next.def.giver === d.giver ? `${who.name} has more to say.` : `${who.name} in ${TOWNS.find((t) => t.id === who.town)?.name ?? 'town'} wants to talk to you.`);
        else if (d === STORY[STORY.length - 1]) this.ui.toast("That's as far as Brannoc's story goes for now. The boards always have work.");
      }
      this.guide.aim();
      this.save();
    }
    this.ui.changed();
  }
  save(): void {
    this.saveT = 10;
    const p = this.player;
    const l = this.hero;
    if (p.down < 0) {
      l.x = p.x;
      l.y = p.y;
    }
    l.vitality = Math.max(1, p.vitality);
    l.composure = p.composure;
    l.seen = this.explored.save();
    this.onSave(l);
    if (this.worldDirty) {
      this.worldDirty = false;
      this.onWorldSave(this.state);
    }
  }

  /* ================================================================ the shared world */

  private readonly nearest = (types: readonly SpotType[], x: number, y: number): number => {
    let best = 1e9;
    for (const s of this.world.spots) if (types.includes(s.type)) best = Math.min(best, Math.hypot(s.x - x, s.y - y));
    return best;
  };
  private context(uid: string, x: number, y: number, last: Map<string, number>, self: boolean): OpContext {
    const b = this.breach;
    return { uid, now: Date.now(), x, y, nearest: this.nearest, region: BIOME_IDS[this.world.biomeAt(x, y)], last, self, breach: b.now && b.open ? { slot: b.now.slot, ready: b.ready, x: b.now.spot.x, y: b.now.spot.y } : null };
  }

  /**
   * Proposes a change. It is checked here first, so a refusal costs nothing, then by the host.
   * Returns false when it was refused, with the reason already shown.
   */
  op(op: WorldOp, cost: Pack = {}): boolean {
    const p = this.player;
    const why = checkOp(op, this.context(this.net.uid, p.x, p.y, this.myClock, false));
    if (why) {
      this.ui.toast(REFUSALS[why] ?? "You can't do that here.", 'bad');
      this.audio.cue('error', p.x, p.y);
      return false;
    }
    for (const k in cost) this.spend(k as ItemId, cost[k as ItemId] ?? 0);
    this.net.op(this.chunk(), op);
    this.ui.changed();
    return true;
  }
  onOp(uid: string, chunk: number, op: WorldOp): void {
    const self = uid === this.net.uid;
    const peer = this.net.peers.get(uid);
    if (!self && !peer) return;
    const x = self ? this.player.x : (peer as RemotePeer).pose.x;
    const y = self ? this.player.y : (peer as RemotePeer).pose.y;
    if (checkOp(op, this.context(uid, x, y, this.hostClock, self)) !== null) return;
    this.commit(chunk, op, uid, Date.now());
  }
  private commit(chunk: number, op: WorldOp, uid: string, now: number): void {
    const delta: WorldDelta = applyOp(this.state, op, now, uid);
    this.net.publish(chunk, delta);
    this.refreshDerived();
  }
  /** Merges run one at a time, because checking entry hashes is asynchronous. */
  onWorld(u: { full: WorldState } | { delta: unknown }): void {
    this.queue = this.queue.then(async () => {
      this.state = 'full' in u ? mergeWorld(this.state, u.full) : await mergeDelta(this.state, u.delta);
      this.refreshDerived();
    }).catch((err: unknown) => console.warn('A world update could not be merged.', err));
  }
  private refreshDerived(): void {
    this.worldDirty = true;
    redactedHashes(this.state, this.redacted);
    const era = eraOf(this.state);
    if (era && era !== this.era) this.ui.era(era);
    this.era = era;
    this.ui.changed();
  }

  async write(kind: EntryKind, body: string): Promise<boolean> {
    const text = cleanText(body);
    if (text.length < 8) {
      this.ui.toast('Write a bit more than that.', 'bad');
      return false;
    }
    if (kind === 'leak' && (this.hero.pack.testimony ?? 0) < 1) {
      this.ui.toast('You need testimony from a Time-Bleed to post a leak.', 'bad');
      return false;
    }
    const l = this.hero;
    const author = l.title ? `${l.name}, ${l.title}` : l.name;
    const entry: ChronicleEntry = await makeEntry({
      region: this.regionId(), author, body: text, kind, credibility: Math.round(l.credibility), createdAt: Date.now(), expiresAt: 0,
    });
    if (!this.op({ t: 'entry', entry }, kind === 'leak' ? { testimony: 1 } : {})) return false;
    if (kind === 'leak') {
      l.credibility = Math.min(100, l.credibility + 6);
      l.deeds++;
      this.notoriety('censors', 8);
      this.testimony = '';
      this.ui.toast("It's up. Two people are reading it already and one of them is a Censor.", 'gold');
      this.xp(XP.leak);
    } else if (kind === 'record') {
      l.credibility = Math.min(100, l.credibility + 1);
      this.xp(XP.record);
    }
    if (kind === 'leak' || kind === 'record') this.advance('publish', kind, 1);
    this.audio.cue('paper', this.player.x, this.player.y);
    this.save();
    return true;
  }
  async announceArrival(): Promise<void> {
    const l = this.hero;
    const entry = await makeEntry({
      region: 'sunken', author: 'Border Post', kind: 'arrival', credibility: 30, createdAt: Date.now(), expiresAt: 0,
      body: `${l.title ? `${l.name}, ${l.title},` : l.name} came through on foot ${this.daylight < 0.35 ? 'after dark' : 'this morning'}. One lantern, no cart. Papers fine. Told them about the bell.`,
    });
    this.net.op(this.chunk(), { t: 'entry', entry });
  }

  /* ================================================================ other people */

  say(text: string): void {
    const t = cleanText(text).slice(0, 140);
    if (!t) return;
    this.net.social({ k: 'chat', t });
    this.fx.bubble('me', t, false);
    this.ui.chat(this.hero.name, t, 'say');
  }
  playNote(instrument: number, note: number): void {
    this.net.social({ k: 'jam', i: instrument, s: 0, n: note });
    this.audio.jam(instrument, note, this.player.x, this.player.y);
  }
  onSocial(uid: string, m: SocialMsg): void {
    const peer = this.net.peers.get(uid);
    if (!peer) return;
    const d = Math.hypot(peer.pose.x - this.player.x, peer.pose.y - this.player.y);
    switch (m.k) {
      case 'chat':
        if (!m.t || d > 18) return;
        this.fx.bubble(uid, m.t, false);
        this.ui.chat(peer.card.name, m.t, 'say');
        return;
      case 'emote': {
        const e = EMOTES[m.e];
        if (!e || d > 18) return;
        this.fx.bubble(uid, e.text, true);
        this.ui.chat(peer.card.name, e.text, 'emote');
        return;
      }
      case 'jam':
        if (d < 22) this.audio.jam(m.i, m.n, peer.pose.x, peer.pose.y);
        return;
      case 'revive':
        if (m.to !== this.net.uid || this.player.down < 0 || d > 3.5) return;
        this.player.stand(40);
        this.ui.toast(`${peer.card.name} got you back on your feet.`, 'good');
        return;
      case 'group':
        this.party.onGroup(uid, peer.card.name, m.id);
        return;
      case 'invite':
        if (m.to === this.net.uid) this.party.onInvite(uid, peer.card.name, m.id);
    }
  }
  onPeer(peer: RemotePeer, joined: boolean): void {
    this.ui.chat(peer.card.name, joined ? `(level ${peer.card.level}) is nearby.` : 'has gone.', 'system');
    this.ui.changed();
  }
  onMobs(chunk: number, bytes: ArrayBuffer | ArrayBufferView): void {
    decodeMobs(bytes, (r) => this.mobs.receive(r.id, chunk, r.x, r.y, r.hp, r.state));
  }
  onHost(chunk: number, self: boolean): void {
    this.mobs.hosted[chunk] = self ? 1 : 0;
  }
  /** There are two honest ways to cross the map at once: fall and wake at a fire, or ride from stable to stable. */
  legalJump(x: number, y: number, from: { x: number; y: number; flags: number }): boolean {
    const by = (type: Spot['type'], px: number, py: number, r: number): boolean => this.world.spots.some((s) => s.type === type && Math.hypot(s.x - px, s.y - py) < r);
    if (from.flags & PF.DOWN) return by('hearth', x, y, 4);
    return by('stable', x, y, 5) && by('stable', from.x, from.y, 8);
  }
}

const REFUSALS: Record<string, string> = {
  'too soon': 'Give it a few seconds.',
  'wrong region': "You can't do that from this region.",
  'too far away': "You're too far away.",
  'missing ingredients': "You haven't got what that needs.",
  'nothing offered': "You've nothing she'd want.",
  'bad quantity': "You can't trade that many at once.",
  'no breach': "There's no breach here now.",
  'still coming': `They're still coming out. Kill ${BREACH_GOAL} before you try to close it.`,
};
export const breachName = (s: Spot): string => RIFT_NAMES[s.id] ?? 'the rift';
export function compass(dx: number, dy: number): string {
  const names = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'] as const;
  return names[Math.round(((Math.atan2(dy, dx) + Math.PI * 2) / (Math.PI / 4))) % 8] as string;
}
