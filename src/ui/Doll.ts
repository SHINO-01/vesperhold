/** A portrait of a traveller: the body that walks the world, photographed for the page. */
import type { Portrait } from '../engine/Portrait.ts';
import type { Face, Look } from '../game/content/looks.ts';
import { h } from './dom.ts';

let booth: Portrait | null = null;
export const useBooth = (b: Portrait): void => {
  booth = b;
};
export function paintDoll(canvas: HTMLCanvasElement, look: Look, full = true, face?: Face): void {
  booth?.paint(canvas, look, full, face);
}
export function doll(look: Look, face?: Face): HTMLCanvasElement {
  const c = h('canvas', { role: 'img', 'aria-label': 'Portrait' });
  paintDoll(c, look, false, face);
  return c;
}
