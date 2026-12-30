/** Names, speech, health bars and floating numbers. Real page text laid over the picture, so it is always sharp. */
import type { Renderer } from './Renderer.ts';

const FLOATS = 16;
const BUBBLES = 8;
const BARS = 6;

export interface Plate { el: HTMLElement; x: number; h: number; y: number; on: boolean; range: number; shownX: number; shownY: number; shown: boolean }
interface Float { el: HTMLElement; x: number; h: number; y: number; life: number; drift: number }
export interface Bubble { el: HTMLElement; who: string; life: number }
interface Bar { el: HTMLElement; name: HTMLElement; fill: HTMLElement; kind: number; k: number; sx: number; sy: number }

const div = (cls: string, parent: HTMLElement): HTMLElement => {
  const e = document.createElement('div');
  e.className = cls;
  parent.append(e);
  return e;
};

export class Labels {
  private readonly root: HTMLElement;
  private readonly r: Renderer;
  private readonly plates: Plate[] = [];
  private readonly floats: Float[] = [];
  readonly bubbles: Bubble[] = [];
  private readonly bars: Bar[] = [];
  private nextFloat = 0;
  private barN = 0;
  private readonly at = { x: 0, y: 0, d: 0 };

  constructor(r: Renderer, stage: HTMLElement) {
    this.r = r;
    this.root = div('labels', stage);
    this.root.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < FLOATS; i++) this.floats.push({ el: div('float', this.root), x: 0, h: 0, y: 0, life: 0, drift: 0 });
    for (let i = 0; i < BUBBLES; i++) this.bubbles.push({ el: div('bubble', this.root), who: '', life: 0 });
    for (let i = 0; i < BARS; i++) {
      const el = div('foe', this.root);
      this.bars.push({ el, name: div('n', el), fill: div('f', div('b', el)), kind: -1, k: -1, sx: 0, sy: 0 });
    }
  }

  plate(text: string, kind: 'folk' | 'peer', range: number): Plate {
    const el = div(`plate ${kind}`, this.root);
    el.textContent = text;
    const p: Plate = { el, x: 0, h: 0, y: 0, on: false, range, shownX: -1, shownY: -1, shown: false };
    this.plates.push(p);
    return p;
  }
  drop(p: Plate): void {
    p.el.remove();
    const i = this.plates.indexOf(p);
    if (i >= 0) this.plates.splice(i, 1);
  }
  float(text: string, x: number, h: number, y: number, color: number): void {
    const f = this.floats[this.nextFloat] as Float;
    this.nextFloat = (this.nextFloat + 1) % FLOATS;
    f.x = x + (Math.random() - 0.5) * 0.5;
    f.h = h;
    for (const o of this.floats) if (o !== f && o.life > 0.7 && Math.hypot(o.x - x, o.y - y) < 0.9 && Math.abs(o.h - f.h) < 0.26) f.h = o.h - 0.28;
    f.y = y;
    f.life = 1.15;
    f.drift = (Math.random() - 0.5) * 0.4;
    f.el.textContent = text;
    f.el.style.color = `#${color.toString(16).padStart(6, '0')}`;
  }
  speak(who: string, text: string, voice: boolean): void {
    let b = this.bubbles.find((q) => q.who === who) ?? this.bubbles.find((q) => q.life <= 0);
    if (!b) b = this.bubbles.reduce((m, q) => (q.life < m.life ? q : m));
    b.who = who;
    b.life = 3 + text.length * 0.045;
    b.el.textContent = text;
    b.el.classList.toggle('voice', voice);
  }

  begin(): void {
    this.barN = 0;
  }
  /** Name and health over a creature in a fight. */
  foe(kind: number, name: string, k: number, x: number, h: number, y: number): void {
    const b = this.bars[this.barN];
    if (!b || !this.r.project(x, h, y, this.at)) return;
    // Bars that would print over each other are stacked instead.
    for (let i = 0; i < this.barN; i++) {
      const o = this.bars[i] as Bar;
      if (Math.abs(o.sx - this.at.x) >= 96 || Math.abs(o.sy - this.at.y) >= 32) continue;
      this.at.y = o.sy - 33;
      i = -1;
    }
    b.sx = this.at.x;
    b.sy = this.at.y;
    this.barN++;
    if (b.kind !== kind) {
      b.kind = kind;
      b.name.textContent = name;
    }
    const q = Math.round(k * 50) / 50;
    if (q !== b.k) {
      b.k = q;
      b.fill.style.transform = `scaleX(${q})`;
    }
    this.move(b.el, 1);
  }
  bubbleAt(b: Bubble, x: number, h: number, y: number, dt: number, ok: boolean): void {
    b.life -= dt;
    if (!ok || b.life <= 0 || !this.r.project(x, h, y, this.at)) {
      b.el.style.opacity = '0';
      if (!ok) b.life = 0;
      return;
    }
    this.move(b.el, Math.min(1, b.life * 2) * Math.min(1, (26 - this.at.d) / 6));
  }
  private move(el: HTMLElement, alpha: number): void {
    el.style.transform = `translate(${this.at.x.toFixed(1)}px,${this.at.y.toFixed(1)}px) translate(-50%,-100%)`;
    el.style.opacity = alpha.toFixed(2);
  }

  frame(dt: number): void {
    for (const p of this.plates) {
      const seen = p.on && this.r.project(p.x, p.h, p.y, this.at) && this.at.d < p.range;
      if (!seen) {
        if (p.shown) p.el.style.opacity = '0';
        p.shown = false;
        continue;
      }
      const near = Math.min(1, (p.range - this.at.d) / 3);
      if (p.shown && near === 1 && Math.abs(this.at.x - p.shownX) + Math.abs(this.at.y - p.shownY) < 0.3) continue;
      p.shown = true;
      p.shownX = this.at.x;
      p.shownY = this.at.y;
      this.move(p.el, near);
    }
    for (const f of this.floats) {
      if (f.life <= 0) continue;
      f.life -= dt;
      f.h += dt * (0.5 + f.life * 0.8);
      f.x += f.drift * dt;
      if (f.life <= 0 || !this.r.project(f.x, f.h, f.y, this.at)) {
        f.el.style.opacity = '0';
        continue;
      }
      this.move(f.el, Math.min(1, f.life * 2.4));
    }
    for (let i = this.barN; i < BARS; i++) {
      const b = this.bars[i] as Bar;
      if (b.kind === -1) continue;
      b.kind = -1;
      b.el.style.opacity = '0';
    }
  }
}
