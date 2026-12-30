/** Draws the simulation. Reads `Game` once per frame and keeps jointed bodies, lights and labels in step with it. */
import { Mesh, type BufferGeometry, Vector3 } from 'three';
import type { ActMsg, RemotePeer } from '../net/BackendAdapter.ts';
import { PF } from '../net/codec.ts';
import { ACTIVE, CHUNKS_X, CHUNKS_Y, RECOVERY, TELEGRAPH, clamp, lerp } from '../game/constants.ts';
import type { MobId } from '../game/content/creatures.ts';
import { type Face, LANTERNS, type Look, faceOf } from '../game/content/looks.ts';
import { npcFace } from '../game/content/npcs.ts';
import { SKILLS, type SkillDef } from '../game/content/skills.ts';
import type { Game } from '../game/Game.ts';
import type { FxHooks } from '../game/hooks.ts';
import { MS } from '../game/MobSim.ts';
import { storyFrom } from '../game/Quests.ts';
import { Pathfinder } from '../game/Pathfinder.ts';
import type { FloraNode, Spot } from '../game/World.ts';
import { ZONES } from '../game/Zones.ts';
import { FogOfWar } from './FogOfWar.ts';
import { DECAL } from './Decals.ts';
import { Labels, type Plate } from './Labels.ts';
import { type ActorMaterial, solidMaterial } from './Materials.ts';
import { type BeastModel, type BeastPose, beastModel, newBeastPose, poseBeast } from './models/beasts.ts';
import { type Folk, H, HUMAN_BONES, type HumanPose, humanGeometry, lanternGeometry, newPose, poseHuman } from './models/human.ts';
import type { Renderer } from './Renderer.ts';
import { Rig } from './Rig.ts';

const SIGHT = 46;
const SHADOW = 24;
const ERA_TINT = { reforge: [1.06, 1.02, 0.95], eclipse: [0.82, 0.85, 1.04], reclamation: [0.95, 1.02, 0.9] } as const;
const PLAIN = [1, 1, 1] as const;
/** Height of each creature, for labels and hit effects. */
const TALL: Record<MobId, number> = {
  ashStag: 2.3, cairnCrow: 0.5, lanternMoth: 0.3, dredgeHound: 1.3, mireCarp: 0.4, glassBeetle: 0.35, hollowBoar: 1.4, vesperBat: 0.4, boneMule: 2.1, cinderDrake: 1.5,
  hollowed: 1.95, unbound: 2.2, graft: 2, phantom: 1.95,
};
const BARE: Look = { build: 1, mantle: 1, hood: 0, accent: 5, lantern: 0, weapon: 'none', face: 0 };

interface Person { rig: Rig; pose: HumanPose; lamp: Mesh; dark: BufferGeometry; bright: BufferGeometry; mats: ActorMaterial }
interface Beast { rig: Rig; pose: BeastPose; plan: BeastModel['plan']; id: MobId }
interface MobView { man: Person | null; beast: Beast | null; lx: number; ly: number; heading: number; id: MobId; key: string }
interface PeerView { peer: RemotePeer; man: Person; mule: Beast | null; plate: Plate; mx: number; my: number; lx: number; ly: number; heading: number; strike: number; level: number }
interface NpcView { spot: Spot; man: Person | null; plate: Plate }
interface EchoView { spot: Spot; man: Person | null }

export class WorldView implements FxHooks {
  private readonly r: Renderer;
  private readonly game: Game;
  private readonly labels: Labels;
  private readonly sight = new FogOfWar();
  private readonly me: Person;
  private myMule: Beast | null = null;
  private readonly mobs: (MobView | null)[];
  /** Bodies waiting to be used again, by model. */
  private readonly spare = new Map<string, MobView[]>();
  private readonly bodies = new Map<string, BufferGeometry>();
  private readonly beasts = new Map<string, BeastModel>();
  private readonly npcs: (NpcView[] | null)[] = [];
  private readonly echoes: (EchoView[] | null)[] = [];
  private readonly peers: PeerView[] = [];
  private readonly thread: Pathfinder;
  private readonly v = new Vector3();
  /** New models allowed this frame, so a crowd never costs one long pause. */
  private builds = 1;
  private threadT = 0;
  /** Until the marks over people with something to ask are looked at again. */
  private askT = 0;
  private sparkT = 0;
  private spore = 0;
  private plantT = 0;
  private lastMuleX = 0;
  private lastMuleY = 0;
  private headH = 1.52;

  constructor(r: Renderer, game: Game, stage: HTMLElement) {
    this.r = r;
    this.game = game;
    this.labels = new Labels(r, stage);
    this.thread = new Pathfinder(game.world);
    this.me = this.person(game.hero.look, 'living', faceOf(game.hero.look));
    this.me.mats.rim.value = 0.3;
    r.scene.add(this.me.rig.root);
    this.mobs = new Array<MobView | null>(game.mobs.count).fill(null);
    for (let i = 0; i < CHUNKS_X * CHUNKS_Y; i++) {
      this.npcs.push(null);
      this.echoes.push(null);
    }
    r.onChunk = (i, on) => (on ? this.load(i) : this.unload(i));
    if (game.ftue.step) {
      // A newcomer starts out facing the first thing to do.
      game.ftue.tick();
      game.guide.aim();
      game.player.heading = Math.atan2(game.guide.x - game.player.x, game.guide.y - game.player.y);
    }
    r.eye.yaw = game.player.heading;
    r.eye.snap();
  }

  /* ---------------------------------------------------------------- bodies */

  private body(key: string, make: () => BufferGeometry): BufferGeometry {
    let g = this.bodies.get(key);
    if (!g) {
      g = make();
      this.bodies.set(key, g);
    }
    return g;
  }
  private person(look: Look, folk: Folk, { seed, soft }: Face, ghost = false): Person {
    const mats = solidMaterial(this.r.bank, { ghost });
    const geo = this.body(`${folk}:${seed}${soft ? 's' : ''}:${look.build}${look.mantle}${look.hood}${look.accent}${look.weapon}`, () => humanGeometry({ ...look, folk, seed, soft }));
    const rig = new Rig(geo, HUMAN_BONES, mats);
    rig.scratch = seed * 1.7;
    const hex = LANTERNS[look.lantern]?.hex ?? 0xffb45e;
    const bright = this.body(`lamp:${hex}`, () => lanternGeometry(hex, true));
    const dark = this.body(`lamp:${hex}:out`, () => lanternGeometry(hex, false));
    const lamp = new Mesh(bright, mats);
    lamp.castShadow = false;
    rig.bones[H.LAMP]?.add(lamp);
    const pose = newPose();
    pose.pole = look.weapon === 'staff' || look.weapon === 'hook';
    mats.rim.value = 0.16;
    return { rig, pose, lamp, dark, bright, mats };
  }
  private beast(id: MobId, laden: boolean): Beast {
    const key = `${id}:${laden}`;
    let m = this.beasts.get(key);
    if (!m) {
      m = beastModel(id, laden) as BeastModel;
      this.beasts.set(key, m);
    }
    const mats = solidMaterial(this.r.bank);
    mats.rim.value = 0.18;
    return { rig: new Rig(m.geo, m.bones, mats), pose: newBeastPose(), plan: m.plan, id };
  }
  /** Ground under a pair of feet. Shallows are waded, never floated over. */
  private floor(x: number, y: number): number {
    return Math.max(-0.5, this.r.relief.at(x, y));
  }
  private stand(rig: Rig, x: number, y: number, h: number): void {
    rig.root.position.set(x, h, y);
    rig.mesh.castShadow = Math.hypot(x - this.game.player.x, y - this.game.player.y) < SHADOW;
  }
  private forget(m: Person): void {
    m.lamp.removeFromParent();
    m.rig.dispose();
  }

  /* ---------------------------------------------------------------- streaming */

  /** Fills in chunks the renderer loaded before this view existed. */
  adopt(loaded: (i: number) => boolean): void {
    for (let i = 0; i < CHUNKS_X * CHUNKS_Y; i++) if (loaded(i) && !this.npcs[i]) this.load(i);
  }
  private load(i: number): void {
    if (this.npcs[i]) return;
    const folk: NpcView[] = [];
    const echoes: EchoView[] = [];
    for (const spot of this.game.world.spots) {
      if (this.game.world.chunkIndex(spot.x, spot.y) !== i) continue;
      if (spot.npc) {
        const plate = this.labels.plate(spot.npc.name, 'folk', 9);
        folk.push({ spot, man: null, plate });
      } else if (spot.type === 'echo') echoes.push({ spot, man: null });
    }
    this.npcs[i] = folk;
    this.echoes[i] = echoes;
  }
  private unload(i: number): void {
    for (const n of this.npcs[i] ?? []) {
      if (n.man) this.forget(n.man);
      this.labels.drop(n.plate);
    }
    for (const e of this.echoes[i] ?? []) if (e.man) this.forget(e.man);
    this.npcs[i] = this.echoes[i] = null;
  }

  addPeer(peer: RemotePeer): void {
    if (this.peers.some((p) => p.peer === peer)) return;
    const man = this.person(peer.card.look, 'living', faceOf(peer.card.look));
    man.rig.root.visible = false;
    this.r.scene.add(man.rig.root);
    const plate = this.labels.plate('', 'peer', 30);
    this.peers.push({ peer, man, mule: null, plate, mx: 0, my: 0, lx: 0, ly: 0, heading: 0, strike: -1, level: 0 });
  }
  dropPeer(peer: RemotePeer): void {
    const i = this.peers.findIndex((p) => p.peer === peer);
    const v = this.peers[i];
    if (!v) return;
    this.forget(v.man);
    v.mule?.rig.dispose();
    this.labels.drop(v.plate);
    this.peers.splice(i, 1);
  }

  /* ---------------------------------------------------------------- effects asked for by the simulation */

  bubble(who: string, text: string, voice: boolean): void {
    this.labels.speak(who, text, voice);
  }
  float(text: string, x: number, y: number, color: number): void {
    this.labels.float(text, x, this.floor(x, y) + 1.75, y, color);
  }
  /** The simulation gives heights in thirty-seconds of a metre. */
  burst(x: number, y: number, z: number, n: number, color: number, glow: boolean): void {
    if (this.r.onScreen(x, y)) this.r.particles.burst(x, Math.max(0, this.floor(x, y)) + z / 32, y, n, z < 6 ? 0.9 : 1.6, color, 0.6, glow ? 0.05 : 0.065, glow);
  }
  shake(amount: number): void {
    this.r.shake = Math.min(1.4, Math.max(this.r.shake, amount));
  }
  cast(def: SkillDef, a: ActMsg): void {
    const p = this.r.particles;
    const sh = def.shape;
    const h = Math.max(0, this.floor(a.x, a.y));
    // Remote travellers turn to face what they strike.
    for (const v of this.peers) if (Math.hypot(v.peer.interp.x - a.x, v.peer.interp.y - a.y) < 1.2) v.heading = Math.atan2(a.dx, a.dy);
    if (sh.kind === 'arc') {
      // Air and droplets thrown off the edge, following the blade.
      const base = Math.atan2(a.dy, a.dx);
      const n = def.id === 'cleave' ? 30 : 16;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1) - 0.5;
        const ang = base + t * sh.width;
        const rad = sh.range * (0.74 + 0.16 * Math.cos(t * 3));
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        p.emit(a.x + c * rad, h + 1.12 - t * 0.35, a.y + s * rad, c * 1.4 - s * 1.2, 0.3, s * 1.4 + c * 1.2, 2.5, 0.16 + 0.08 * Math.abs(t), 0.06, 0xc9d2d8, 0.55, true);
      }
      return;
    }
    const q = sh.kind === 'zone' ? Math.min(a.q, sh.range) : 0;
    const x = a.x + a.dx * q;
    const y = a.y + a.dy * q;
    const f = Math.max(0, this.floor(x, y));
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2;
      const v = sh.radius * 2.1;
      p.emit(x + Math.cos(ang) * 0.2, f + 0.12, y + Math.sin(ang) * 0.2, Math.cos(ang) * v, 0.25 + Math.random() * 0.5, Math.sin(ang) * v, 0.4, 0.45, 0.09, def.color, 0.6, true, 0.15);
    }
    if (def.id === 'flare' || def.id === 'toss') {
      for (let i = 0; i < 26; i++) p.emit(x, f + 0.4, y, (Math.random() - 0.5) * 3.4, 1.4 + Math.random() * 2.6, (Math.random() - 0.5) * 3.4, 5, 0.8, 0.05, 0xff9a45, 1, true);
      for (let i = 0; i < 12; i++) p.emit(x + (Math.random() - 0.5) * 0.6, f + 0.3, y + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.8, 1 + Math.random(), (Math.random() - 0.5) * 0.8, -0.5, 0.5, 0.5, 0xff8a34, 0.5, true, -0.5);
      this.shake(0.5);
    }
  }

  /* ---------------------------------------------------------------- one frame */

  frame(dt: number): void {
    const g = this.game;
    const r = this.r;
    const p = g.player;
    const t = r.time;
    const x = lerp(p.px, p.x, g.alpha);
    const y = lerp(p.py, p.y, g.alpha);
    this.builds = 1;
    this.sight.update(g.world, x, y);
    r.composure = p.composure / 100;
    r.dredge = g.dredge;
    r.hurt = Math.max(p.hurtFlash, p.down >= 0 ? 0.7 : 0);
    r.daylight = g.daylight;
    r.eraTint = g.era ? ERA_TINT[g.era] : PLAIN;
    r.beginLights();
    this.labels.begin();

    this.traveller(dt, t, x, y);
    this.creatures(dt, t);
    this.travellers(dt, t);
    this.townsfolk(dt, t);
    this.plants(dt, t);
    this.fields(t);
    this.landmarks(dt, t);
    this.goldenThread(dt, x, y);
    if (g.use && p.down < 0) r.decals.add(g.use.x, g.use.y, 0.62 + Math.sin(t * 3) * 0.04, 0xd9b96c, 0.42);
    this.headH += ((p.down >= 0 ? 0.7 : p.crouch ? 1.12 : 1.52) - this.headH) * Math.min(1, dt * 7);
    r.render(dt, x, y, this.headH);
    this.speech(dt, x, y);
    this.labels.frame(dt);
  }

  private traveller(dt: number, t: number, x: number, y: number): void {
    const p = this.game.player;
    const me = this.me;
    const h = this.floor(x, y);
    const o = me.pose;
    o.t = t;
    o.still = !this.r.motion;
    o.speed = p.speed;
    o.crouch = p.crouch;
    o.down = p.down >= 0;
    this.swing(o, p.casting >= 0 ? p.castT : -1, SKILLS[p.casting]?.shape.kind === 'arc');
    me.rig.turn(p.heading, dt, p.casting >= 0 ? 22 : 12);
    poseHuman(me.rig, o, dt);
    this.stand(me.rig, x, y, h);
    // First-person distances would put the eye inside the hood.
    me.rig.root.visible = this.r.eye.gap > 1.1;
    me.mats.rim.value = p.veil > 0 ? 1.4 : 0.3;
    me.mats.flash.value.setRGB(p.hurtFlash * 0.22, p.hurtFlash * 0.03, p.hurtFlash * 0.02);
    const lit = p.lantern && p.down < 0;
    me.lamp.geometry = lit ? me.bright : me.dark;
    if (lit) this.lantern(me, p.crouch ? 0.72 : 1, this.game.hero.look.lantern, t);
    if (p.brace > 0) this.r.decals.add(x, y, 1.05, 0xb8c6ce, 0.4 + Math.sin(t * 8) * 0.1);
    if (p.mule) {
      const m = (this.myMule ??= this.newMule());
      m.rig.root.visible = true;
      const v = dt > 0 ? Math.hypot(p.muleX - this.lastMuleX, p.muleY - this.lastMuleY) / dt : 0;
      if (v > 0.15) m.rig.turn(Math.atan2(p.muleX - this.lastMuleX, p.muleY - this.lastMuleY), dt, 6);
      this.lastMuleX = p.muleX;
      this.lastMuleY = p.muleY;
      this.walk(m, p.muleX, p.muleY, Math.min(v, 4), dt, t);
    } else if (this.myMule) this.myMule.rig.root.visible = false;
  }
  private newMule(): Beast {
    const m = this.beast('boneMule', true);
    this.r.scene.add(m.rig.root);
    return m;
  }
  private walk(b: Beast, x: number, y: number, speed: number, dt: number, t: number): void {
    b.pose.t = t;
    b.pose.still = !this.r.motion;
    b.pose.speed += (speed - b.pose.speed) * Math.min(1, dt * 10);
    poseBeast(b.rig, b.plan, b.id, b.pose, dt);
    this.stand(b.rig, x, y, this.floor(x, y));
  }
  /** Splits the clock of one blow into the parts the body acts out. */
  private swing(o: HumanPose, at: number, blade: boolean): void {
    o.wind = o.hit = o.recover = -1;
    o.cast = !blade;
    if (at < 0) return;
    if (at < TELEGRAPH) o.wind = at / TELEGRAPH;
    else if (at < TELEGRAPH + ACTIVE + 0.06) o.hit = (at - TELEGRAPH) / (ACTIVE + 0.06);
    else o.recover = clamp((at - TELEGRAPH - ACTIVE - 0.06) / (RECOVERY - 0.06), 0, 1);
  }
  private lantern(m: Person, power: number, tint: number, t: number): void {
    const b = m.rig.bones[H.LAMP];
    if (!b) return;
    m.rig.root.updateMatrixWorld();
    b.getWorldPosition(this.v);
    const f = this.r.motion ? 1 + Math.sin(t * 11.3 + this.v.x) * 0.03 + Math.sin(t * 27.1) * 0.02 : 1;
    // Held a little off the body, or the cloak would swallow the light.
    const s = Math.sin(m.rig.heading);
    const c = Math.cos(m.rig.heading);
    this.r.addLight(this.v.x + s * 0.34 + c * 0.2, this.v.z + c * 0.34 - s * 0.2, this.v.y + 0.12, 7.2 * power, LANTERNS[tint]?.hex ?? 0xffb45e, 1.05 * f * power, 0);
    this.tmpHalo(this.v.x, this.v.y - 0.1, this.v.z, LANTERNS[tint]?.hex ?? 0xffb45e, power);
  }
  private tmpHalo(x: number, h: number, y: number, hex: number, power: number): void {
    const k = 0.3 * power;
    this.r.particles.halo(x, h, y, 0.5, (((hex >> 16) & 255) / 255) * k, (((hex >> 8) & 255) / 255) ** 2 * k, ((hex & 255) / 255) ** 2 * k);
  }

  /* ---------------------------------------------------------------- creatures */

  private take(i: number, id: MobId): MobView | null {
    const seed = 20 + (i % 5);
    const human = id === 'hollowed' || id === 'graft' || id === 'phantom';
    const key = human ? `${id}:${seed}` : id;
    const ready = this.spare.get(key)?.pop();
    let v = ready;
    if (!v) {
      if (this.builds <= 0) return null;
      this.builds--;
      const look: Look = { build: seed % 3, mantle: seed % 6, hood: id === 'graft' ? 3 : seed % 2 ? 4 : 0, accent: seed % 6, lantern: 0, weapon: 'none', face: 0 };
      const man = human ? this.person(look, id === 'graft' ? 'graft' : 'hollowed', { seed, soft: id === 'hollowed' && seed % 5 > 2 }, id === 'phantom') : null;
      if (man) {
        man.lamp.visible = false;
        man.pose.shamble = id !== 'graft';
      }
      v = { man, beast: human ? null : this.beast(id, false), lx: 0, ly: 0, heading: 0, id, key };
    }
    v.lx = this.game.mobs.x[i] as number;
    v.ly = this.game.mobs.y[i] as number;
    v.heading = i * 2.4;
    const rig = (v.man ?? v.beast)?.rig as Rig;
    rig.heading = v.heading;
    rig.scratch = i * 1.7;
    this.r.scene.add(rig.root);
    return v;
  }
  private give(i: number): void {
    const v = this.mobs[i];
    if (!v) return;
    ((v.man ?? v.beast)?.rig as Rig).root.removeFromParent();
    const pool = this.spare.get(v.key);
    if (pool) pool.push(v);
    else this.spare.set(v.key, [v]);
    this.mobs[i] = null;
  }

  private creatures(dt: number, t: number): void {
    const g = this.game;
    const m = g.mobs;
    const r = this.r;
    const p = g.player;
    for (let i = 0; i < m.count; i++) {
      const x = m.x[i] as number;
      const y = m.y[i] as number;
      const st = m.state[i] as number;
      const away = Math.hypot(x - p.x, y - p.y);
      const live = m.active[i] === 1 && st !== MS.DEAD && away < SIGHT;
      let v = this.mobs[i] as MobView | null;
      if (!live) {
        if (v) this.give(i);
        continue;
      }
      const def = m.def(i);
      v ??= this.mobs[i] = this.take(i, def.id);
      if (!v) continue;
      const rig = (v.man ?? v.beast)?.rig as Rig;
      const dx = x - v.lx;
      const dy = y - v.ly;
      const gone = Math.hypot(dx, dy);
      const speed = dt > 0 && gone < 2 ? gone / dt : 0;
      if (gone > 0.004) v.heading = Math.atan2(dx, dy);
      v.lx = x;
      v.ly = y;
      if ((st === MS.WIND || (st === MS.CHASE && speed < 0.3)) && away < 6) v.heading = Math.atan2(p.x - x, p.y - y);
      rig.turn(v.heading, dt, st === MS.WIND ? 14 : 8);
      const seen = r.onScreen(x, y, 3);
      rig.root.visible = seen;
      if (!seen) continue;

      const wind = st === MS.WIND ? 1 - clamp((m.timer[i] as number) / TELEGRAPH, 0, 1) : -1;
      const strike = st === MS.STRIKE ? 1 - clamp((m.timer[i] as number) / ACTIVE, 0, 1) : -1;
      const flash = (m.flash[i] as number) > 0 ? 0.13 : 0;
      let h = this.floor(x, y);
      let top = TALL[def.id];
      if (v.man) {
        const o = v.man.pose;
        o.t = t;
        o.still = !r.motion;
        o.speed += (Math.min(speed, 6) - o.speed) * Math.min(1, dt * 12);
        o.crouch = st === MS.LURK;
        o.cast = false;
        o.wind = wind;
        o.hit = strike;
        o.recover = st === MS.RECOVER ? clamp(1 - (m.timer[i] as number) / RECOVERY, 0, 1) : -1;
        poseHuman(rig, o, dt);
        v.man.mats.flash.value.setRGB(flash, flash * 0.45, flash * 0.35);
        if (def.id === 'phantom') v.man.mats.fade.value = 0.4 + Math.sin(t * 7 + i) * 0.16;
      } else if (v.beast) {
        const o = v.beast.pose;
        o.t = t + i;
        o.still = !r.motion;
        o.speed += (Math.min(speed, 9) - o.speed) * Math.min(1, dt * 12);
        o.wind = wind;
        o.strike = strike;
        o.lurk = st === MS.LURK;
        o.fly = def.id === 'vesperBat' || def.id === 'lanternMoth' || (def.id === 'cairnCrow' && st === MS.FLEE);
        poseBeast(rig, v.beast.plan, def.id, o, dt);
        rig.mat.flash.value.setRGB(flash, flash * 0.45, flash * 0.35);
        if (o.fly) {
          const lift = def.id === 'cairnCrow' ? 2.4 : def.id === 'vesperBat' ? 1.75 : 1.35;
          v.beast.pose.heavy = true;
          h = Math.max(0, h) + lift + (r.motion ? Math.sin(t * 2.3 + i) * 0.22 : 0);
        } else if (def.id === 'cairnCrow') h += 0.14;
        else if (def.id === 'mireCarp') h = Math.min(-0.1, Math.max(h + 0.12, -0.14));
        // Rise and settle instead of jumping between flight and ground.
        const was = rig.root.position.y;
        if (rig.root.parent && Math.abs(was - h) < 4) h = was + (h - was) * Math.min(1, dt * 5);
        if (o.fly) top += 0.3;
      }
      this.stand(rig, x, y, h);
      if (wind >= 0) {
        r.decals.add(x, y, (def.reach + 0.3) * (0.5 + 0.5 * wind), 0xc8563a, 0.3 + 0.45 * wind);
      }
      if (def.id === 'lanternMoth') r.addLight(x, y, h, 2.4, 0xffcf80, 0.4, 0.55);
      else if (def.id === 'unbound') r.addLight(x, y, h + 1.1, 3, 0x8f73d6, 0.6, 0.8);
      else if (def.id === 'dredgeHound' && away < 16) r.addLight(x, y, h + 0.8, 1.6, 0x8f73d6, 0.25, 0.3);
      const hp = (m.hp[i] as number) / def.hp;
      const hostile = st === MS.CHASE || st === MS.WIND || st === MS.STRIKE || st === MS.RECOVER;
      if (i < m.real && away < 15 && (hp < 0.999 || (hostile && def.damage > 0)) && this.sight.visible(x, y)) this.labels.foe(i, def.name, clamp(hp, 0, 1), x, h + top + 0.18, y);
    }
  }

  /* ---------------------------------------------------------------- people */

  private travellers(dt: number, t: number): void {
    const now = performance.now();
    for (let i = 0; i < this.peers.length; i++) {
      const v = this.peers[i] as PeerView;
      const peer = v.peer;
      if (peer.lastSeen === 0) continue;
      const it = peer.interp;
      it.sample(now);
      const f = peer.pose.flags;
      const dx = it.x - v.lx;
      const dy = it.y - v.ly;
      if (Math.hypot(dx, dy) > 0.004) {
        if (Math.hypot(dx, dy) < 2) v.heading = Math.atan2(dx, dy);
        v.lx = it.x;
        v.ly = it.y;
      }
      const on = this.r.onScreen(it.x, it.y, 3);
      const h = this.floor(it.x, it.y);
      v.man.rig.root.visible = on;
      const { card } = peer;
      if (v.level !== card.level) {
        v.level = card.level;
        v.plate.el.textContent = `${card.title ? `${card.name}, ${card.title}` : card.name} (${card.level})`;
      }
      v.plate.el.classList.toggle('mate', this.game.party.has(card.uid));
      v.plate.on = on && this.sight.visible(it.x, it.y) && !(f & PF.VEIL);
      v.plate.x = it.x;
      v.plate.y = it.y;
      v.plate.h = h + (f & PF.DOWN ? 0.8 : f & PF.CROUCH ? 1.6 : 2.06);
      const mule = (f & PF.MULE) !== 0;
      if (mule && !v.mule) v.mule = this.newMule();
      if (v.mule) {
        v.mule.rig.root.visible = on && mule;
        const mx = it.x - v.mx;
        const my = it.y - v.my;
        const d = Math.hypot(mx, my);
        if (d > 8) {
          v.mx = it.x + 1;
          v.my = it.y + 0.3;
        } else if (d > 1.5) {
          v.mx += (mx / d) * (d - 1.5);
          v.my += (my / d) * (d - 1.5);
        }
        if (mule) {
          if (d > 1.5) v.mule.rig.turn(Math.atan2(mx, my), dt, 6);
          this.walk(v.mule, v.mx, v.my, it.speed, dt, t);
        }
      }
      if (!on) continue;
      v.strike = f & PF.STRIKE ? (v.strike < 0 ? 0 : v.strike + dt) : -1;
      const o = v.man.pose;
      o.t = t + i * 3;
      o.still = !this.r.motion;
      o.speed = it.speed;
      o.crouch = (f & PF.CROUCH) !== 0;
      o.down = (f & PF.DOWN) !== 0;
      this.swing(o, v.strike, true);
      v.man.rig.turn(v.heading, dt, 12);
      poseHuman(v.man.rig, o, dt);
      this.stand(v.man.rig, it.x, it.y, h);
      v.man.mats.rim.value = f & PF.VEIL ? 1.4 : 0.2;
      const lit = (f & PF.LANTERN) !== 0 && !o.down;
      v.man.lamp.geometry = lit ? v.man.bright : v.man.dark;
      if (lit) this.lantern(v.man, o.crouch ? 0.72 : 1, peer.card.look.lantern, t);
      if (f & PF.BRACE) this.r.decals.add(it.x, it.y, 1.05, 0xb8c6ce, 0.4);
      if (o.down) this.r.decals.add(it.x, it.y, 1.3, 0xd9694f, 0.45 + Math.sin(t * 5) * 0.2);
    }
  }

  private townsfolk(dt: number, t: number): void {
    const g = this.game;
    const r = this.r;
    const ask = this.askT <= 0;
    this.askT = ask ? 0.5 : this.askT - dt;
    for (let c = 0; c < this.npcs.length; c++) {
      const folk = this.npcs[c];
      if (folk) for (let i = 0; i < folk.length; i++) {
        const n = folk[i] as NpcView;
        const s = n.spot;
        const d = Math.hypot(g.player.x - s.x, g.player.y - s.y);
        if (!n.man) {
          if (d > 40 || this.builds <= 0 || !s.npc) continue;
          this.builds--;
          n.man = this.person({ ...s.npc.look, lantern: 0, weapon: 'none', face: 0 }, 'living', npcFace(s.npc));
          n.man.lamp.visible = false;
          r.scene.add(n.man.rig.root);
          this.stand(n.man.rig, s.x, s.y, this.floor(s.x, s.y));
          n.plate.x = s.x;
          n.plate.y = s.y;
          n.plate.h = this.floor(s.x, s.y) + 2.06;
        }
        if (ask && s.npc) {
          const wants = storyFrom(s.npc.id, g.hero)?.state === 'open';
          n.plate.el.classList.toggle('asks', wants);
          n.plate.range = wants ? 26 : 9;
        }
        const on = d < 45 && r.onScreen(s.x, s.y);
        n.man.rig.root.visible = on;
        n.plate.on = on && this.sight.visible(s.x, s.y);
        if (!on) continue;
        n.man.rig.mesh.castShadow = d < SHADOW;
        n.man.pose.t = t;
        n.man.pose.still = !r.motion;
        // They look up when someone comes close.
        n.man.rig.turn(d < 4.5 ? Math.atan2(g.player.x - s.x, g.player.y - s.y) : 0, dt, 3);
        poseHuman(n.man.rig, n.man.pose, dt);
      }
      const echo = this.echoes[c];
      if (echo) for (let i = 0; i < echo.length; i++) {
        const e = echo[i] as EchoView;
        const s = e.spot;
        const d = Math.hypot(g.player.x - s.x, g.player.y - s.y);
        if (!e.man) {
          if (d > 34 || this.builds <= 0) continue;
          this.builds--;
          e.man = this.person(BARE, 'living', { seed: 11, soft: false }, true);
          e.man.lamp.visible = false;
          e.man.mats.rim.value = 1.1;
          r.scene.add(e.man.rig.root);
        }
        const on = d < 38 && r.onScreen(s.x, s.y);
        e.man.rig.root.visible = on;
        if (!on) continue;
        // An Echo repeats one short loop: a few steps, a reach for the rope, and again.
        const k = (t * 0.2 + s.x) % 1;
        const x = s.x - 0.7 + Math.min(k, 0.6) * 2.4;
        e.man.pose.t = t;
        e.man.pose.speed = k < 0.6 ? 1.2 : 0;
        e.man.pose.cast = true;
        e.man.pose.wind = k > 0.62 && k < 0.85 ? Math.min(1, (k - 0.62) * 9) : -1;
        e.man.rig.turn(Math.PI / 2, 1, 20);
        poseHuman(e.man.rig, e.man.pose, dt);
        e.man.rig.root.position.set(x, this.floor(x, s.y) + 0.03, s.y);
        e.man.rig.mesh.castShadow = false;
        e.man.mats.fade.value = (0.42 + Math.sin(t * 5.1) * 0.05) * Math.min(1, k * 10, (1 - k) * 8);
        e.man.mats.flash.value.setRGB(0.05, 0.07, 0.08);
        r.addLight(x, s.y, this.floor(x, s.y) + 1, 2.8, 0xa9bcc4, 0.35, 0.9);
      }
    }
  }

  /* ---------------------------------------------------------------- plants, fields, landmarks */

  private glowT = 0;
  private readonly gone = (id: number): boolean => (this.game.uses.picked.get(id) ?? 0) > Date.now();
  private readonly glowPlant = (n: FloraNode): void => {
    if (n.kind !== 'emberCap' && n.kind !== 'rotBloom') return;
    const r = this.r;
    if (!r.onScreen(n.x, n.y)) return;
    const h = Math.max(0, r.relief.at(n.x, n.y));
    if (n.kind === 'emberCap') r.addLight(n.x, n.y, h + 0.22, 2.2, 0xff8c42, 0.5 + Math.sin(this.glowT * 3 + n.x) * 0.06, 0.45);
    else {
      r.addLight(n.x, n.y, h + 0.45, 2.1, 0x9fce86, 0.4, 0.7);
      if (r.motion && Math.random() < 0.06) r.particles.emit(n.x + (Math.random() - 0.5) * 2.4, h + 0.2, n.y + (Math.random() - 0.5) * 2.4, 0.06, 0.16, 0, 0, 3, 0.7, 0x9fc48a, 0.07, false, 0.12);
      if (r.motion && Math.random() < 0.08) r.particles.emit(n.x + (Math.random() - 0.5) * 0.6, h + 0.45, n.y + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.2, 0.18, (Math.random() - 0.5) * 0.2, 0, 2.6, 0.03, 0xb9ec9a, 0.9, true);
    }
  };
  private plants(dt: number, t: number): void {
    this.plantT -= dt;
    if (this.plantT <= 0) {
      this.plantT = 0.25;
      this.r.tendPlants(this.gone);
    }
    this.glowT = t;
    this.r.eachPlant(this.glowPlant);
  }

  private fields(t: number): void {
    const z = this.game.zones;
    const r = this.r;
    for (let i = 0; i < ZONES; i++) {
      const life = z.life[i] as number;
      if (life <= 0) continue;
      const x = z.x[i] as number;
      const y = z.y[i] as number;
      const c = z.color[i] as number;
      const rad = z.r[i] as number;
      const h = Math.max(0, r.relief.at(x, y));
      const fade = Math.min(1, life * 1.5);
      const kind = z.kind[i] as number;
      const fire = kind === 0 || kind === 5;
      r.decals.add(x, y, rad, c, 0.36 * fade);
      r.decals.add(x, y, rad, c, 0.09 * fade, DECAL.FILL);
      if (fire) r.addLight(x, y, h + 0.7, rad * 1.7, c, 0.9 * fade * (1 + Math.sin(t * 13 + i) * 0.06), 1.2);
      else r.addLight(x, y, h + 0.8, rad * 1.2, c, 0.4 * fade, 0.8);
      if (r.motion && Math.random() < 0.5) {
        const a = Math.random() * Math.PI * 2;
        const q = Math.sqrt(Math.random()) * (kind === 5 ? 0.4 : rad);
        if (kind === 5) r.particles.emit(x + Math.cos(a) * q, h + 0.1, y + Math.sin(a) * q, 0.1, 0.7, 0, 0, 1.6, 0.5, 0x6a5a50, 0.16, false, 0.4);
        else r.particles.emit(x + Math.cos(a) * q, h + 0.05, y + Math.sin(a) * q, 0, fire ? 1.1 : 0.45, 0, 0, 0.9, 0.05, c, 0.8, true);
      }
    }
  }

  private landmarks(dt: number, t: number): void {
    const g = this.game;
    const r = this.r;
    this.spore += dt;
    const puff = this.spore > 0.1 && r.motion;
    if (puff) this.spore = 0;
    const spots = g.world.spots;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i] as Spot;
      if (s.type !== 'rift' && s.type !== 'timebleed' && s.type !== 'falsebell') continue;
      if (!r.onScreen(s.x, s.y, 7)) continue;
      const h = Math.max(0, r.relief.at(s.x, s.y));
      if (s.type === 'rift') {
        const torn = g.breach.open && g.breach.now?.spot === s;
        const calm = torn ? 1.7 : g.uses.ready(s.id) ? 1 : 0.35;
        if (torn) r.decals.add(s.x, s.y, 5.4 + Math.sin(t * 1.7) * 0.2, 0x9a7ad0, 0.3);
        r.addRift(s.x, s.y, h + 0.9, 3, (0.5 + g.dredge * 0.45) * calm);
        r.addLight(s.x, s.y, h + 0.7, 5.5, 0x8a62d8, (0.9 + Math.sin(t * 2.3) * 0.1) * calm, 2);
        if (puff) {
          r.particles.emit(s.x + (Math.random() - 0.5) * 2.4, h, s.y + (Math.random() - 0.5) * 1.2, 0, 0.8, 0, -0.15, 2, 0.045, 0xa585e6, 0.9 * calm, true);
          r.particles.emit(s.x + (Math.random() - 0.5) * 2, h + 0.2, s.y + (Math.random() - 0.5), 0.05, 0.4, 0, 0, 2.4, 0.9, 0x4a3f5c, 0.12 * calm, false, 0.3);
        }
      } else if (s.type === 'timebleed') {
        if (!g.uses.ready(s.id)) continue;
        r.addLight(s.x, s.y, h + 1.4, 6, 0xf2dca6, 0.95 + Math.sin(t * 1.1) * 0.12, 2.2);
        if (puff) r.particles.emit(s.x + (Math.random() - 0.5) * 1.8, h + Math.random(), s.y + (Math.random() - 0.5) * 1.4, 0, 0.5, 0, 0, 2.4, 0.035, 0xf4e2b4, 0.9, true);
      } else if (puff) {
        // Nothing to see but the air, which rings.
        r.particles.emit(s.x, h + 1, s.y, (Math.random() - 0.5) * 1.2, 0.05, (Math.random() - 0.5) * 1.2, 0, 1.6, 0.6, 0xb8c0b0, 0.05, false, 0.3);
      }
    }
  }

  /** Motes drift along a real walking route to the next thing worth doing. */
  private goldenThread(dt: number, x: number, y: number): void {
    const g = this.game;
    if (!g.guide.on || g.guide.distance < 2.5) return;
    this.threadT -= dt;
    if (this.threadT <= 0) {
      this.threadT = 0.9;
      const to = g.guide.leg(x, y);
      this.thread.find(x, y, to.x, to.y + 0.4);
    }
    this.sparkT -= dt;
    if (this.sparkT > 0 || this.thread.length === 0) return;
    this.sparkT = 0.035;
    // Pick a distance ahead and find the point on the route that far along.
    let want = 0.6 + Math.random() * 11;
    let ax = x;
    let ay = y;
    for (let i = 0; i < this.thread.length; i++) {
      const bx = this.thread.xs[i] as number;
      const by = this.thread.ys[i] as number;
      const l = Math.hypot(bx - ax, by - ay);
      if (want <= l || i === this.thread.length - 1) {
        const k = l > 0 ? Math.min(1, want / l) : 1;
        const px = ax + (bx - ax) * k;
        const py = ay + (by - ay) * k;
        const vx = l > 0 ? ((bx - ax) / l) * 0.8 : 0;
        const vy = l > 0 ? ((by - ay) / l) * 0.8 : 0;
        this.r.particles.emit(px, Math.max(0, this.r.relief.at(px, py)) + 0.2 + Math.random() * 0.25, py, vx, 0.1, vy, 0, 1.4, 0.075, 0xf0c566, 1, true);
        return;
      }
      want -= l;
      ax = bx;
      ay = by;
    }
  }

  private speech(dt: number, px: number, py: number): void {
    for (let i = 0; i < this.labels.bubbles.length; i++) {
      const b = this.labels.bubbles[i];
      if (!b || b.life <= 0) continue;
      let x = px;
      let y = py;
      let top = 2.1;
      let ok = true;
      if (b.who.startsWith('mob:')) {
        const id = Number(b.who.slice(4));
        x = this.game.mobs.x[id] ?? 0;
        y = this.game.mobs.y[id] ?? 0;
        top = TALL[this.game.mobs.def(id).id] + 0.6;
        ok = this.game.mobs.alive(id);
      } else if (b.who !== 'me') {
        const v = this.peers.find((q) => q.peer.card.uid === b.who);
        const s = v ? undefined : this.game.spot(b.who);
        if (v) {
          x = v.peer.interp.x;
          y = v.peer.interp.y;
          top = 2.35;
        } else if (s) {
          x = s.x;
          y = s.y;
        } else ok = false;
      }
      this.labels.bubbleAt(b, x, Math.max(0, this.floor(x, y)) + top, y, dt, ok);
    }
  }
}
