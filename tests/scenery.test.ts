import { describe, expect, it } from 'vitest';
import { Relief } from '../src/engine/Relief.ts';
import { sceneryGeometry } from '../src/engine/models/scenery.ts';
import { WORLD_H, WORLD_W } from '../src/game/constants.ts';
import { B, T } from '../src/game/terrain.ts';
import { World } from '../src/game/World.ts';

const world = new World();
const relief = new Relief(world);

describe('boardwalks', () => {
  it('leave almost no planking bare', () => {
    let all = 0;
    let bare = 0;
    for (let y = 0.1; y < WORLD_H; y += 0.25) {
      for (let x = 0.1; x < WORLD_W; x += 0.25) {
        if (world.terrainAt(x, y) !== T.PLANK) continue;
        all++;
        if (!relief.walks.covered(x, y)) bare++;
      }
    }
    expect(all).toBeGreaterThan(1000);
    expect(bare / all).toBeLessThan(0.04);
  });
  it('carry feet above the water, with no sudden steps', () => {
    for (let y = 0.5; y < WORLD_H - 1; y++) {
      for (let x = 0.5; x < WORLD_W - 1; x++) {
        if (world.terrainAt(x, y) !== T.PLANK) continue;
        const h = relief.at(x, y);
        expect(h).toBeGreaterThan(0.15);
        expect(relief.ground(x, y)).toBeLessThan(h);
        if (world.terrainAt(x + 1, y) === T.PLANK) expect(Math.abs(relief.at(x + 1, y) - h)).toBeLessThan(0.25);
      }
    }
  });
});

describe('trees', () => {
  it('keep every bough above a traveller\'s head', () => {
    for (const kind of ['oak', 'willow', 'deadtree', 'cedar'] as const) {
      for (let v = 0; v < 3; v++) {
        const g = sceneryGeometry(kind, v, B.SUNKEN);
        const p = g.getAttribute('position');
        const mat = g.getAttribute('aMat');
        let low = 99;
        for (let i = 0; i < p.count; i++) {
          // Roots lie below half a metre; cut-out leaves part around people.
          if (mat.getX(i) > 15.5 || p.getY(i) < 0.6 || Math.hypot(p.getX(i), p.getZ(i)) < 0.9) continue;
          low = Math.min(low, p.getY(i));
        }
        expect(low, `${kind} ${v}`).toBeGreaterThan(2.2);
      }
    }
  });
});
