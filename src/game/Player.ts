/** The local traveller: movement, vitals and status timers. Predicted here, checked by the room host. */
import {
  NOISE_CROUCH, NOISE_SPRINT, NOISE_WALK, PLAYER_RADIUS, REVIVE_WINDOW, SPEED_CROUCH, SPEED_MULE, SPEED_SPRINT, SPEED_WALK, clamp,
} from './constants.ts';
import { SKILLS } from './content/skills.ts';
import { F } from './terrain.ts';
import type { World } from './World.ts';
import type { Character } from './character.ts';
import { maxVitality } from './character.ts';

const TRAIL = 48;

export class Player {
  x: number;
  y: number;
  /** Position one step ago, for render interpolation. */
  px: number;
  py: number;
  dir = 0;
  /** Exact facing in radians: 0 is south, a quarter turn is east. `dir` is its coarse form for the wire. */
  heading = 0;
  gait = 0;
  speed = 0;
  crouch = false;
  sprint = false;
  lantern = true;
  vitality: number;
  composure: number;
  max: number;
  noise = 0;

  veil = 0;
  parched = 0;
  tongue = 0;
  brace = 0;
  invulnerable = 0;
  hurtFlash = 0;
  /** Seconds left to be revived, or -1 while standing. */
  down = -1;

  safe = false;
  water = false;
  indoors = false;
  warm = false;

  /** Skill being performed, or -1. */
  casting = -1;
  castT = 0;
  fired = false;
  aimX = 0;
  aimY = 1;
  aimQ = 1;
  readonly cd = new Float32Array(SKILLS.length);
  quickCd = 0;

  mule = false;
  muleX = 0;
  muleY = 0;
  muleGait = 0;
  muleLeft = false;
  private readonly tx = new Float32Array(TRAIL);
  private readonly ty = new Float32Array(TRAIL);
  private trailN = 0;
  private readonly world: World;

  constructor(world: World, l: Character) {
    this.world = world;
    this.max = maxVitality(l);
    this.x = this.px = l.x;
    this.y = this.py = l.y;
    this.vitality = Math.min(l.vitality, this.max);
    this.composure = l.composure;
    if (world.blocked(this.x, this.y, PLAYER_RADIUS)) this.unstick();
    this.setMule(l.crates > 0);
  }

  /** Steps out of anything solid, looking in widening rings. */
  unstick(): void {
    for (let r = 0.5; r < 14; r += 0.5) {
      for (let a = 0; a < 16; a++) {
        const nx = this.x + Math.cos((a / 16) * Math.PI * 2) * r;
        const ny = this.y + Math.sin((a / 16) * Math.PI * 2) * r;
        if (!this.world.blocked(nx, ny, PLAYER_RADIUS) && this.world.flagsAt(nx, ny) & F.REACH) {
          this.teleport(nx, ny);
          return;
        }
      }
    }
  }
  teleport(x: number, y: number): void {
    this.x = this.px = x;
    this.y = this.py = y;
    this.trailN = 0;
    this.muleX = x + 0.9;
    this.muleY = y + 0.3;
  }
  setMule(on: boolean): void {
    if (on && !this.mule) {
      this.muleX = this.x + 1;
      this.muleY = this.y + 0.3;
      this.trailN = 0;
    }
    this.mule = on;
  }

  get maxSpeed(): number {
    let v = this.crouch ? SPEED_CROUCH : this.sprint ? SPEED_SPRINT : SPEED_WALK;
    if (this.mule) v = Math.min(v, SPEED_MULE);
    if (this.water) v *= this.mule ? 0.5 : 0.74;
    if (this.parched > 0) v *= 0.82;
    if (this.casting >= 0) v *= 0.35;
    return v;
  }

  move(mx: number, my: number, sprint: boolean, dt: number): void {
    this.px = this.x;
    this.py = this.y;
    this.speed = 0;
    const f = this.world.flagsAt(this.x, this.y);
    this.water = (f & F.WATER) !== 0;
    this.safe = (f & F.SAFE) !== 0;
    if (this.down >= 0) return;
    const mag = Math.sqrt(mx * mx + my * my);
    this.sprint = sprint && !this.crouch && !this.mule && mag > 0.5 && this.parched <= 0;
    if (mag > 0.05) {
      const v = this.maxSpeed * Math.min(1, mag);
      const dx = (mx / mag) * v * dt;
      const dy = (my / mag) * v * dt;
      const ox = this.x;
      const oy = this.y;
      if (!this.world.blocked(ox + dx, oy, PLAYER_RADIUS)) this.x = ox + dx;
      if (!this.world.blocked(this.x, oy + dy, PLAYER_RADIUS)) this.y = oy + dy;
      const gone = Math.hypot(this.x - ox, this.y - oy);
      this.speed = gone / dt;
      this.gait += gone;
      if (this.casting < 0) this.face(mx, my);
    }
    const moving = this.speed > 0.2;
    this.noise = !moving ? 0.6 : this.crouch ? NOISE_CROUCH : this.sprint ? NOISE_SPRINT : NOISE_WALK;
    if (this.parched > 0) this.noise += 1.5;
    if (this.water && moving) this.noise += 1;
    if (this.mule) this.followMule(dt);
  }
  face(x: number, y: number): void {
    this.heading = Math.atan2(x, y);
    // Side views read better on diagonals, so they win ties.
    if (Math.abs(x) >= Math.abs(y) * 0.9) this.dir = x > 0 ? 2 : 3;
    else this.dir = y > 0 ? 0 : 1;
  }

  /** The mule walks the player's own trail, so it can never be led into a wall. */
  private followMule(dt: number): void {
    const last = this.trailN - 1;
    if (last < 0 || Math.hypot(this.x - (this.tx[last] as number), this.y - (this.ty[last] as number)) > 0.4) {
      if (this.trailN === TRAIL) this.shift(1);
      this.tx[this.trailN] = this.x;
      this.ty[this.trailN] = this.y;
      this.trailN++;
    }
    if (Math.hypot(this.x - this.muleX, this.y - this.muleY) < 1.5 || this.trailN === 0) return;
    const gx = this.tx[0] as number;
    const gy = this.ty[0] as number;
    const dx = gx - this.muleX;
    const dy = gy - this.muleY;
    const l = Math.hypot(dx, dy);
    const v = Math.max(SPEED_MULE * 1.15, this.speed * 1.1) * dt;
    if (l <= v) {
      this.muleX = gx;
      this.muleY = gy;
      this.shift(1);
    } else {
      this.muleX += (dx / l) * v;
      this.muleY += (dy / l) * v;
      this.muleGait += v;
      if (Math.abs(dx) > 0.05) this.muleLeft = dx < 0;
    }
  }
  private shift(n: number): void {
    this.tx.copyWithin(0, n);
    this.ty.copyWithin(0, n);
    this.trailN -= n;
  }

  /** Counts every status timer down. */
  timers(dt: number): void {
    if (this.veil > 0) this.veil -= dt;
    if (this.parched > 0) this.parched -= dt;
    if (this.tongue > 0) this.tongue -= dt;
    if (this.brace > 0) this.brace -= dt;
    if (this.invulnerable > 0) this.invulnerable -= dt;
    if (this.hurtFlash > 0) this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.4);
    if (this.quickCd > 0) this.quickCd -= dt;
    for (let i = 0; i < this.cd.length; i++) if ((this.cd[i] as number) > 0) this.cd[i] = (this.cd[i] as number) - dt;
    if (this.down > 0) this.down = Math.max(0, this.down - dt);
  }

  /** A level gained: more Vitality, and all of it back. */
  grow(l: Character): void {
    this.max = maxVitality(l);
    if (this.down < 0) this.vitality = this.max;
  }
  /** Takes a blow. Returns the vitality actually lost. */
  hurt(damage: number, dread: number): number {
    if (this.down >= 0 || this.invulnerable > 0) return 0;
    const d = damage * (this.brace > 0 ? 0.3 : 1);
    this.vitality = Math.max(0, this.vitality - d);
    this.composure = clamp(this.composure - dread * (this.brace > 0 ? 0.5 : 1), 0, 100);
    this.hurtFlash = Math.min(1, 0.4 + d / 40);
    if (this.vitality <= 0) this.fall();
    return d;
  }
  fall(): void {
    this.down = REVIVE_WINDOW;
    this.casting = -1;
    this.crouch = false;
  }
  stand(vitality: number): void {
    this.down = -1;
    this.vitality = Math.min(this.max, vitality);
    this.invulnerable = 2.5;
  }
  mend(vitality: number, composure: number): void {
    if (this.down >= 0) return;
    this.vitality = clamp(this.vitality + vitality, 0, this.max);
    this.composure = clamp(this.composure + composure, 0, 100);
  }
}
