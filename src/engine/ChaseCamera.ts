/** The camera that walks behind the traveller. */
import { PerspectiveCamera } from 'three';
import { clamp } from '../game/constants.ts';
import { F } from '../game/terrain.ts';
import type { World } from '../game/World.ts';
import type { Relief } from './Relief.ts';

const NEAR = 1.6;
const FAR = 11;

export class ChaseCamera {
  readonly cam = new PerspectiveCamera(52, 1, 0.12, 220);
  /** Compass direction of the view: 0 looks along +Z (south), PI looks north. */
  yaw = Math.PI;
  /** Downward tilt in radians. */
  pitch = 0.24;
  /** Distance asked for with the wheel. */
  want = 4.9;
  private dist = 4.9;
  private side = 0;
  private fx = 0;
  private fy = 0;
  private fz = 0;
  private fresh = true;
  /** Seconds since the player last turned the view. */
  private hands = 9;
  private readonly world: World;
  private readonly relief: Relief;

  constructor(world: World, relief: Relief) {
    this.world = world;
    this.relief = relief;
  }

  orbit(dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    this.yaw -= dx;
    this.pitch = clamp(this.pitch + dy, -0.32, 1.25);
    this.hands = 0;
  }
  zoom(k: number): void {
    this.want = clamp(this.want * Math.exp(k), NEAR, FAR);
  }
  /** How far the eye is from the traveller right now. */
  get gap(): number {
    return this.dist;
  }
  snap(): void {
    this.fresh = true;
  }
  /** Eases round behind a walker who is not steering the view themselves. */
  follow(heading: number, amount: number, dt: number): void {
    this.hands += dt;
    if (this.hands < 1.6 || amount <= 0) return;
    let d = (heading - this.yaw) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    // Walking toward the camera means just that; do not spin round.
    if (Math.abs(d) > 2.5) return;
    this.yaw += d * (1 - Math.exp(-dt * amount));
  }

  /** How far back the eye can go from a point before it meets earth or a wall. */
  private clear(ox: number, oz: number, dx: number, dy: number, dz: number, h: number): number {
    for (let d = 0; d <= this.want; d += 0.2) {
      const px = ox + dx * d;
      const pz = oz + dz * d;
      const py = this.fy + dy * d;
      if (d > 0.3 && py < this.relief.at(px, pz) + 0.25) return d - 0.35;
      if (py < 4.8 + h && (this.wall(px + 0.28, pz) || this.wall(px - 0.28, pz) || this.wall(px, pz + 0.28) || this.wall(px, pz - 0.28))) return d - 0.25;
    }
    return this.want;
  }
  private wall(x: number, y: number): boolean {
    return (this.world.flagsAt(x, y) & F.OPAQUE) !== 0;
  }

  update(dt: number, x: number, h: number, y: number, shake: number, time: number, head = 1.52): void {
    const k = this.fresh ? 1 : 1 - Math.exp(-dt * 14);
    const kh = this.fresh ? 1 : 1 - Math.exp(-dt * 8);
    this.fx += (x - this.fx) * k;
    this.fz += (y - this.fz) * k;
    this.fy += (h + head - this.fy) * kh;
    const cp = Math.cos(this.pitch);
    const dx = -Math.sin(this.yaw) * cp;
    const dz = -Math.cos(this.yaw) * cp;
    const dy = Math.sin(this.pitch);
    // Over the right shoulder, less so when far out.
    const reach = 0.42 * clamp(1.5 - this.want / 8, 0.2, 1);
    let free = this.want;
    // A wall at the shoulder pushes the eye back in line before it is pulled forward.
    let side = 0;
    let best = -1;
    for (let s = 2; s >= -2; s--) {
      const off = (reach * s) / 2;
      const d = this.clear(this.fx - Math.cos(this.yaw) * off, this.fz + Math.sin(this.yaw) * off, dx, dy, dz, h);
      if (d > best + 0.4) {
        best = d;
        side = off;
      }
      if (best >= this.want) break;
    }
    free = Math.max(0.2, best);
    this.side += (side - this.side) * (this.fresh ? 1 : 1 - Math.exp(-dt * 6));
    const ox = this.fx - Math.cos(this.yaw) * this.side;
    const oz = this.fz + Math.sin(this.yaw) * this.side;
    // Pull in at once, let out gently.
    this.dist += (free - this.dist) * (this.fresh ? 1 : 1 - Math.exp(-dt * (free < this.dist ? 22 : 3.2)));
    this.fresh = false;
    const j = shake * 0.055;
    const c = this.cam;
    c.position.set(ox + dx * this.dist, this.fy + dy * this.dist, oz + dz * this.dist);
    c.lookAt(ox - dx * 4, this.fy - dy * 4, oz - dz * 4);
    if (j > 0) {
      c.position.x += Math.sin(time * 71) * j;
      c.position.y += Math.sin(time * 87 + 1) * j;
      c.rotation.z += Math.sin(time * 63 + 2) * j * 0.25;
    }
    c.updateMatrixWorld();
  }
}
