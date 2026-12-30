/**
 * A small mesh kit. Everything solid in the game is made here from lofts, boxes, turned profiles and leaves.
 * One Shape becomes one geometry, so a whole house or a whole person is a single draw.
 */
import { BufferAttribute, BufferGeometry, Color, Matrix4, Vector3 } from 'three';
import { LAYER_SIZE } from './ProceduralTextures.ts';
import type { C3 } from '../game/content/looks.ts';
import { hash2 } from './Prng.ts';

export interface Ring {
  x?: number;
  y: number;
  z?: number;
  /** Half width and half depth. */
  a: number;
  b: number;
  /** Bones this ring follows: mostly `bone`, by `w` toward `bone2`. */
  bone?: number;
  bone2?: number;
  w?: number;
  c?: C3;
}
export interface LoftOpts {
  seg?: number;
  /** Angles in radians. 0 points along +X, a quarter turn along +Z. Leaving part of the circle out makes an open shell. */
  from?: number;
  to?: number;
  capStart?: boolean;
  capEnd?: boolean;
  /** Scales the radius at an angle on ring `i`. */
  fold?: (angle: number, i: number) => number;
  /** 2 is an ellipse; higher numbers square it off. */
  sq?: number;
  /** Bone chosen by angle, for skirts split between two legs. */
  rig?: (angle: number, i: number) => readonly [number, number, number] | null;
}

const tmp = new Vector3();
const colour = new Color();

export class Shape {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly uv: number[] = [];
  private readonly mat: number[] = [];
  private readonly skinI: number[] = [];
  private readonly skinW: number[] = [];
  private readonly index: number[] = [];
  private readonly stack: Matrix4[] = [];
  private m = new Matrix4();
  private r = 0.5;
  private g = 0.5;
  private b = 0.5;
  private layer = 0;
  private glow = 0;
  private sway = 0;
  private bone = 0;
  private bone2 = 0;
  private w2 = 0;
  /** Darkens colour toward the ground, which stands in for contact shade. */
  private ao: readonly [number, number, number] | null = null;

  /* ---------------------------------------------------------------- pen */

  paint(c: C3, layer?: number, k = 1): this {
    colour.setRGB((c[0] * k) / 255, (c[1] * k) / 255, (c[2] * k) / 255, 'srgb');
    this.r = colour.r;
    this.g = colour.g;
    this.b = colour.b;
    if (layer !== undefined) this.layer = layer;
    this.glow = 0;
    return this;
  }
  /** Makes what follows shine with its own light. */
  lit(k: number): this {
    this.glow = k;
    return this;
  }
  /** How far the wind moves what follows, in metres. */
  wind(k: number): this {
    this.sway = k;
    return this;
  }
  on(bone: number, bone2 = bone, w = 0): this {
    this.bone = bone;
    this.bone2 = bone2;
    this.w2 = w;
    return this;
  }
  shade(y0: number, y1: number, k: number): this {
    this.ao = [y0, y1, k];
    return this;
  }
  noShade(): this {
    this.ao = null;
    return this;
  }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1): this {
    this.stack.push(this.m.clone());
    const t = new Matrix4().makeTranslation(x, y, z);
    if (ry) t.multiply(new Matrix4().makeRotationY(ry));
    if (rx) t.multiply(new Matrix4().makeRotationX(rx));
    if (rz) t.multiply(new Matrix4().makeRotationZ(rz));
    if (s !== 1) t.multiply(new Matrix4().makeScale(s, s, s));
    this.m = this.m.clone().multiply(t);
    return this;
  }
  /** Scales unevenly around the current origin. */
  stretch(x: number, y: number, z: number): this {
    this.stack.push(this.m.clone());
    this.m = this.m.clone().multiply(new Matrix4().makeScale(x, y, z));
    return this;
  }
  pop(): this {
    this.m = this.stack.pop() ?? new Matrix4();
    return this;
  }

  /* ---------------------------------------------------------------- vertices */

  private vert(x: number, y: number, z: number, u: number, v: number): number {
    tmp.set(x, y, z).applyMatrix4(this.m);
    const i = this.pos.length / 3;
    this.pos.push(tmp.x, tmp.y, tmp.z);
    this.nor.push(0, 0, 0);
    let k = 1;
    if (this.ao) {
      const [y0, y1, d] = this.ao;
      const t = Math.min(1, Math.max(0, (tmp.y - y0) / (y1 - y0)));
      k = d + (1 - d) * t * (2 - t);
    }
    this.col.push(this.r * k, this.g * k, this.b * k);
    this.uv.push(u, v);
    this.mat.push(this.layer, this.glow, this.sway);
    this.skinI.push(this.bone, this.bone2, 0, 0);
    this.skinW.push(1 - this.w2, this.w2, 0, 0);
    return i;
  }
  /** Adds the face normal to three vertices, weighted by area. */
  private tri(a: number, b: number, c: number): void {
    const p = this.pos;
    const n = this.nor;
    const ax = p[a * 3] as number;
    const ay = p[a * 3 + 1] as number;
    const az = p[a * 3 + 2] as number;
    const ux = (p[b * 3] as number) - ax;
    const uy = (p[b * 3 + 1] as number) - ay;
    const uz = (p[b * 3 + 2] as number) - az;
    const vx = (p[c * 3] as number) - ax;
    const vy = (p[c * 3 + 1] as number) - ay;
    const vz = (p[c * 3 + 2] as number) - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      n[i * 3] = (n[i * 3] as number) + nx;
      n[i * 3 + 1] = (n[i * 3 + 1] as number) + ny;
      n[i * 3 + 2] = (n[i * 3 + 2] as number) + nz;
    }
    this.index.push(a, b, c);
  }
  private same(a: number, b: number): void {
    const n = this.nor;
    for (let k = 0; k < 3; k++) {
      const s = (n[a * 3 + k] as number) + (n[b * 3 + k] as number);
      n[a * 3 + k] = n[b * 3 + k] = s;
    }
  }

  /* ---------------------------------------------------------------- solids */

  /** Skins a tube over a run of rings. The workhorse: limbs, bodies, trunks, cloaks, roofs of tents. */
  loft(rings: readonly Ring[], o: LoftOpts = {}): this {
    const seg = o.seg ?? 12;
    const from = o.from ?? 0;
    const to = o.to ?? Math.PI * 2;
    const closed = Math.abs(to - from - Math.PI * 2) < 1e-4;
    const size = LAYER_SIZE[this.layer] ?? 1;
    const exp = 2 / (o.sq ?? 2);
    let girth = 0;
    for (const r of rings) girth = Math.max(girth, (r.a + r.b) * 0.5);
    const wraps = Math.max(1, Math.round((girth * (to - from)) / size));
    const first = this.pos.length / 3;
    const t = new Vector3();
    const ux = new Vector3();
    const vx = new Vector3();
    const was = new Vector3();
    const heading = new Vector3(0, 1, 0);
    let run = 0;
    const keep: [number, number, number] = [this.bone, this.bone2, this.w2];
    const ink: [number, number, number] = [this.r, this.g, this.b];
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i] as Ring;
      const p = rings[Math.max(0, i - 1)] as Ring;
      const n = rings[Math.min(rings.length - 1, i + 1)] as Ring;
      t.set((n.x ?? 0) - (p.x ?? 0), n.y - p.y, (n.z ?? 0) - (p.z ?? 0));
      if (t.lengthSq() < 1e-9) {
        // Rings stacked on one spot take their direction from the next that moves, or from the last.
        if (i > 0) t.copy(heading);
        else t.set(0, 1, 0);
        for (let q = i + 1; i === 0 && q < rings.length; q++) {
          const m = rings[q] as Ring;
          heading.set((m.x ?? 0) - (r.x ?? 0), m.y - r.y, (m.z ?? 0) - (r.z ?? 0));
          if (heading.lengthSq() > 1e-9) {
            t.copy(heading);
            break;
          }
        }
      }
      t.normalize();
      heading.copy(t);
      if (i > 0) run += Math.hypot((r.x ?? 0) - (p.x ?? 0), r.y - p.y, (r.z ?? 0) - (p.z ?? 0));
      // Each ring carries its frame on from the last, so a tube may turn or fold back without twisting.
      const along = i > 0 ? ux.dot(t) : 1;
      if (Math.abs(along) > 0.95) {
        ux.set(Math.abs(t.x) < 0.92 ? 1 : 0, 0, Math.abs(t.x) < 0.92 ? 0 : 1);
        ux.addScaledVector(t, -ux.dot(t)).normalize();
        vx.crossVectors(ux, t);
        // A quarter turn round the ring is always the front of an upright tube and the top of a level one.
        if ((Math.abs(vx.z) > Math.abs(vx.y) + 1e-6 ? vx.z : vx.y) < 0) vx.negate();
      } else {
        ux.addScaledVector(t, -along).normalize();
        was.copy(vx);
        vx.crossVectors(ux, t);
        if (vx.dot(was) < 0) vx.negate();
      }
      if (r.bone !== undefined) {
        this.bone = r.bone;
        this.bone2 = r.bone2 ?? r.bone;
        this.w2 = r.w ?? 0;
      }
      if (r.c) this.paint(r.c);
      for (let j = 0; j <= seg; j++) {
        const ang = from + ((to - from) * j) / seg;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const k = o.fold ? o.fold(ang, i) : 1;
        const pa = Math.sign(c) * Math.abs(c) ** exp * r.a * k;
        const pb = Math.sign(s) * Math.abs(s) ** exp * r.b * k;
        const b = o.rig?.(ang, i);
        if (b) [this.bone, this.bone2, this.w2] = b;
        this.vert((r.x ?? 0) + ux.x * pa + vx.x * pb, r.y + ux.y * pa + vx.y * pb, (r.z ?? 0) + ux.z * pa + vx.z * pb, (j / seg) * wraps, run / size);
      }
    }
    const w = seg + 1;
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const a = first + i * w + j;
        this.tri(a, a + w, a + 1);
        this.tri(a + 1, a + w, a + w + 1);
      }
    }
    if (closed) for (let i = 0; i < rings.length; i++) this.same(first + i * w, first + i * w + seg);
    const cap = (i: number, flip: boolean): void => {
      const r = rings[i] as Ring;
      if (r.bone !== undefined) this.on(r.bone, r.bone2 ?? r.bone, r.w ?? 0);
      const mid = this.vert(r.x ?? 0, r.y, r.z ?? 0, 0.5, 0.5);
      for (let j = 0; j < seg; j++) {
        const a = first + i * w + j;
        if (flip) this.tri(mid, a, a + 1);
        else this.tri(mid, a + 1, a);
      }
    };
    if (o.capStart) cap(0, true);
    if (o.capEnd) cap(rings.length - 1, false);
    [this.bone, this.bone2, this.w2] = keep;
    [this.r, this.g, this.b] = ink;
    return this;
  }

  /** Tapered rod between two points. */
  rod(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r0: number, r1 = r0, seg = 7): this {
    return this.loft([{ x: x0, y: y0, z: z0, a: r0, b: r0 }, { x: x1, y: y1, z: z1, a: r1, b: r1 }], { seg, capStart: true, capEnd: true });
  }

  /** A flat-shaded quad, corners in order. */
  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], uw?: number, vh?: number): this {
    const size = LAYER_SIZE[this.layer] ?? 1;
    const w = (uw ?? Math.hypot((b[0] as number) - (a[0] as number), (b[1] as number) - (a[1] as number), (b[2] as number) - (a[2] as number))) / size;
    const h = (vh ?? Math.hypot((d[0] as number) - (a[0] as number), (d[1] as number) - (a[1] as number), (d[2] as number) - (a[2] as number))) / size;
    // Shift each face to its own part of the swatch, so repeated walls do not match.
    const o = hash2(this.pos.length, 7, 3);
    const i = this.vert(a[0] as number, a[1] as number, a[2] as number, o, 0);
    this.vert(b[0] as number, b[1] as number, b[2] as number, o + w, 0);
    this.vert(c[0] as number, c[1] as number, c[2] as number, o + w, h);
    this.vert(d[0] as number, d[1] as number, d[2] as number, o, h);
    this.tri(i, i + 1, i + 2);
    this.tri(i, i + 2, i + 3);
    return this;
  }
  face(a: readonly number[], b: readonly number[], c: readonly number[]): this {
    const size = LAYER_SIZE[this.layer] ?? 1;
    const i = this.vert(a[0] as number, a[1] as number, a[2] as number, 0, 0);
    this.vert(b[0] as number, b[1] as number, b[2] as number, ((b[0] as number) - (a[0] as number) + (b[2] as number) - (a[2] as number)) / size, 0);
    this.vert(c[0] as number, c[1] as number, c[2] as number, ((c[0] as number) - (a[0] as number) + (c[2] as number) - (a[2] as number)) / size, ((c[1] as number) - (a[1] as number)) / size);
    this.tri(i, i + 1, i + 2);
    return this;
  }
  /** Box standing on y, centred on x and z. `along` turns the grain to run along x. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, taper = 1, along = false): this {
    const a = w / 2;
    const c = d / 2;
    const at = a * taper;
    const ct = c * taper;
    const lo = [[x - a, y, z + c], [x + a, y, z + c], [x + a, y, z - c], [x - a, y, z - c]] as const;
    const hi = [[x - at, y + h, z + ct], [x + at, y + h, z + ct], [x + at, y + h, z - ct], [x - at, y + h, z - ct]] as const;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const p = lo[i] as readonly number[];
      const q = lo[j] as readonly number[];
      const r = hi[j] as readonly number[];
      const s = hi[i] as readonly number[];
      if (along) this.quad(q, r, s, p);
      else this.quad(p, q, r, s);
    }
    this.quad(hi[0], hi[1], hi[2], hi[3]);
    this.quad(lo[3], lo[2], lo[1], lo[0]);
    return this;
  }

  /** A flat board of any convex outline, given by the corners of its top. The grain runs along `gx, gz`. It has no underside. */
  slab(top: readonly (readonly [number, number, number])[], thick: number, gx: number, gz: number): this {
    const size = LAYER_SIZE[this.layer] ?? 1;
    const o = hash2(this.pos.length, 7, 3);
    const [a, b, c] = top as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0 ? top : [...top].reverse();
    const uv = (p: readonly [number, number, number]): [number, number] => [o + (p[0] * gz - p[2] * gx) / size, (p[0] * gx + p[2] * gz) / size];
    const first = this.pos.length / 3;
    for (const p of up) this.vert(p[0], p[1], p[2], ...uv(p));
    for (let i = 2; i < up.length; i++) this.tri(first, first + i - 1, first + i);
    up.forEach((p, i) => {
      const q = up[(i + 1) % up.length] as readonly [number, number, number];
      if (Math.hypot(q[0] - p[0], q[2] - p[2]) < 0.01) return;
      const n = this.vert(p[0], p[1] - thick, p[2], ...uv(p));
      const t = thick / size;
      const [u0, v0] = uv(p);
      const [u1, v1] = uv(q);
      this.vert(q[0], q[1] - thick, q[2], u1, v1);
      this.vert(q[0], q[1], q[2], u1 + t, v1);
      this.vert(p[0], p[1], p[2], u0 + t, v0);
      this.tri(n, n + 1, n + 2);
      this.tri(n, n + 2, n + 3);
    });
    return this;
  }

  /** A lumpy ball: rocks, heads of leaves, mushrooms. */
  blob(x: number, y: number, z: number, a: number, h: number, b: number, rough: number, seed: number, seg = 10): this {
    const rings: Ring[] = [];
    const n = Math.max(4, Math.round(seg * 0.6));
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI;
      const s = Math.max(0.02, Math.sin(t));
      rings.push({ x, y: y - Math.cos(t) * h, z, a: a * s, b: b * s });
    }
    return this.loft(rings, { seg, fold: (ang, i) => 1 + (hash2(Math.round(((ang / (Math.PI * 2)) % 1) * seg), i, seed) - 0.5) * rough });
  }

  /** A smooth ball pushed in and out by a function of direction: heads, hands, muscles, stones. */
  ball(x: number, y: number, z: number, a: number, h: number, b: number, seg: number, rings: number, push?: (dx: number, dy: number, dz: number) => number, ink?: (dx: number, dy: number, dz: number) => C3 | null): this {
    const first = this.pos.length / 3;
    const size = LAYER_SIZE[this.layer] ?? 1;
    const w = seg + 1;
    const base: [number, number, number] = [this.r, this.g, this.b];
    for (let i = 0; i <= rings; i++) {
      const t = (i / rings) * Math.PI;
      const dy = -Math.cos(t);
      const q = Math.sin(t);
      for (let j = 0; j <= seg; j++) {
        // The seam runs down the back.
        const ang = (j / seg) * Math.PI * 2 - Math.PI / 2;
        const dx = Math.cos(ang) * q;
        const dz = Math.sin(ang) * q;
        const k = push ? push(dx, dy, dz) : 1;
        const c = ink?.(dx, dy, dz);
        if (c) this.tone(c);
        this.vert(x + dx * a * k, y + dy * h * k, z + dz * b * k, ((j / seg) * Math.PI * 2 * a) / size, (t * h) / size);
        [this.r, this.g, this.b] = base;
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < seg; j++) {
        const p = first + i * w + j;
        this.tri(p, p + w, p + 1);
        this.tri(p + 1, p + w, p + w + 1);
      }
    }
    for (let i = 0; i <= rings; i++) this.same(first + i * w, first + i * w + seg);
    for (const row of [0, rings]) for (let j = 1; j < seg; j++) this.same(first + row * w, first + row * w + j);
    return this;
  }
  private tone(c: C3): void {
    colour.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, 'srgb');
    this.r = colour.r;
    this.g = colour.g;
    this.b = colour.b;
  }

  /** One leaf or blade: a bent strip that tapers to a point. */
  leaf(x: number, y: number, z: number, yaw: number, pitch: number, len: number, wide: number, droop: number, joints = 2): this {
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    let px = x;
    let py = y;
    let pz = z;
    let p = pitch;
    const sx = dz * wide * 0.5;
    const sz = -dx * wide * 0.5;
    const base = this.sway;
    let l = this.vert(px - sx * 0.4, py, pz - sz * 0.4, 0, 0);
    let r = this.vert(px + sx * 0.4, py, pz + sz * 0.4, 1, 0);
    for (let i = 1; i <= joints; i++) {
      const step = len / (joints + 1);
      px += dx * Math.cos(p) * step;
      pz += dz * Math.cos(p) * step;
      py += Math.sin(p) * step;
      p -= droop / joints;
      this.sway = base * (1 + i / joints);
      const k = i === joints ? 0.8 : 1;
      const l2 = this.vert(px - sx * k, py, pz - sz * k, 0, i / (joints + 1));
      const r2 = this.vert(px + sx * k, py, pz + sz * k, 1, i / (joints + 1));
      this.tri(l, r, r2);
      this.tri(l, r2, l2);
      l = l2;
      r = r2;
    }
    const step = len / (joints + 1);
    const tip = this.vert(px + dx * Math.cos(p) * step, py + Math.sin(p) * step, pz + dz * Math.cos(p) * step, 0.5, 1);
    this.tri(l, r, tip);
    this.sway = base;
    return this;
  }

  /** A smooth patch of cloth, thatch or stone given by a function of u and v. */
  sheet(nu: number, nv: number, at: (u: number, v: number) => readonly [number, number, number], su: number, sv: number, ink?: (u: number, v: number) => C3): this {
    const size = LAYER_SIZE[this.layer] ?? 1;
    const keep: [number, number, number] = [this.r, this.g, this.b];
    const first = this.pos.length / 3;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        if (ink) this.tone(ink(i / nu, j / nv));
        const p = at(i / nu, j / nv);
        this.vert(p[0], p[1], p[2], ((i / nu) * su) / size, ((j / nv) * sv) / size);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = first + j * (nu + 1) + i;
        this.tri(a, a + 1, a + nu + 2);
        this.tri(a, a + nu + 2, a + nu + 1);
      }
    }
    [this.r, this.g, this.b] = keep;
    // Sheets that close on themselves share normals along the seam.
    for (let j = 0; j <= nv; j++) {
      const a = first + j * (nu + 1);
      const b = a + nu;
      if (Math.abs((this.pos[a * 3] as number) - (this.pos[b * 3] as number)) + Math.abs((this.pos[a * 3 + 1] as number) - (this.pos[b * 3 + 1] as number)) + Math.abs((this.pos[a * 3 + 2] as number) - (this.pos[b * 3 + 2] as number)) < 1e-5) this.same(a, b);
    }
    return this;
  }

  /**
   * A cut-out spray, bent once along its length. Its light comes from `away`, the direction out of the crown,
   * so a tree shades as one mass of leaves and not as a stack of cards.
   */
  card(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, len: number, wide: number, droop: number, away: readonly [number, number, number] | null = null, joints = 2): this {
    const start = this.pos.length / 3;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    let px = x;
    let py = y;
    let pz = z;
    let p = pitch;
    const base = this.sway;
    for (let i = 0; i <= joints; i++) {
      this.sway = base * (0.3 + 0.7 * (i / joints));
      // Side vector: across the spray, tilted by roll toward its own normal.
      const ux = fz * cr - fx * Math.sin(p) * sr;
      const uy = Math.cos(p) * sr;
      const uz = -fx * cr - fz * Math.sin(p) * sr;
      this.vert(px - ux * wide * 0.5, py - uy * wide * 0.5, pz - uz * wide * 0.5, 0.004, 0.004 + (i / joints) * 0.992);
      this.vert(px + ux * wide * 0.5, py + uy * wide * 0.5, pz + uz * wide * 0.5, 0.996, 0.004 + (i / joints) * 0.992);
      const c = (Math.cos(p) * len) / joints;
      px += fx * c;
      pz += fz * c;
      py += (Math.sin(p) * len) / joints;
      p -= (droop * 2) / joints;
    }
    this.sway = base;
    for (let i = 0; i < joints; i++) {
      const a = start + i * 2;
      this.tri(a, a + 1, a + 3);
      this.tri(a, a + 3, a + 2);
    }
    if (away) {
      tmp.set(away[0], away[1], away[2]).normalize().transformDirection(this.m);
      for (let v = start; v < this.pos.length / 3; v++) {
        this.nor[v * 3] = tmp.x;
        this.nor[v * 3 + 1] = tmp.y;
        this.nor[v * 3 + 2] = tmp.z;
      }
    }
    return this;
  }

  /** Leaves scattered through a ball. Their normals point outward, so the crown shades as one soft mass. */
  crown(x: number, y: number, z: number, a: number, h: number, b: number, n: number, leaf: number, seed: number, dark = 0.5): this {
    const ink: [number, number, number] = [this.r, this.g, this.b];
    for (let i = 0; i < n; i++) {
      const u = hash2(i, 1, seed) * 2 - 1;
      const t = hash2(i, 2, seed) * Math.PI * 2;
      const q = Math.sqrt(1 - u * u);
      const d = 0.55 + 0.45 * Math.cbrt(hash2(i, 3, seed));
      const nx = q * Math.cos(t);
      const nz = q * Math.sin(t);
      const k = (dark + (1 - dark) * (u * 0.5 + 0.5)) * (0.8 + hash2(i, 5, seed) * 0.4) * (0.55 + 0.45 * d);
      this.r = ink[0] * k;
      this.g = ink[1] * k;
      this.b = ink[2] * k;
      const start = this.nor.length / 3;
      const s = leaf * (0.7 + hash2(i, 6, seed) * 0.6);
      this.leaf(x + nx * a * d, y + u * h * d, z + nz * b * d, hash2(i, 7, seed) * 6.28, hash2(i, 8, seed) * 1.6 - 0.5, s, s * 0.62, 0.9, 1);
      tmp.set(nx / a, (u + 0.35) / h, nz / b).normalize().transformDirection(this.m);
      for (let v = start; v < this.nor.length / 3; v++) {
        this.nor[v * 3] = tmp.x;
        this.nor[v * 3 + 1] = tmp.y;
        this.nor[v * 3 + 2] = tmp.z;
      }
    }
    [this.r, this.g, this.b] = ink;
    return this;
  }

  get triangles(): number {
    return this.index.length / 3;
  }

  build(skinned = false): BufferGeometry {
    const n = this.nor;
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i] as number, n[i + 1] as number, n[i + 2] as number) || 1;
      n[i] = (n[i] as number) / l;
      n[i + 1] = (n[i + 1] as number) / l;
      n[i + 2] = (n[i + 2] as number) / l;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aMat', new BufferAttribute(new Float32Array(this.mat), 3));
    if (skinned) {
      g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(this.skinI), 4));
      g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(this.skinW), 4));
    }
    g.setIndex(this.pos.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(this.index), 1) : new BufferAttribute(new Uint16Array(this.index), 1));
    g.computeBoundingSphere();
    return g;
  }
}
