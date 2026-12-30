/** Photographs a traveller for the pages of the interface, using the same body that walks the world. */
import { type Face, LANTERNS, type Look, faceOf } from '../game/content/looks.ts';
import { Mesh } from 'three';
import { solidMaterial } from './Materials.ts';
import { H, HUMAN_BONES, humanGeometry, lanternGeometry, newPose, poseHuman } from './models/human.ts';
import type { Renderer } from './Renderer.ts';
import { Rig } from './Rig.ts';

export class Portrait {
  private readonly r: Renderer;
  constructor(r: Renderer) {
    this.r = r;
  }
  /** `full` shows the whole figure; otherwise head and shoulders. */
  paint(canvas: HTMLCanvasElement, look: Look, full: boolean, face: Face = faceOf(look)): void {
    const mat = solidMaterial(this.r.bank);
    const geo = humanGeometry({ ...look, folk: 'living', ...face });
    const rig = new Rig(geo, HUMAN_BONES, mat);
    const lamp = new Mesh(lanternGeometry(LANTERNS[look.lantern]?.hex ?? 0xffb45e, true), mat);
    rig.bones[H.LAMP]?.add(lamp);
    const pose = newPose();
    pose.pole = look.weapon === 'staff' || look.weapon === 'hook';
    pose.still = true;
    poseHuman(rig, pose, 9);
    poseHuman(rig, pose, 9);
    if (full) this.r.portrait(rig.root, canvas, 472, 820, { y: 0.98, height: 2.14, turn: 0.42 });
    else this.r.portrait(rig.root, canvas, 300, 360, { y: 1.52, height: 0.66, turn: 0.4 });
    geo.dispose();
    lamp.geometry.dispose();
    rig.dispose();
  }
}
