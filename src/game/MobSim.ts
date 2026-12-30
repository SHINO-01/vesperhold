/**
 * Creatures and hostile anomalies as flat arrays. The index in `World.mobs` is the network id,
 * so every peer agrees on who is who. A chunk's host runs `think` and `step`; everyone else
 * follows its snapshots in the same arrays, which is what makes host hand-over seamless.
 */
import { hash2 } from '../engine/Prng.ts';
import { SQUAD } from './Breach.ts';
import { ACTIVE, RECOVERY, TELEGRAPH, WORLD_SEED, clamp } from './constants.ts';
import { MOBS, MOB_IDS, type MobDef, mobIndex } from './content/creatures.ts';
import { detected } from './Detection.ts';
import { F, T } from './terrain.ts';
import type { World } from './World.ts';
import type { Zones } from './Zones.ts';

export const MS = { IDLE: 0, ROAM: 1, CHASE: 2, WIND: 3, STRIKE: 4, RECOVER: 5, FLEE: 6, STUN: 7, DEAD: 8, LURK: 9 } as const;
/** Set in the state byte while a creature faces left. */
export const FACE_LEFT = 0x40;
export const PHANTOMS = 3;
const RESPAWN = 80;
/** Creatures out of a breach come back faster, until enough have been killed. */
const SQUAD_RESPAWN = 12;
/** At most this many creatures attack one person at a time. The rest circle. */
const MAX_CROWD = 2;
/** Against somebody who came to a breach alone, its creatures attack singly and hit this much softer. */
const LONE = 0.6;
/** Seconds from the start of one attack to the next. */
const BREATHER = 1.7;
const LEASH = 17;
const ACTIVE_RANGE = 27;

export interface Target {
  uid: string;
  x: number;
  y: number;
  noise: number;
  lantern: boolean;
  veiled: boolean;
  down: boolean;
  /** Carries Crown iron or looted bone, which the Unbound hunt. */
  marked: boolean;
}
export type StrikeHook = (mob: number, target: Target, damage: number, dread: number) => void;

const D: readonly MobDef[] = MOB_IDS.map((k) => MOBS[k]);
const PHANTOM = mobIndex('phantom');
const CARP = mobIndex('mireCarp');
const STAG = mobIndex('ashStag');
const DRAKE = mobIndex('cinderDrake');
const UNBOUND = mobIndex('unbound');

export class MobSim {
  readonly count: number;
  /** World creatures and the breach squad, before the local-only phantom slots. */
  readonly real: number;
  /** First slot of the breach squad. */
  readonly squad: number;
  /** True while a breach keeps sending them. */
  surging = false;
  /** True while only one person is standing near the breach. */
  private lone = false;
  readonly kind: Uint8Array;
  readonly chunk: Uint8Array;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly hp: Float32Array;
  readonly state: Uint8Array;
  readonly left: Uint8Array;
  readonly timer: Float32Array;
  /** Distance walked, for the gait. */
  readonly gait: Float32Array;
  readonly speed: Float32Array;
  readonly flash: Float32Array;
  readonly active: Uint8Array;
  readonly slow: Float32Array;
  /** Seconds until this creature may attack again. */
  private readonly wait: Float32Array;
  private readonly homeX: Float32Array;
  private readonly homeY: Float32Array;
  private readonly aimX: Float32Array;
  private readonly aimY: Float32Array;
  private readonly netX: Float32Array;
  private readonly netY: Float32Array;
  private readonly target: Int8Array;
  private readonly dead: Float32Array;
  private readonly sentX: Float32Array;
  private readonly sentY: Float32Array;
  private readonly sentS: Uint8Array;
  private readonly sentH: Float32Array;
  readonly hosted = new Uint8Array(256).fill(1);
  onStrike: StrikeHook = () => {};
  private readonly world: World;
  private readonly zones: Zones;
  private beat = 0;

  constructor(world: World, zones: Zones) {
    this.world = world;
    this.zones = zones;
    this.squad = world.mobs.length;
    this.real = this.squad + SQUAD.length;
    const n = (this.count = this.real + PHANTOMS);
    const f = (): Float32Array => new Float32Array(n);
    this.kind = new Uint8Array(n);
    this.chunk = new Uint8Array(n);
    this.state = new Uint8Array(n);
    this.left = new Uint8Array(n);
    this.active = new Uint8Array(n);
    this.target = new Int8Array(n).fill(-1);
    this.sentS = new Uint8Array(n);
    this.x = f(); this.y = f(); this.hp = f(); this.timer = f(); this.gait = f(); this.speed = f(); this.flash = f(); this.slow = f(); this.wait = f();
    this.homeX = f(); this.homeY = f(); this.aimX = f(); this.aimY = f(); this.netX = f(); this.netY = f(); this.dead = f();
    this.sentX = f(); this.sentY = f(); this.sentH = f();
    for (let i = 0; i < n; i++) {
      const s = world.mobs[i];
      this.kind[i] = s ? mobIndex(s.kind) : i < this.real ? mobIndex(SQUAD[i - this.squad] as string) : PHANTOM;
      if (!s) {
        this.state[i] = MS.DEAD;
        this.dead[i] = Infinity;
        continue;
      }
      this.chunk[i] = s.chunk;
      this.x[i] = this.homeX[i] = this.netX[i] = this.aimX[i] = s.x;
      this.y[i] = this.homeY[i] = this.netY[i] = this.aimY[i] = s.y;
      this.wake(i);
    }
  }

  def(i: number): MobDef {
    return D[this.kind[i] as number] as MobDef;
  }
  alive(i: number): boolean {
    return this.state[i] !== MS.DEAD;
  }
  private wake(i: number): void {
    const d = this.def(i);
    this.hp[i] = d.hp;
    this.state[i] = d.temper === 'ambush' ? MS.LURK : MS.IDLE;
    this.timer[i] = 1 + hash2(i, this.beat & 255, WORLD_SEED) * 4;
    this.target[i] = -1;
    this.dead[i] = 0;
    this.slow[i] = 0;
  }

  /* ---------------------------------------------------------------- 10 Hz decisions */

  think(dt: number, targets: readonly Target[], n: number): void {
    this.beat++;
    let here = 0;
    for (let t = 0; t < n; t++) {
      const p = targets[t] as Target;
      if (Math.hypot(p.x - (this.homeX[this.squad] as number), p.y - (this.homeY[this.squad] as number)) < LEASH) here++;
    }
    this.lone = here < 2;
    for (let i = 0; i < this.count; i++) {
      const mx = this.x[i] as number;
      const my = this.y[i] as number;
      let near = 1e9;
      for (let t = 0; t < n; t++) {
        const p = targets[t] as Target;
        const d = Math.abs(p.x - mx) + Math.abs(p.y - my);
        if (d < near) near = d;
      }
      this.active[i] = near < ACTIVE_RANGE * 1.4 ? 1 : 0;
      if (this.state[i] === MS.DEAD) {
        // Everyone counts down, so whoever is host when it ends performs the respawn.
        if ((this.dead[i] as number) < 1e6) {
          this.dead[i] = (this.dead[i] as number) - dt;
          const raid = i >= this.squad;
          if ((this.dead[i] as number) <= 0 && this.hosted[this.chunk[i] as number] && (raid ? this.surging : near > 13) && i < this.real) {
            this.x[i] = this.netX[i] = this.homeX[i] as number;
            this.y[i] = this.netY[i] = this.homeY[i] as number;
            this.wake(i);
          }
        }
        continue;
      }
      if (!this.active[i] || !this.runs(i)) continue;
      this.decide(i, targets, n);
    }
  }
  /** Phantoms are always simulated locally: nobody else can see them. */
  runs(i: number): boolean {
    return i >= this.real || this.hosted[this.chunk[i] as number] === 1;
  }

  private decide(i: number, targets: readonly Target[], n: number): void {
    const s = this.state[i] as number;
    if (s === MS.WIND || s === MS.STRIKE || s === MS.RECOVER || s === MS.STUN) return;
    const d = this.def(i);
    const mx = this.x[i] as number;
    const my = this.y[i] as number;
    const fauna = d.fauna;

    // Incense pulls beasts and scatters the fog's own.
    const lure = this.lureNear(mx, my);
    if (lure >= 0 && this.kind[i] !== DRAKE) {
      const lx = this.zones.x[lure] as number;
      const ly = this.zones.y[lure] as number;
      if (fauna) {
        this.state[i] = MS.ROAM;
        this.aimX[i] = lx + (hash2(i, 1, 7) - 0.5) * 2;
        this.aimY[i] = ly + (hash2(i, 2, 7) - 0.5) * 2;
        return;
      }
      if (i < this.real) {
        this.flee(i, lx, ly);
        return;
      }
    }

    let best = -1;
    let bestD = 1e9;
    const held = this.target[i] as number;
    for (let t = 0; t < n; t++) {
      const p = targets[t] as Target;
      if (p.down) continue;
      if (this.world.flagsAt(p.x, p.y) & F.SAFE && i < this.real) continue;
      const dist = Math.hypot(p.x - mx, p.y - my);
      if (dist >= bestD) continue;
      let range = d.detect;
      if (this.kind[i] === UNBOUND && p.marked) range *= 1.45;
      if (this.kind[i] === DRAKE && lure >= 0) range = 18;
      // Once roused, a creature is harder to lose.
      if (held === t && s === MS.CHASE) range = range * 1.6 + 1.5;
      if (!detected(dist, range, p.noise, p.lantern, d.id, p.veiled)) continue;
      if (dist > 2.5 && held !== t && i < this.real && !this.world.sightline(mx, my, p.x, p.y)) continue;
      best = t;
      bestD = dist;
    }
    this.target[i] = best;

    if (best < 0) {
      if (s === MS.CHASE || s === MS.FLEE) {
        this.state[i] = d.temper === 'ambush' ? MS.LURK : MS.IDLE;
        this.timer[i] = 1.2;
      }
      return;
    }
    const p = targets[best] as Target;
    if (d.temper === 'flee') {
      this.flee(i, p.x, p.y);
      return;
    }
    if (d.temper === 'calm') return;
    // Enough of its kind are dead, so what's left of a breach breaks and runs.
    if (!this.surging && i >= this.squad && i < this.real) {
      this.flee(i, p.x, p.y);
      return;
    }
    if (i < this.real && Math.hypot(mx - (this.homeX[i] as number), my - (this.homeY[i] as number)) > LEASH) {
      this.target[i] = -1;
      this.state[i] = MS.ROAM;
      this.aimX[i] = this.homeX[i] as number;
      this.aimY[i] = this.homeY[i] as number;
      this.timer[i] = 5;
      return;
    }
    if (s === MS.ROAM && (this.timer[i] as number) > 3) return;
    this.state[i] = MS.CHASE;
    this.aimX[i] = p.x;
    this.aimY[i] = p.y;
    const reach = d.reach + (d.temper === 'charge' ? 2.2 : 0);
    if (bestD <= reach && (this.wait[i] as number) <= 0 && this.crowd(best) < (this.lone && i >= this.squad && i < this.real ? 1 : MAX_CROWD)) {
      this.wait[i] = BREATHER;
      this.state[i] = MS.WIND;
      this.timer[i] = TELEGRAPH + (d.temper === 'charge' ? 0.15 : 0);
      this.left[i] = p.x < mx ? 1 : 0;
    }
  }
  /** How many creatures are in the middle of an attack on this target. */
  private crowd(t: number): number {
    let n = 0;
    for (let j = 0; j < this.real; j++) {
      const s = this.state[j];
      if (this.active[j] && this.target[j] === t && (s === MS.WIND || s === MS.STRIKE || s === MS.RECOVER)) n++;
    }
    return n;
  }
  private lureNear(x: number, y: number): number {
    return this.zones.at('lure', x, y);
  }
  private flee(i: number, fx: number, fy: number): void {
    const dx = (this.x[i] as number) - fx;
    const dy = (this.y[i] as number) - fy;
    const l = Math.hypot(dx, dy) || 1;
    this.state[i] = MS.FLEE;
    this.timer[i] = 1.4;
    this.aimX[i] = (this.x[i] as number) + (dx / l) * 7;
    this.aimY[i] = (this.y[i] as number) + (dy / l) * 7;
  }

  /* ---------------------------------------------------------------- 60 Hz movement */

  step(dt: number, targets: readonly Target[]): void {
    for (let i = 0; i < this.count; i++) {
      if ((this.flash[i] as number) > 0) this.flash[i] = (this.flash[i] as number) - dt;
      if (!this.active[i] || this.state[i] === MS.DEAD) continue;
      if (!this.runs(i)) {
        this.follow(i, dt);
        continue;
      }
      if ((this.wait[i] as number) > 0) this.wait[i] = (this.wait[i] as number) - dt;
      if ((this.slow[i] as number) > 0) this.slow[i] = (this.slow[i] as number) - dt;
      const t = (this.timer[i] = (this.timer[i] as number) - dt);
      const d = this.def(i);
      this.speed[i] = 0;
      switch (this.state[i]) {
        case MS.IDLE:
          if (t <= 0) {
            const r = hash2(i, this.beat, 91);
            const a = hash2(i, this.beat, 92) * Math.PI * 2;
            this.state[i] = MS.ROAM;
            this.aimX[i] = (this.homeX[i] as number) + Math.cos(a) * (1 + r * 4.5);
            this.aimY[i] = (this.homeY[i] as number) + Math.sin(a) * (1 + r * 3.5);
            this.timer[i] = 2.6;
          }
          break;
        case MS.ROAM:
          if (t <= 0 || this.go(i, dt, d.speed * 0.38)) this.rest(i);
          break;
        case MS.FLEE:
          if (t <= 0 || this.go(i, dt, d.speed)) this.rest(i);
          break;
        case MS.CHASE: {
          const p = targets[this.target[i] as number];
          if (p) {
            this.aimX[i] = p.x;
            this.aimY[i] = p.y;
          }
          if (p && (this.wait[i] as number) > 0 && d.temper !== 'swarm') {
            // Between attacks it circles out of reach, which leaves room to answer.
            const a = Math.atan2((this.y[i] as number) - p.y, (this.x[i] as number) - p.x) + (i & 1 ? 0.5 : -0.5);
            this.aimX[i] = p.x + Math.cos(a) * (d.reach + 1.1);
            this.aimY[i] = p.y + Math.sin(a) * (d.reach + 1.1);
          }
          if (d.temper === 'swarm') {
            this.aimX[i] = (this.aimX[i] as number) + Math.cos(t * 5 + i) * 1.6;
            this.aimY[i] = (this.aimY[i] as number) + Math.sin(t * 6 + i) * 1.2;
          }
          this.go(i, dt, d.speed);
          break;
        }
        case MS.WIND:
          if (t <= 0) {
            this.state[i] = MS.STRIKE;
            this.timer[i] = ACTIVE + (d.temper === 'charge' ? 0.22 : 0);
            this.lunge(i, targets);
          }
          break;
        case MS.STRIKE:
          if (d.temper === 'charge') {
            this.go(i, dt, d.speed * 2.4);
            this.connect(i, targets);
          }
          if (t <= 0) {
            this.state[i] = MS.RECOVER;
            this.timer[i] = RECOVERY + (d.temper === 'charge' ? 0.5 : 0.1);
          }
          break;
        case MS.RECOVER:
        case MS.STUN:
          if (t <= 0) this.state[i] = this.target[i] as number >= 0 ? MS.CHASE : MS.IDLE;
          break;
      }
      this.netX[i] = this.x[i] as number;
      this.netY[i] = this.y[i] as number;
    }
  }

  private rest(i: number): void {
    this.state[i] = MS.IDLE;
    this.timer[i] = 1.5 + hash2(i, this.beat, 5) * 4;
  }

  private lunge(i: number, targets: readonly Target[]): void {
    const p = targets[this.target[i] as number];
    if (!p) return;
    const dx = p.x - (this.x[i] as number);
    const dy = p.y - (this.y[i] as number);
    const l = Math.hypot(dx, dy) || 1;
    // A charge overshoots along the line it committed to. Side-stepping beats it.
    this.aimX[i] = (this.x[i] as number) + (dx / l) * (l + 1.4);
    this.aimY[i] = (this.y[i] as number) + (dy / l) * (l + 1.4);
    if (this.def(i).temper !== 'charge') this.connect(i, targets);
  }
  private connect(i: number, targets: readonly Target[]): void {
    const p = targets[this.target[i] as number];
    if (!p || p.down) return;
    const d = this.def(i);
    if (Math.hypot(p.x - (this.x[i] as number), p.y - (this.y[i] as number)) > d.reach + 0.4) return;
    if (d.temper === 'charge') this.timer[i] = 0;
    if (i >= this.real) {
      this.vanish(i);
    }
    const soft = this.lone && i >= this.squad && i < this.real ? LONE : 1;
    this.onStrike(i, p, d.damage * soft, d.dread * soft);
  }

  /** Walks toward the aim point, sliding along obstacles. Returns true on arrival. */
  private go(i: number, dt: number, speed: number): boolean {
    const dx = (this.aimX[i] as number) - (this.x[i] as number);
    const dy = (this.aimY[i] as number) - (this.y[i] as number);
    const l = Math.hypot(dx, dy);
    if (l < 0.25) return true;
    const v = speed * ((this.slow[i] as number) > 0 ? 0.45 : 1);
    const k = Math.min(1, (v * dt) / l);
    const ox = this.x[i] as number;
    const oy = this.y[i] as number;
    let nx = ox + dx * k;
    let ny = oy + dy * k;
    if (!this.can(i, nx, ny)) {
      if (this.can(i, nx, oy)) ny = oy;
      else if (this.can(i, ox, ny)) nx = ox;
      else {
        // Blocked on both axes: try to round the corner.
        const s = (i & 1) === 0 ? 1 : -1;
        nx = ox - (dy / l) * v * dt * s;
        ny = oy + (dx / l) * v * dt * s;
        if (!this.can(i, nx, ny)) return this.state[i] === MS.ROAM || this.state[i] === MS.FLEE;
      }
    }
    if (Math.abs(nx - ox) > 0.002) this.left[i] = nx < ox ? 1 : 0;
    this.x[i] = nx;
    this.y[i] = ny;
    this.speed[i] = v;
    this.gait[i] = (this.gait[i] as number) + v * dt;
    return false;
  }
  private can(i: number, x: number, y: number): boolean {
    const f = this.world.flagsAt(x, y);
    if (f & F.SOLID) return false;
    if (i >= this.real) return true;
    if (f & F.SAFE) return false;
    const water = (f & F.WATER) !== 0;
    const k = this.kind[i];
    if (k === CARP) return water;
    if (k === STAG && (water || this.world.terrainAt(x, y) === T.SCAR)) return false;
    return this.zones.at('ward', x, y) < 0 || this.zones.at('ward', this.x[i] as number, this.y[i] as number) >= 0;
  }

  /* ---------------------------------------------------------------- damage */

  /** Applies a blow. Returns true when it kills. */
  damage(i: number, amount: number, stun: number, slow: number, fromX: number, fromY: number): boolean {
    if (this.state[i] === MS.DEAD) return false;
    this.hp[i] = (this.hp[i] as number) - amount;
    if (amount > 0) this.flash[i] = 0.14;
    if (slow > 0) this.slow[i] = Math.max(this.slow[i] as number, slow);
    if ((this.hp[i] as number) <= 0) {
      this.kill(i);
      return true;
    }
    if (stun > 0) {
      this.state[i] = MS.STUN;
      this.timer[i] = stun;
    } else if (this.state[i] === MS.LURK || this.state[i] === MS.IDLE || this.state[i] === MS.ROAM) {
      this.state[i] = this.def(i).temper === 'flee' ? MS.FLEE : MS.CHASE;
      this.timer[i] = 1;
    }
    if (amount > 0) {
      const dx = (this.x[i] as number) - fromX;
      const dy = (this.y[i] as number) - fromY;
      const l = Math.hypot(dx, dy) || 1;
      const nx = (this.x[i] as number) + (dx / l) * 0.18;
      const ny = (this.y[i] as number) + (dy / l) * 0.18;
      if (this.can(i, nx, ny)) {
        this.x[i] = nx;
        this.y[i] = ny;
      }
    }
    return false;
  }
  kill(i: number): void {
    this.hp[i] = 0;
    this.state[i] = MS.DEAD;
    this.dead[i] = i < this.squad ? RESPAWN : i < this.real ? SQUAD_RESPAWN : Infinity;
    this.target[i] = -1;
  }
  lookAt(i: number, x: number, y: number): void {
    if (this.state[i] === MS.LURK || this.state[i] === MS.IDLE || this.state[i] === MS.ROAM) {
      this.state[i] = MS.CHASE;
      this.aimX[i] = x;
      this.aimY[i] = y;
    }
  }

  /* ---------------------------------------------------------------- breaches */

  /** Stands the squad round a rift. Every peer does this for the same breach, so the slots match. */
  muster(x: number, y: number): void {
    const chunk = this.world.chunkIndex(x, y);
    this.surging = true;
    for (let i = this.squad; i < this.real; i++) {
      const a = ((i - this.squad) / SQUAD.length) * Math.PI * 2;
      let r = 3.2;
      while (r > 0.6 && this.world.blocked(x + Math.cos(a) * r, y + Math.sin(a) * r, 0.4)) r -= 0.4;
      this.chunk[i] = chunk;
      this.x[i] = this.homeX[i] = this.netX[i] = this.aimX[i] = x + Math.cos(a) * r;
      this.y[i] = this.homeY[i] = this.netY[i] = this.aimY[i] = y + Math.sin(a) * r;
      this.wake(i);
    }
  }
  disband(): void {
    this.surging = false;
    for (let i = this.squad; i < this.real; i++) {
      this.state[i] = MS.DEAD;
      this.dead[i] = Infinity;
    }
  }

  /* ---------------------------------------------------------------- phantoms */

  /** Puts a hallucination at a point. Does nothing when every slot is busy. */
  haunt(x: number, y: number): boolean {
    for (let i = this.real; i < this.count; i++) {
      if (this.state[i] !== MS.DEAD) continue;
      this.x[i] = x;
      this.y[i] = y;
      this.hp[i] = 1;
      this.state[i] = MS.CHASE;
      this.timer[i] = 9;
      this.active[i] = 1;
      this.target[i] = 0;
      return true;
    }
    return false;
  }
  vanish(i: number): void {
    this.state[i] = MS.DEAD;
    this.dead[i] = Infinity;
  }

  /* ---------------------------------------------------------------- network */

  private follow(i: number, dt: number): void {
    const dx = (this.netX[i] as number) - (this.x[i] as number);
    const dy = (this.netY[i] as number) - (this.y[i] as number);
    const l = Math.hypot(dx, dy);
    if (l > 5) {
      this.x[i] = this.netX[i] as number;
      this.y[i] = this.netY[i] as number;
      return;
    }
    const k = Math.min(1, dt * 9);
    this.x[i] = (this.x[i] as number) + dx * k;
    this.y[i] = (this.y[i] as number) + dy * k;
    this.speed[i] = l > 0.03 ? this.def(i).speed * 0.7 : 0;
    this.gait[i] = (this.gait[i] as number) + l * k;
  }
  /** Applies one record from the chunk host. */
  receive(i: number, chunk: number, x: number, y: number, hp01: number, state: number): void {
    if (i >= this.real || this.chunk[i] !== chunk || this.hosted[chunk]) return;
    const s = state & 0x0f;
    if (s > MS.LURK) return;
    const was = this.state[i];
    this.left[i] = state & FACE_LEFT ? 1 : 0;
    this.hp[i] = clamp(hp01, 0, 1) * this.def(i).hp;
    this.netX[i] = x;
    this.netY[i] = y;
    this.state[i] = s;
    if (s === MS.DEAD && was !== MS.DEAD) this.dead[i] = i < this.squad ? RESPAWN : SQUAD_RESPAWN;
    else if (was === MS.DEAD && s !== MS.DEAD) {
      this.x[i] = x;
      this.y[i] = y;
    }
    // Give timed states a deadline, in case this peer becomes the host mid-swing.
    if (was !== s) this.timer[i] = s === MS.WIND ? TELEGRAPH : s === MS.STRIKE ? ACTIVE : s === MS.RECOVER ? RECOVERY : 1;
  }
  /** True when this creature differs enough from what was last sent. Marks it as sent. */
  changed(i: number, keyframe: boolean): boolean {
    const st = this.wire(i);
    const moved = Math.abs((this.x[i] as number) - (this.sentX[i] as number)) + Math.abs((this.y[i] as number) - (this.sentY[i] as number)) > 0.03;
    if (!keyframe && !moved && st === this.sentS[i] && this.hp[i] === this.sentH[i]) return false;
    this.sentX[i] = this.x[i] as number;
    this.sentY[i] = this.y[i] as number;
    this.sentS[i] = st;
    this.sentH[i] = this.hp[i] as number;
    return true;
  }
  wire(i: number): number {
    return (this.state[i] as number) | (this.left[i] ? FACE_LEFT : 0);
  }
}
