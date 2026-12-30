/** The map, drawn the way a surveyor would: contour lines, hatched water, roads and towns. */
import { WORLD_H, WORLD_W } from '../game/constants.ts';
import type { Game } from '../game/Game.ts';
import { F } from '../game/terrain.ts';
import { CELLS_X, CELLS_Y, type Explored } from '../game/Progress.ts';
import { breachName } from '../game/Game.ts';
import { LANDMARKS, RIFT_NAMES, TOWNS, type World } from '../game/World.ts';
import { compassRose } from './ProceduralIcons.ts';
import { h } from './dom.ts';

const S = 4;
const WASH: readonly (readonly [number, number, number])[] = [[206, 188, 140], [204, 198, 180], [158, 160, 128], [172, 146, 134], [160, 168, 162]];
const LANDS = [['Gilded Marches', 21, 9], ['Cinder-Scars', 76, 9], ['Sunken Parishes', 55, 70], ['Blackbough Reach', 16, 92], ['Salt Flats', 86, 56]] as const;
let sheet: HTMLCanvasElement | null = null;

function ink(world: World): HTMLCanvasElement {
  if (sheet) return sheet;
  const c = document.createElement('canvas');
  c.width = WORLD_W * S;
  c.height = WORLD_H * S;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const img = g.createImageData(c.width, c.height);
  const elev = (fx: number, fy: number): number => {
    const x0 = Math.min(WORLD_W - 1, Math.max(0, Math.floor(fx)));
    const y0 = Math.min(WORLD_H - 1, Math.max(0, Math.floor(fy)));
    const x1 = Math.min(WORLD_W - 1, x0 + 1);
    const y1 = Math.min(WORLD_H - 1, y0 + 1);
    const u = Math.min(1, Math.max(0, fx - x0));
    const v = Math.min(1, Math.max(0, fy - y0));
    const e = world.elevation;
    const a = e[y0 * WORLD_W + x0] as number;
    const b = e[y0 * WORLD_W + x1] as number;
    const d = e[y1 * WORLD_W + x0] as number;
    const f = e[y1 * WORLD_W + x1] as number;
    return (a + (b - a) * u) * (1 - v) + (d + (f - d) * u) * v;
  };
  const STEP = 13;
  for (let py = 0; py < c.height; py++) {
    for (let px = 0; px < c.width; px++) {
      const x = px / S;
      const y = py / S;
      const flags = world.flagsAt(x, y);
      const biome = world.biomeAt(x, y);
      const wash = WASH[biome] as readonly [number, number, number];
      const grain = (((px * 73856093) ^ (py * 19349663)) >>> 0) % 13;
      let k = 0.94 + grain * 0.005;
      const e0 = elev(x, y);
      const band = Math.floor(e0 / STEP);
      const line = band !== Math.floor(elev(x + 1 / S, y) / STEP) || band !== Math.floor(elev(x, y + 1 / S) / STEP);
      if (line) k *= band % 4 === 0 ? 0.66 : 0.83;
      if (flags & F.WATER) k *= (px + py * 3) % 9 < 2 ? 0.62 : 0.86;
      if (flags & F.ROAD) k *= 0.55;
      if (biome !== world.biomeAt(x + 0.5, y) || biome !== world.biomeAt(x, y + 0.5)) k *= (px + py) % 8 < 5 ? 0.6 : 1;
      const i = (py * c.width + px) * 4;
      img.data[i] = wash[0] * k;
      img.data[i + 1] = wash[1] * k;
      img.data[i + 2] = wash[2] * k;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  sheet = c;
  return c;
}

/** Bare paper over everything nobody has walked through yet. Small and stretched, so the edges come out soft. */
function unseen(e: Explored): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.className = 'unseen';
  c.width = CELLS_X;
  c.height = CELLS_Y;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const img = g.createImageData(c.width, c.height);
  for (let i = 0; i < CELLS_X * CELLS_Y; i++) {
    img.data[i * 4] = 201;
    img.data[i * 4 + 1] = 186;
    img.data[i * 4 + 2] = 150;
    img.data[i * 4 + 3] = e.has(i) ? 0 : 214;
  }
  g.putImageData(img, 0, 0);
  return c;
}

export function mapView(game: Game): HTMLElement {
  const pct = (v: number, of: number): string => `${((v / of) * 100).toFixed(2)}%`;
  const wrap = h('div', { class: 'map' });
  const canvas = ink(game.world);
  canvas.setAttribute('aria-label', 'Map of the Dredge');
  wrap.append(canvas, unseen(game.explored));
  const mark = (x: number, y: number, cls: string, label = ''): void => {
    wrap.append(h('div', { class: `mark ${cls}`, style: `left:${pct(x, WORLD_W)};top:${pct(y, WORLD_H)}` }, label ? h('span', {}, label) : null));
  };
  for (const t of TOWNS) {
    const known = game.hero.codex.includes(`place:${t.id}`);
    mark(t.x, t.y, known ? 'town' : 'town unknown', known ? t.name : '?');
  }
  for (const t of LANDMARKS) if (game.hero.codex.includes(`place:${t.id}`)) mark(t.x, t.y, 'place', t.name);
  const seen = (x: number, y: number): boolean => game.explored.at(x, y);
  const torn = game.breach.open ? game.breach.now?.spot : undefined;
  for (const s of game.world.spots) {
    if (s === torn) mark(s.x, s.y, 'torn', `Breach at ${breachName(s)}`);
    else if (s.type === 'checkpoint' && seen(s.x, s.y)) mark(s.x, s.y, 'gate');
    else if (s.type === 'rift' && seen(s.x, s.y)) mark(s.x, s.y, 'fissure', RIFT_NAMES[s.id] ?? '');
  }
  for (const [name, x, y] of LANDS) wrap.append(h('div', { class: 'land', style: `left:${x}%;top:${y}%` }, name));
  const h0 = game.spot(game.hero.hearth);
  if (h0) mark(h0.x, h0.y, 'hearth');
  if (game.guide.on) mark(game.guide.x, game.guide.y, 'goal', game.guide.label);
  for (const uid of game.party.members.keys()) {
    const p = game.net.peers.get(uid);
    if (p) mark(p.pose.x, p.pose.y, 'mate', p.card.name);
  }
  mark(game.player.x, game.player.y, 'you', 'You');
  const rose = compassRose(84);
  rose.classList.add('rose');
  wrap.append(rose);
  return wrap;
}
