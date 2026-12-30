/** Thumb controls. Shown as soon as a finger touches the screen. */
import type { Action, Input } from '../engine/Input.ts';
import { SKILLS, SKILLSET } from '../game/content/skills.ts';
import { SKILL_LEVEL } from '../game/Progress.ts';
import type { Game } from '../game/Game.ts';
import { icon } from './ProceduralIcons.ts';
import { h } from './dom.ts';

export class Touch {
  readonly el: HTMLElement;
  private readonly cools: HTMLElement[] = [];
  private readonly skills: HTMLElement[] = [];
  private readonly shown = new Float32Array(4).fill(-1);
  private readonly ids: number[];

  constructor(input: Input, game: Game) {
    const knob = h('i');
    const pad = h('div', { class: 'pad', 'aria-hidden': 'true' }, knob);
    let id = -1;
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      const r = pad.getBoundingClientRect();
      let x = (e.clientX - r.left - r.width / 2) / (r.width / 2 - 14);
      let y = (e.clientY - r.top - r.height / 2) / (r.height / 2 - 14);
      const l = Math.hypot(x, y);
      if (l > 1) {
        x /= l;
        y /= l;
      }
      knob.style.transform = `translate(${x * 42}px, ${y * 42}px)`;
      const dead = l < 0.16;
      input.stick(dead ? 0 : x, dead ? 0 : y);
    };
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      id = -1;
      knob.style.transform = '';
      input.stick(0, 0);
    };
    pad.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      pad.setPointerCapture(id);
      move(e);
    });
    pad.addEventListener('pointermove', move);
    pad.addEventListener('pointerup', end);
    pad.addEventListener('pointercancel', end);

    const set = SKILLSET[game.hero.allegiance];
    this.ids = [0, ...set];
    const thumbs = h('div', { class: 'thumbs' });
    const at = (name: string, label: string, act: Action, right: number, bottom: number, size = 54, cool = false): void => {
      const b = h('button', { type: 'button', class: `btn ${cool ? 'skill-t skill' : ''}`, 'aria-label': label, style: `right:calc(${right}px + env(safe-area-inset-right, 0px));bottom:calc(${bottom}px + env(safe-area-inset-bottom, 0px));width:${size}px;height:${size}px` }, icon(name, size * 0.52));
      if (cool) {
        const c = h('span', { class: 'cool' });
        b.append(c);
        this.cools.push(c);
        if (act !== 'attack') this.skills.push(b);
      }
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        input.press(act);
      });
      thumbs.append(b);
    };
    at('strike', 'Strike', 'attack', 22, 28, 78, true);
    const def = (i: number): { icon: string; name: string } => SKILLS[set[i] ?? 0] ?? { icon: 'strike', name: '' };
    at(def(0).icon, def(0).name, 'skill1', 112, 22, 54, true);
    at(def(1).icon, def(1).name, 'skill2', 96, 86, 54, true);
    at(def(2).icon, def(2).name, 'skill3', 32, 116, 54, true);
    at('flask', 'Quick item', 'consumable', 176, 30, 46);
    at('hand', 'Use', 'interact', 156, 88, 46);
    at('crouch', 'Crouch', 'crouch', 104, 150, 42);
    at('lantern', 'Lantern', 'lantern', 48, 180, 42);
    this.el = h('div', { class: 'touch' }, pad, thumbs);
  }

  /** Greys out skills that are still to come. */
  unlock(level: number): void {
    this.skills.forEach((b, i) => b.classList.toggle('locked', level < (SKILL_LEVEL[i] ?? 1)));
  }
  frame(game: Game): void {
    for (let i = 0; i < 4; i++) {
      const id = this.ids[i] as number;
      const k = Math.ceil((Math.max(0, game.player.cd[id] as number) / (SKILLS[id]?.cooldown ?? 1)) * 40) / 40;
      if (k === this.shown[i]) continue;
      this.shown[i] = k;
      this.cools[i]?.style.setProperty('--c', String(k));
    }
  }
}
