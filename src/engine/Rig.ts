/** A jointed body: one skinned mesh, a handful of bones, and an eased pose. */
import { Bone, type BufferGeometry, Group, Skeleton, SkinnedMesh } from 'three';
import type { ActorMaterial } from './Materials.ts';

/** Parent index and rest position, in body space. */
export type BoneDef = readonly [parent: number, x: number, y: number, z: number];

export class Rig {
  /** Place and turn this. */
  readonly root = new Group();
  readonly mesh: SkinnedMesh;
  readonly mat: ActorMaterial;
  readonly bones: Bone[] = [];
  /** Wanted joint angles, x y z for each bone. Pose functions write here. */
  readonly want: Float32Array;
  private readonly cur: Float32Array;
  /** Wanted and current shift of the first bone. */
  readonly lift = { x: 0, y: 0, z: 0 };
  private readonly rest: readonly [number, number, number];
  heading = 0;
  phase = 0;
  scratch = 0;

  constructor(geo: BufferGeometry, defs: readonly BoneDef[], mat: ActorMaterial) {
    this.mat = mat;
    this.mesh = new SkinnedMesh(geo, mat);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    for (const [p, x, y, z] of defs) {
      const b = new Bone();
      const q = defs[p];
      if (p >= 0 && q) {
        b.position.set(x - q[1], y - q[2], z - q[3]);
        this.bones[p]?.add(b);
      } else b.position.set(x, y, z);
      this.bones.push(b);
    }
    const first = this.bones[0] as Bone;
    this.rest = [first.position.x, first.position.y, first.position.z];
    first.updateMatrixWorld(true);
    const sk = new Skeleton(this.bones);
    this.mesh.add(first);
    this.mesh.bind(sk);
    this.root.add(this.mesh);
    this.want = new Float32Array(defs.length * 3);
    this.cur = new Float32Array(defs.length * 3);
  }

  set(b: number, x: number, y = 0, z = 0): void {
    this.want[b * 3] = x;
    this.want[b * 3 + 1] = y;
    this.want[b * 3 + 2] = z;
  }
  add(b: number, x: number, y = 0, z = 0): void {
    this.want[b * 3] = (this.want[b * 3] as number) + x;
    this.want[b * 3 + 1] = (this.want[b * 3 + 1] as number) + y;
    this.want[b * 3 + 2] = (this.want[b * 3 + 2] as number) + z;
  }
  /** Moves every joint toward its wanted angle. `rate` is per second. */
  settle(dt: number, rate: number): void {
    const k = 1 - Math.exp(-dt * rate);
    for (let i = 0; i < this.cur.length; i++) this.cur[i] = (this.cur[i] as number) + ((this.want[i] as number) - (this.cur[i] as number)) * k;
    for (let b = 0; b < this.bones.length; b++) (this.bones[b] as Bone).rotation.set(this.cur[b * 3] as number, this.cur[b * 3 + 1] as number, this.cur[b * 3 + 2] as number);
    const p = (this.bones[0] as Bone).position;
    p.x += (this.rest[0] + this.lift.x - p.x) * k;
    p.y += (this.rest[1] + this.lift.y - p.y) * k;
    p.z += (this.rest[2] + this.lift.z - p.z) * k;
  }
  /** Turns the body the short way round. */
  turn(to: number, dt: number, rate: number): void {
    let d = (to - this.heading) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    this.heading += d * (1 - Math.exp(-dt * rate));
    this.root.rotation.y = this.heading;
  }
  dispose(): void {
    this.root.removeFromParent();
    this.mesh.skeleton.dispose();
    this.mat.dispose();
  }
}
