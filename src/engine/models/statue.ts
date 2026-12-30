/** People the salt caught mid-flight: the ordinary body, posed once and frozen. */
import { BufferAttribute, type BufferGeometry, MeshStandardMaterial, Vector3 } from 'three';
import type { ActorMaterial } from '../Materials.ts';
import { Rig } from '../Rig.ts';
import { H, HUMAN_BONES, humanGeometry, newPose, poseHuman } from './human.ts';

export function saltStatue(v: number): BufferGeometry {
  const g = humanGeometry({ build: v % 3, mantle: v % 3, hood: v === 1 ? 4 : 0, accent: 5, lantern: 3, weapon: 'none', face: 0, folk: 'salt', seed: 900 + v, soft: v === 1 });
  const r = new Rig(g, HUMAN_BONES, new MeshStandardMaterial() as ActorMaterial);
  const p = newPose();
  p.speed = 4.6;
  p.still = true;
  r.phase = 1.1 + v * 2.2;
  poseHuman(r, p, 0);
  r.phase = 1.1 + v * 2.2;
  poseHuman(r, p, 0);
  // Arms thrown up against what was coming
  r.set(H.ARM_L, -2.2, 0.2, -0.3 + v * 0.2);
  r.set(H.FORE_L, -0.8);
  if (v !== 1) r.set(H.ARM_R, -1.4, 0, 0.3);
  r.add(H.HEAD, 0.1, v === 2 ? -0.7 : 0.7);
  r.settle(10, 10);
  r.root.updateMatrixWorld(true);
  r.mesh.skeleton.update();
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const out = new Float32Array(pos.count * 3);
  const on = new Float32Array(pos.count * 3);
  const a = new Vector3();
  const b = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(nor, i).multiplyScalar(0.01).add(a);
    r.mesh.applyBoneTransform(i, a);
    r.mesh.applyBoneTransform(i, b);
    b.sub(a).normalize();
    out.set([a.x, a.y, a.z], i * 3);
    on.set([b.x, b.y, b.z], i * 3);
  }
  g.setAttribute('position', new BufferAttribute(out, 3));
  g.setAttribute('normal', new BufferAttribute(on, 3));
  g.deleteAttribute('skinIndex');
  g.deleteAttribute('skinWeight');
  g.computeBoundingSphere();
  r.dispose();
  return g;
}
