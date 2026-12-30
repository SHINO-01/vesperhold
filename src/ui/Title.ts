/** The title screen: pick a character, make one, restore one from a backup code, or delete one. */
import { ACCENTS, FACES, HOODS, LANTERNS, type Look, MANTLES } from '../game/content/looks.ts';
import { ALLEGIANCES, type Allegiance, FACTIONS } from '../game/content/factions.ts';
import { FRAGMENTS } from '../game/content/lore.ts';
import { ORIGIN_IDS, type Character, type OriginId, cleanText, createCharacter } from '../game/character.ts';
import { levelOf } from '../game/Progress.ts';
import { startSpot } from '../game/World.ts';
import type { Account, SaveStore } from '../net/SaveStore.ts';
import { paintDoll } from './Doll.ts';
import { icon, waxSeal } from './ProceduralIcons.ts';
import { ago, button, h } from './dom.ts';

const GIFTS: Record<Allegiance, { who: string; text: string }> = {
  iron: { who: 'Knight', text: '20 extra Vitality and two Ward-Spikes. Guards never search you.' },
  conclave: { who: 'Wizard', text: 'Fights at range and closes fissures twice as fast. The Cinder-Scars don\'t bother you.' },
  briar: { who: 'Witch', text: 'Heals, traps, picks an extra plant every time and sometimes brews two bottles for one.' },
  lantern: { who: 'Smuggler', text: '8 extra pack slots. The merchants haven\'t noticed you yet.' },
};
const ORIGINS: Record<OriginId, { name: string; text: string }> = {
  scribe: { name: 'Sacked scribe', text: '15 extra Credibility.' },
  dredger: { name: 'Dike worker', text: '10 extra Vitality and two Ember-Caps.' },
  runner: { name: 'Salt runner', text: '15 less suspicion with everybody.' },
};
const BUILDS = ['Slim', 'Average', 'Broad'] as const;
const WEAPON = { iron: 'sword', conclave: 'staff', briar: 'sickle', lantern: 'hook' } as const;
const hex = (c: readonly [number, number, number]): string => `rgb(${c.join(',')})`;

export interface Entry { hero: Character; account: Account; fresh: boolean }

export class Title {
  private readonly root: HTMLElement;
  private readonly store: SaveStore;
  private resolve: (e: Entry) => void = () => {};

  constructor(root: HTMLElement, store: SaveStore) {
    this.root = root;
    this.store = store;
  }

  /** Shows the title until somebody picks a character. */
  async choose(): Promise<Entry> {
    const done = new Promise<Entry>((r) => (this.resolve = r));
    await this.front();
    return done;
  }
  private enter(account: Account, fresh: boolean): void {
    this.root.replaceChildren();
    this.resolve({ hero: account.hero, account, fresh });
  }

  private async front(): Promise<void> {
    const accounts = await this.store.accounts();
    const list = accounts.map((a) => {
      const c = a.hero;
      return h('li', { class: 'row' }, h('button', { type: 'button', class: 'name', click: () => (a.guest ? this.enter(a, false) : this.unlock(a)) },
        waxSeal(c.allegiance, 46),
        h('span', { class: 'grow' }, h('b', {}, c.title ? `${c.name}, ${c.title}` : c.name), h('small', {}, `Level ${levelOf(c.xp)} ${GIFTS[c.allegiance].who.toLowerCase()}, played ${ago(c.updatedAt)}${a.guest ? '' : ', needs a password'}`))),
      h('button', { type: 'button', class: 'btn bin', 'aria-label': `Delete ${c.name}`, title: `Delete ${c.name}`, click: () => this.remove(a) }, icon('close', 18)));
    });
    this.root.replaceChildren(h('main', { class: 'title' },
      h('h1', {}, 'Vesperhold'),
      h('p', { class: 'say' }, "It's been thirty years since the last dragon was killed, and the fog still hasn't cleared up. The Crown would like you to stop asking about that."),
      list.length ? h('ul', { class: 'names' }, ...list) : null,
      h('div', { class: 'row wrap' },
        button('New character', () => this.create(), 'main'),
        button('Restore from backup', () => this.restore()))));
  }

  private remove(a: Account): void {
    const pass = h('input', { type: 'password', autocomplete: 'current-password' });
    const err = h('p', { class: 'err', role: 'alert' });
    const form = h('form', {
      class: 'body stack',
      submit: (e) => {
        e.preventDefault();
        void (async () => {
          if (!a.guest) await this.store.login(a.name, pass.value);
          await this.store.remove(a.id);
          await this.front();
        })().catch((x: Error) => (err.textContent = x.message));
      },
    }, h('p', {}, `This deletes ${a.name}, level ${levelOf(a.hero.xp)}, from this browser. You can't undo it unless you have a backup code.`),
    a.guest ? null : h('label', { class: 'field' }, h('span', {}, 'Password'), pass), err,
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn main' }, `Delete ${a.name}`), button('Keep', () => void this.front())));
    this.sheet(`Delete ${a.name}?`, '', form);
  }

  private sheet(title: string, sub: string, body: HTMLElement): HTMLElement {
    const x = h('button', { type: 'button', class: 'x', 'aria-label': 'Back', click: () => void this.front() }, icon('close', 22));
    const s = h('section', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('header', {}, h('div', { class: 'grow' }, h('h2', {}, title), sub ? h('p', {}, sub) : null), x), body);
    this.root.replaceChildren(h('div', { class: 'veil', keydown: (e) => (e as KeyboardEvent).key === 'Escape' && void this.front() }, s));
    return s;
  }

  private unlock(a: Account): void {
    const pass = h('input', { type: 'password', autocomplete: 'current-password' });
    const err = h('p', { class: 'err', role: 'alert' });
    const go = h('button', { type: 'submit', class: 'btn main' }, 'Play');
    const form = h('form', {
      class: 'body stack',
      submit: (e) => {
        e.preventDefault();
        go.disabled = true;
        err.textContent = '';
        this.store.login(a.name, pass.value).then((v) => this.enter(v, false)).catch((x: Error) => {
          err.textContent = x.message;
          go.disabled = false;
          pass.select();
        });
      },
    }, h('label', { class: 'field' }, h('span', {}, 'Password'), pass), err, h('div', { class: 'row' }, go));
    this.sheet(a.name, `Level ${levelOf(a.hero.xp)} ${GIFTS[a.hero.allegiance].who.toLowerCase()}`, form);
    pass.focus();
  }

  private restore(): void {
    const area = h('textarea', { spellcheck: 'false', required: true, placeholder: 'VH1....', rows: 6 });
    const err = h('p', { class: 'err', role: 'alert' });
    const form = h('form', {
      class: 'body stack',
      submit: (e) => {
        e.preventDefault();
        err.textContent = '';
        this.store.importCode(area.value).then((a) => this.enter(a, false)).catch((x: Error) => (err.textContent = x.message));
      },
    }, h('label', { class: 'field' }, h('span', {}, 'Paste your backup code'), area), err, h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn main' }, 'Restore and play')));
    this.sheet('Restore from backup', 'You can copy a backup code from Settings while playing.', form);
    area.focus();
  }

  private create(): void {
    const look: Look = { build: 1, mantle: 1, hood: 0, accent: 0, lantern: 0, weapon: 'hook', face: 0 };
    let allegiance: Allegiance = 'lantern';
    let origin: OriginId = 'dredger';
    const canvas = h('canvas', { role: 'img', 'aria-label': 'Your character' });
    const says = h('p', { class: 'dim' });
    const draw = (): void => {
      look.weapon = WEAPON[allegiance];
      paintDoll(canvas, look);
      says.textContent = FRAGMENTS[origin].text;
    };
    const radios = (legend: string, group: string, items: readonly { v: string; label: Node | string; on: boolean; cls?: string }[], pick: (v: string) => void): HTMLElement =>
      h('fieldset', {}, h('legend', {}, legend), h('div', { class: 'opts' }, ...items.map((i) => {
        const input = h('input', { type: 'radio', name: group, value: i.v, checked: i.on, change: () => { pick(i.v); draw(); } });
        return h('label', { class: `opt ${i.cls ?? ''}` }, input, i.label);
      })));
    const swatches = (legend: string, group: 'mantle' | 'accent', set: readonly { name: string; c: readonly [number, number, number] }[]): HTMLElement =>
      radios(legend, group, set.map((s, i) => ({ v: String(i), on: look[group] === i, label: h('span', { class: 'row', style: 'gap:8px' }, h('i', { style: `background:${hex(s.c)}` }), s.name) })), (v) => (look[group] = Number(v)));

    const name = h('input', { type: 'text', maxlength: 20, minlength: 2, required: true, autocomplete: 'username', placeholder: 'Edda Marrow' });
    const title = h('input', { type: 'text', maxlength: 24, autocomplete: 'off', placeholder: 'the Unlucky' });
    const pass = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Optional' });
    const err = h('p', { class: 'err', role: 'alert' });
    const go = h('button', { type: 'submit', class: 'btn main' }, 'Start playing');
    const card = (seal: Node | null, head: string, sub: string): Node => {
      const f = h('span', { class: 'row', style: 'align-items:flex-start' });
      if (seal) f.append(seal);
      f.append(h('span', {}, h('b', {}, head), h('small', {}, sub)));
      return f;
    };

    const picks = h('div', { class: 'picks' },
      h('label', { class: 'field' }, h('span', {}, 'Name'), name),
      h('label', { class: 'field' }, h('span', {}, 'Title (optional)'), title),
      radios('Face', 'face', FACES.map((_, i) => ({ v: String(i), label: String(i + 1), on: look.face === i })), (v) => (look.face = Number(v))),
      radios('Build', 'build', BUILDS.map((b, i) => ({ v: String(i), label: b, on: look.build === i })), (v) => (look.build = Number(v))),
      swatches('Cloak', 'mantle', MANTLES),
      radios('Headwear', 'hood', HOODS.map((b, i) => ({ v: String(i), label: b, on: look.hood === i })), (v) => (look.hood = Number(v))),
      radios('Lantern', 'lantern', LANTERNS.map((l, i) => ({ v: String(i), on: look.lantern === i, label: h('span', { class: 'row', style: 'gap:8px' }, h('i', { style: `background:#${l.hex.toString(16)}` }), l.name) })), (v) => (look.lantern = Number(v))),
      swatches('Trim', 'accent', ACCENTS),
      radios('Side', 'allegiance', ALLEGIANCES.map((a) => ({ v: a, on: a === allegiance, cls: 'card', label: card(waxSeal(a, 48), `${GIFTS[a].who}, ${FACTIONS[a].name}`, GIFTS[a].text) })), (v) => (allegiance = v as Allegiance)),
      radios('Background', 'origin', ORIGIN_IDS.map((o) => ({ v: o, on: o === origin, cls: 'card', label: card(null, ORIGINS[o].name, ORIGINS[o].text) })), (v) => (origin = v as OriginId)),
      h('label', { class: 'field' }, h('span', {}, 'Password, if other people use this computer'), pass),
      err, h('div', { class: 'row' }, go));

    const form = h('form', {
      class: 'body maker',
      submit: (e) => {
        e.preventDefault();
        void this.start(name, title.value, look, allegiance, origin, pass.value, err, go);
      },
    }, h('div', { class: 'doll' }, canvas, h('div', { class: 'stack', style: 'gap:4px' }, h('b', {}, 'In your pocket'), says)), picks);
    const s = this.sheet('New character', '', form);
    s.style.width = 'min(920px, 100%)';
    draw();
    name.focus();
  }

  private async start(name: HTMLInputElement, title: string, look: Look, allegiance: Allegiance, origin: OriginId, pass: string, err: HTMLElement, go: HTMLButtonElement): Promise<void> {
    const { weapon: _w, ...rest } = look;
    const clean = cleanText(name.value);
    err.textContent = '';
    if (clean.length < 2) {
      err.textContent = 'Your name needs at least two letters.';
      name.focus();
      return;
    }
    go.disabled = true;
    try {
      const hero = createCharacter({ name: clean, title, look: rest, allegiance, origin }, startSpot(), crypto.randomUUID());
      this.enter(await this.store.create(hero, pass === '' ? null : pass), true);
    } catch (x) {
      err.textContent = x instanceof Error ? x.message : 'Could not save your character.';
      go.disabled = false;
    }
  }
}
