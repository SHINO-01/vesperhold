/** The interface during play: HUD, sheets, toasts, captions, chat. Implements what the simulation asks for. */
import type { AudioEngine } from '../audio/AudioEngine.ts';
import type { Input } from '../engine/Input.ts';
import { BREACH_GOAL } from '../game/Breach.ts';
import { SKILL_LEVEL, levelPart } from '../game/Progress.ts';
import { questOf } from '../game/Quests.ts';
import { ERAS } from '../game/content/lore.ts';
import { ITEMS, type ItemId } from '../game/content/items.ts';
import { SKILLS, SKILLSET } from '../game/content/skills.ts';
import { type Game, breachName } from '../game/Game.ts';
import type { PanelId, Tone, UiHooks } from '../game/hooks.ts';
import { TOWNS, type Spot } from '../game/World.ts';
import { type Account, type SaveStore, encodeSave } from '../net/SaveStore.ts';
import { type Era, exportSnapshot } from '../net/WorldStateSnapshot.ts';
import { PANELS, REGION_NAMES } from './Panels.ts';
import { icon } from './ProceduralIcons.ts';
import { Touch } from './Touch.ts';
import { button, h, setText } from './dom.ts';
import { type Prefs, savePrefs } from './prefs.ts';

export interface AppDeps { root: HTMLElement; game: Game; input: Input; audio: AudioEngine; prefs: Prefs; store: SaveStore; account: Account; onPrefs: (p: Prefs) => void }

const POINTS = ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'] as const;

export class App implements UiHooks {
  readonly audio: AudioEngine;
  readonly prefs: Prefs;
  account: Account;
  /* Panel state that outlives a redraw. */
  picked: ItemId | null = null;
  tab = '';
  openEntry = '';
  line = '';
  instrument = 0;
  page = { title: '', text: '' };

  private readonly d: AppDeps;
  private readonly game: Game;
  private readonly hud: HTMLElement;
  private readonly layer = h('div');
  private panel: PanelId | null = null;
  private spot: Spot | null = null;
  private dirty = true;
  private drawT = 0;
  private lastFocus: Element | null = null;
  private readonly touch: Touch;

  private readonly place = h('b');
  private readonly under = h('span');
  private readonly wayEl = h('span', { class: 'facing' });
  private readonly hintEl = h('p', { class: 'hint', 'aria-live': 'polite' });
  private readonly vit = h('i');
  private readonly vitN = h('span');
  private readonly mind = h('i');
  private readonly mindN = h('span');
  private readonly xpBar = h('i');
  private readonly xpText = h('span');
  private readonly locks: HTMLElement[] = [];
  private shownLevel = -1;
  private shownXp = -1;
  private readonly cools: HTMLElement[] = [];
  private readonly coolShown = new Float32Array(5).fill(-1);
  private readonly quickIcon = h('span');
  private readonly quickN = h('span', { class: 'n' });
  private readonly promptEl: HTMLElement;
  private readonly promptText = h('span');
  private readonly promptBar = h('i');
  private readonly track = h('div', { class: 'track' });
  private trackKey = '';
  private readonly toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
  private readonly captions = h('div', { class: 'captions', 'aria-live': 'polite' });
  private readonly chatBox: HTMLElement;
  private readonly chatLog = h('ol', { 'aria-live': 'polite', 'aria-label': 'Talk nearby' });
  private readonly chatIn = h('input', { type: 'text', maxlength: 140, 'aria-label': 'Say something to people nearby', placeholder: 'Say something to people nearby', autocomplete: 'off' });
  private readonly fallen: HTMLElement;
  private readonly fallenN = h('span');
  private shownVit = -1;
  private shownMind = -1;
  private shownQuick = '';

  constructor(d: AppDeps) {
    this.d = d;
    this.game = d.game;
    this.audio = d.audio;
    this.prefs = d.prefs;
    this.account = d.account;
    const g = d.game;
    this.touch = new Touch(d.input, g);
    const small = (ico: string, label: string, run: () => void, cls = ''): HTMLElement => h('button', { type: 'button', class: `btn ${cls}`, 'aria-label': label, title: label, click: run }, icon(ico, 22));
    const menu = h('nav', { class: 'menu', 'aria-label': 'Menus' },
      small('shield', 'Character (H)', () => this.toggle('hero')), small('pack', 'Pack (I)', () => this.toggle('inventory')), small('book', 'Journal (J)', () => this.toggle('journal')),
      small('map', 'Map (M)', () => this.toggle('map')), small('cauldron', 'Recipes (K)', () => this.toggle('alchemy')), small('peers', 'People (O)', () => this.toggle('people')),
      small('mask', 'Emotes (T)', () => this.toggle('emote'), 'opt-wide'), small('chat', 'Chat (Enter)', () => this.talk()), small('gear', 'Settings (Esc)', () => this.toggle('settings')));
    const set = SKILLSET[g.hero.allegiance];
    const slot = (ico: Node, key: string, label: string, act: 'attack' | 'skill1' | 'skill2' | 'skill3' | 'consumable'): HTMLElement => {
      const cool = h('span', { class: 'cool' });
      this.cools.push(cool);
      return h('button', { type: 'button', class: 'skill', title: label, 'aria-label': label, click: () => d.input.press(act) }, ico, cool, h('kbd', {}, key));
    };
    const quick = slot(this.quickIcon, '4', 'Quick item', 'consumable');
    quick.append(this.quickN);
    const skills = h('div', { class: 'skills' }, slot(icon('strike', 30), 'Space', 'Strike', 'attack'),
      ...set.map((id, i) => {
        const s = SKILLS[id] ?? (SKILLS[0] as (typeof SKILLS)[number]);
        const b = slot(icon(s.icon, 30), String(i + 1), `${s.name}. ${s.tip}`, `skill${i + 1}` as 'skill1');
        b.append(h('span', { class: 'lock' }, `Level ${SKILL_LEVEL[i] ?? 1}`));
        this.locks.push(b);
        return b;
      }), quick);
    this.promptEl = h('div', { class: 'prompt', hidden: true, click: () => d.input.press('interact') }, h('kbd', {}, 'E'), this.promptText, this.promptBar);
    this.chatBox = h('div', { class: 'chat' }, this.chatLog, h('form', { submit: (e) => {
      e.preventDefault();
      g.say(this.chatIn.value);
      this.hush();
    } }, this.chatIn));
    this.chatIn.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.hush();
      e.stopPropagation();
    });
    this.chatIn.addEventListener('blur', () => this.chatBox.classList.remove('on'));
    this.fallen = h('div', { class: 'fallen', hidden: true }, h('b', {}, 'You are down'), this.fallenN, h('p', {}, 'Another player can help you up. Otherwise you wake at the last fire you rested by, minus some of your contraband.'), button('Wake up at the fire', () => g.yield()));
    this.hud = h('div', { class: 'hud' },
      h('div', { class: 'place' }, this.place, this.under, this.wayEl), menu, this.track, this.hintEl, this.captions, this.promptEl, this.fallen,
      h('div', { class: 'belt' }, h('div', { class: 'vitals' }, h('div', { class: 'gauge' }, this.vit, this.vitN), h('div', { class: 'gauge mind' }, this.mind, this.mindN), h('div', { class: 'xp' }, this.xpText, h('div', {}, this.xpBar))), skills),
      this.chatBox, this.touch.el);
    // A clicked HUD button must not keep the focus, or Space would press it again instead of striking.
    this.hud.addEventListener('pointerdown', (e) => {
      if (e.target instanceof Element && e.target.closest('button')) e.preventDefault();
    });
    d.root.replaceChildren(this.hud, this.layer, this.toasts);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('pointerdown', this.onPointer);
    if (matchMedia('(pointer: coarse)').matches) d.root.classList.add('is-touch');
    d.root.classList.toggle('still', this.prefs.still);
  }

  private readonly onPointer = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') this.d.root.classList.add('is-touch');
  };
  private readonly onKey = (e: KeyboardEvent): void => {
    if (this.panel === 'jam' && !e.repeat && /^Digit[1-8]$/.test(e.code)) {
      this.game.playNote(this.instrument, Number(e.code.slice(5)) - 1);
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape' && this.panel) {
      e.preventDefault();
      this.d.input.take('settings');
      this.close();
      return;
    }
    if (e.key === 'Tab' && this.panel) this.trap(e);
  };
  private trap(e: KeyboardEvent): void {
    const f = [...this.layer.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, select')];
    const first = f[0];
    const last = f[f.length - 1];
    if (!first || !last) return;
    if (!this.layer.contains(document.activeElement)) first.focus();
    else if (e.shiftKey && document.activeElement === first) last.focus();
    else if (!e.shiftKey && document.activeElement === last) first.focus();
    else return;
    e.preventDefault();
  }

  /* ---------------------------------------------------------------- frame */

  /** Reads menu keys and refreshes the HUD. Writes to the page only when a value changed. */
  frame(dt: number): void {
    const g = this.game;
    const p = g.player;
    const inp = this.d.input;
    inp.captured = this.panel !== null && this.panel !== 'jam';
    if (this.panel === 'jam') for (const a of ['skill1', 'skill2', 'skill3', 'consumable'] as const) inp.take(a);
    if (inp.take('inventory')) this.toggle('inventory');
    if (inp.take('alchemy')) this.toggle('alchemy');
    if (inp.take('hero')) this.toggle('hero');
    if (inp.take('journal')) this.toggle('journal');
    if (inp.take('people')) this.toggle('people');
    if (inp.take('map')) this.toggle('map');
    if (inp.take('emote')) this.toggle('emote');
    if (inp.take('settings')) this.toggle('settings');
    if (inp.take('instrument')) this.toggle('jam');
    if (inp.take('chat') && !this.panel) this.talk();

    const v = Math.round(p.vitality);
    if (v !== this.shownVit) {
      this.shownVit = v;
      this.vit.style.transform = `scaleX(${p.vitality / p.max})`;
      this.vitN.replaceChildren(h('span', {}, 'Vitality'), h('span', {}, `${v}/${p.max}`));
    }
    const m = Math.round(p.composure);
    if (m !== this.shownMind) {
      this.shownMind = m;
      this.mind.style.transform = `scaleX(${p.composure / 100})`;
      this.mindN.replaceChildren(h('span', {}, 'Composure'), h('span', {}, String(m)));
    }
    if (g.hero.xp !== this.shownXp) {
      this.shownXp = g.hero.xp;
      this.xpBar.style.transform = `scaleX(${levelPart(g.hero.xp)})`;
      if (g.level !== this.shownLevel) {
        this.shownLevel = g.level;
        this.xpText.textContent = `Level ${g.level}`;
        this.shownVit = -1;
        this.locks.forEach((b, i) => b.classList.toggle('locked', g.level < (SKILL_LEVEL[i] ?? 1)));
        this.touch.unlock(g.level);
      }
    }
    this.cool(0, p.cd[0] as number, SKILLS[0]?.cooldown ?? 1);
    const set = SKILLSET[g.hero.allegiance];
    for (let i = 0; i < 3; i++) this.cool(i + 1, p.cd[set[i] as number] as number, SKILLS[set[i] as number]?.cooldown ?? 1);
    this.cool(4, p.quickCd, 1.2);
    this.touch.frame(g);

    const u = g.use;
    const on = u !== null && !this.panel && p.down < 0;
    if (this.promptEl.hidden === on) {
      this.promptEl.hidden = !on;
      this.promptEl.dataset['on'] = on ? '1' : '0';
    }
    if (on) {
      setText(this.promptText, u.label);
      this.promptBar.style.transform = `scaleX(${g.holding})`;
    }
    if (this.fallen.hidden === p.down >= 0) this.fallen.hidden = p.down < 0;
    if (p.down >= 0) setText(this.fallenN, String(Math.ceil(p.down)));

    this.drawT -= dt;
    if (this.drawT <= 0) {
      this.drawT = 0.25;
      this.slow();
    }
  }
  private cool(i: number, left: number, of: number): void {
    const k = Math.ceil((Math.max(0, left) / of) * 40) / 40;
    if (k === this.coolShown[i]) return;
    this.coolShown[i] = k;
    this.cools[i]?.style.setProperty('--c', String(k));
  }

  /** Which way the view looks: 0 is south, a quarter turn is east. */
  facing = 0;
  /** Four times a second: place names, trackers and any open sheet that went stale. */
  private slow(): void {
    const g = this.game;
    const p = g.player;
    const id = g.regionId();
    const town = TOWNS.find((t) => Math.hypot(t.x - p.x, t.y - p.y) < 15);
    setText(this.place, g.tavern ? TOWNS.find((t) => t.id === g.tavern?.town)?.tavern ?? REGION_NAMES[id] : town ? town.name : REGION_NAMES[id]);
    const d = g.dredge * 100;
    const fog = d < 12 ? 'Clear air' : d < 32 ? 'Thin fog' : d < 55 ? 'Fog' : d < 75 ? 'Thick fog' : 'Very thick fog';
    const how = p.veil > 0 ? `, greased for ${Math.ceil(p.veil)}s` : p.parched > 0 ? ', thirsty' : p.crouch ? ', crouching' : !p.lantern ? ', lantern off' : '';
    const way = POINTS[((Math.round((this.facing / Math.PI) * 4) % 8) + 8) % 8];
    setText(this.under, `${fog}, ${g.daylight > 0.75 ? 'day' : g.daylight > 0.35 ? 'dusk' : 'night'}${how}`);
    setText(this.wayEl, `Facing ${way}`);
    setText(this.hintEl, this.panel ? '' : g.ftue.hint(this.d.root.classList.contains('is-touch')));
    this.tracker();
    const q = g.hero.quick;
    const qn = g.hero.pack[q] ?? 0;
    const key = `${q}:${qn}`;
    if (key !== this.shownQuick) {
      this.shownQuick = key;
      this.quickIcon.replaceChildren(icon(ITEMS[q].icon, 30, ITEMS[q].name));
      this.quickIcon.style.opacity = qn > 0 ? '1' : '.35';
      this.quickN.textContent = String(qn);
    }
    if (!this.dirty) return;
    this.dirty = false;
    // Never pull a sheet out from under somebody who is typing in it.
    const f = document.activeElement;
    if (this.panel && f && this.layer.contains(f) && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return;
    if (this.panel) this.redraw();
  }

  /** The followed quest, any breach and the group, down the right side. */
  private tracker(): void {
    const g = this.game;
    const l = g.hero;
    const parts: string[] = [];
    const out: HTMLElement[] = [];
    const add = (cls: string, head: string, ...rest: string[]): HTMLElement => {
      parts.push(cls, head, ...rest);
      const e = h('div', { class: cls }, h('b', {}, head), ...rest.filter(Boolean).map((s) => h('span', {}, s)));
      out.push(e);
      return e;
    };
    const b = g.breach;
    if (b.open && b.now && !g.ftue.step) {
      const left = Math.max(0, b.now.ends - Date.now()) / 1000;
      const away = Math.round(Math.hypot(b.now.spot.x - g.player.x, b.now.spot.y - g.player.y) / 5) * 5;
      add('breach', `Breach at ${breachName(b.now.spot)}`, `${b.ready ? 'Ready to close' : `${b.kills} of ${BREACH_GOAL} killed`}, ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')} left`, away > 12 ? `${away} paces` : '');
    }
    const a = l.active.find((q) => q.key === l.track);
    const def = a && questOf(a.id);
    const far = g.guide.on && g.guide.label ? Math.round(g.guide.distance / 5) * 5 : -1;
    const where = far < 0 ? '' : far < 5 ? `${g.guide.label}, right here` : `${g.guide.label}, ${far} paces`;
    let trail: HTMLElement | null = null;
    if (a && def) trail = add('on', def.name, def.goal.n > 1 ? `${def.task} (${a.progress}/${def.goal.n})` : def.task, where);
    else if (far >= 0) trail = add('on', 'New quest', where);
    for (const q of l.active) {
      const d = questOf(q.id);
      if (d && q !== a) add('', d.name, d.goal.n > 1 ? `${q.progress}/${d.goal.n}` : '');
    }
    for (const [uid, name] of g.party.members) {
      const peer = g.net.peers.get(uid);
      add('mate', name, peer ? `Level ${peer.card.level}, ${peer.pose.hp <= 0 ? 'down' : `${Math.round(peer.pose.hp)}% Vitality`}` : 'too far away');
    }
    const key = parts.join('|');
    if (key !== this.trackKey) {
      this.trackKey = key;
      this.track.replaceChildren(...out);
      this.arrow = trail && far >= 5 ? h('i', { class: 'way', 'aria-hidden': 'true' }) : null;
      if (this.arrow) trail?.firstElementChild?.prepend(this.arrow);
    }
    // Screen-up is the way the view faces, and turning right is clockwise.
    if (this.arrow) this.arrow.style.transform = `rotate(${(this.facing - Math.atan2(g.guide.x - g.player.x, g.guide.y - g.player.y)).toFixed(2)}rad)`;
  }
  private arrow: HTMLElement | null = null;

  /* ---------------------------------------------------------------- sheets */

  toggle(p: PanelId): void {
    if (this.panel === p) this.close();
    else this.open(p);
  }
  open(p: PanelId, spot?: Spot): void {
    if (!this.panel) this.lastFocus = document.activeElement;
    this.panel = p;
    this.toasts.classList.add('low');
    this.spot = spot ?? null;
    this.tab = '';
    this.line = '';
    this.openEntry = '';
    this.game.stopRoute();
    this.redraw();
    this.layer.querySelector<HTMLElement>('.x')?.focus({ preventScroll: true });
  }
  close(): void {
    if (!this.panel) return;
    this.panel = null;
    this.toasts.classList.remove('low');
    this.layer.replaceChildren();
    if (this.lastFocus instanceof HTMLElement) this.lastFocus.focus({ preventScroll: true });
    this.lastFocus = null;
  }
  redraw(): void {
    if (!this.panel) return;
    const v = PANELS[this.panel](this, this.game, this.spot);
    const old = this.layer.querySelector('.body');
    const scroll = old?.scrollTop ?? 0;
    const focusables = [...this.layer.querySelectorAll<HTMLElement>('button, input, textarea, select')];
    const at = focusables.indexOf(document.activeElement as HTMLElement);
    const sheet = h('section', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': v.title, style: v.width ? `width:min(${v.width}px, 100%)` : undefined },
      h('header', {}, h('div', { class: 'grow' }, h('h2', {}, v.title), v.sub ? h('p', {}, v.sub) : null), h('button', { type: 'button', class: 'x', 'aria-label': 'Close', click: () => this.close() }, icon('close', 22))),
      v.tabs ? h('div', { class: 'tabs', role: 'tablist' }, ...v.tabs.map((t) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(t.id === v.tab), click: () => { this.tab = t.id; this.redraw(); this.layer.querySelector('.body')?.scrollTo(0, 0); } }, t.name))) : null, v.body);
    this.layer.replaceChildren(h('div', { class: 'veil', pointerdown: (e) => e.target === e.currentTarget && this.close() }, sheet));
    v.body.scrollTop = scroll;
    if (at >= 0) this.layer.querySelectorAll<HTMLElement>('button, input, textarea, select')[at]?.focus({ preventScroll: true });
  }
  read(title: string, text: string): void {
    this.page = { title, text };
    this.open('echo');
  }
  changed(): void {
    this.dirty = true;
  }

  /* ---------------------------------------------------------------- messages */

  toast(text: string, tone: Tone = 'plain'): void {
    for (const old of this.toasts.children) if (old.textContent === text) old.remove();
    const t = h('div', { class: `toast ${tone}` }, text);
    this.toasts.append(t);
    while (this.toasts.childElementCount > 3) this.toasts.firstElementChild?.remove();
    setTimeout(() => t.remove(), 2600 + text.length * 45);
  }
  caption(text: string): void {
    if (!this.prefs.captions) return;
    for (const c of this.captions.children) if (c.textContent === text) return;
    const c = h('span', {}, text);
    this.captions.append(c);
    while (this.captions.childElementCount > 2) this.captions.firstElementChild?.remove();
    setTimeout(() => c.remove(), 3200);
  }
  chat(name: string, text: string, kind: 'say' | 'emote' | 'system'): void {
    this.chatLog.append(h('li', { class: kind }, h('b', {}, name), kind === 'say' ? ': ' : ' ', text));
    while (this.chatLog.childElementCount > 7) this.chatLog.firstElementChild?.remove();
  }
  private talk(): void {
    this.chatBox.classList.add('on');
    this.chatIn.focus();
  }
  private hush(): void {
    this.chatIn.value = '';
    this.chatIn.blur();
    this.chatBox.classList.remove('on');
  }
  era(era: Era): void {
    const e = ERAS[era];
    // The hook also fires while the game object is still being built, before there is a page to draw on.
    queueMicrotask(() => {
      this.audio.cue('era', this.game.player.x, this.game.player.y);
      this.read(e.name, e.text);
    });
  }

  /* ---------------------------------------------------------------- keeping */

  backupCode(): Promise<string> {
    this.game.save();
    return encodeSave(this.game.hero);
  }
  async protect(pass: string): Promise<void> {
    this.account = await this.d.store.upgrade(this.account.id, pass);
    (document.activeElement as HTMLElement | null)?.blur();
    this.changed();
    this.redraw();
  }
  async exportWorld(): Promise<void> {
    const text = await exportSnapshot(this.game.state);
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    h('a', { href: url, download: 'world-state.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    this.toast('Saved to your downloads as world-state.json.', 'good');
  }
  setPref(k: keyof Prefs, on: boolean): void {
    this.prefs[k] = on;
    savePrefs(this.prefs);
    this.d.root.classList.toggle('still', this.prefs.still);
    this.d.onPrefs(this.prefs);
  }
  leave(): void {
    this.game.save();
    this.game.net.close();
    setTimeout(() => location.reload(), 150);
  }
}
