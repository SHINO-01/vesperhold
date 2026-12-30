/** Where to go next: turns the tutorial step or the followed quest into a point on the map. */
import { RECIPES } from './Alchemy.ts';
import { FLORA_IDS, type FloraId } from './content/flora.ts';
import { MOBS, type MobId } from './content/creatures.ts';
import type { ItemId, RecipeId } from './content/items.ts';
import { ITEMS } from './content/items.ts';
import { NPCS } from './content/npcs.ts';
import type { Game } from './Game.ts';
import { type QuestDef, nextStory, questOf } from './Quests.ts';
import { LANDMARKS, type Spot, type SpotType, TOWNS } from './World.ts';
import { Wayfinder } from './Wayfinder.ts';
import { SABOTAGE, TRIBUTE } from './worldOps.ts';

export class Guide {
  private readonly game: Game;
  on = false;
  x = 0;
  y = 0;
  /** What is at the end of the trail, such as `nearest Salt-Fern`. */
  label = '';
  private readonly way: Wayfinder;

  constructor(game: Game) {
    this.game = game;
    this.way = new Wayfinder(game.world);
  }
  get distance(): number {
    return Math.hypot(this.x - this.game.player.x, this.y - this.game.player.y);
  }

  /** The next stretch of the walk: the goal itself when it is close, or a point on the way there. */
  leg(x: number, y: number): { readonly x: number; readonly y: number } {
    if (Math.hypot(this.x - x, this.y - y) < 26) return this;
    this.way.aim(this.x, this.y);
    return this.way.leg(x, y, 26) ? this.way.to : this;
  }

  /** Once a second, and whenever the followed quest changes. */
  aim(): void {
    const g = this.game;
    this.on = false;
    if (g.ftue.step) {
      this.on = true;
      this.x = g.ftue.gx;
      this.y = g.ftue.gy;
      this.label = '';
      return;
    }
    const a = g.hero.active.find((q) => q.key === g.hero.track);
    const def = a ? questOf(a.id) : undefined;
    if (def) this.quest(def);
    else if (g.hero.active.length === 0) {
      // Nothing in hand, so point at whoever has the next part of the story.
      const next = nextStory(g.hero);
      const who = next && NPCS.find((n) => n.id === next.def.giver);
      if (who) this.to(g.world.spots.find((s) => s.npc?.id === who.id), who.name);
    }
  }

  private to(at: { x: number; y: number } | null | undefined, label: string): void {
    if (!at) return;
    this.on = true;
    this.x = at.x;
    this.y = at.y;
    this.label = label;
  }
  private near(ok: (s: Spot) => boolean): Spot | null {
    const p = this.game.player;
    let best: Spot | null = null;
    let bestD = 1e9;
    for (const s of this.game.world.spots) {
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < bestD && ok(s)) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }
  private kind(type: SpotType): Spot | null {
    return this.near((s) => s.type === type && this.game.uses.ready(s.id));
  }
  private mob(kind: MobId): { x: number; y: number } | null {
    const { mobs, player } = this.game;
    let best = -1;
    let bestD = 1e9;
    for (let i = 0; i < mobs.squad; i++) {
      if (mobs.def(i).id !== kind || !mobs.alive(i)) continue;
      const d = Math.hypot((mobs.x[i] as number) - player.x, (mobs.y[i] as number) - player.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best < 0 ? null : { x: mobs.x[best] as number, y: mobs.y[best] as number };
  }
  /** Nearest plant or animal that gives an item. */
  private source(id: ItemId): void {
    const g = this.game;
    if ((FLORA_IDS as readonly string[]).includes(id)) this.to(g.uses.floraNear(g.player.x, g.player.y, 400, id as FloraId), ITEMS[id].name);
    else {
      const from = (Object.keys(MOBS) as MobId[]).find((k) => MOBS[k].loot.some(([i]) => i === id));
      if (from) this.to(this.mob(from), MOBS[from].name);
    }
  }

  private quest(def: QuestDef): void {
    const g = this.game;
    const { goal } = def;
    const has = (id: ItemId): boolean => (g.hero.pack[id] ?? 0) > 0;
    switch (goal.on) {
      case 'gather': return this.source(goal.what);
      case 'slay': return this.to(this.mob(goal.what), MOBS[goal.what].name);
      case 'craft': {
        const needs = RECIPES.find((r) => r.id === (goal.what as RecipeId))?.needs ?? {};
        const missing = (Object.keys(needs) as ItemId[]).find((k) => !has(k));
        return missing ? this.source(missing) : this.to(this.kind('cauldron'), 'cauldron');
      }
      case 'deliver':
        return g.hero.crates > 0 ? this.to(this.near((s) => s.type === 'market' && s.town !== g.hero.crateFrom), 'stall in another town') : this.to(this.kind('stable'), 'mule drover');
      case 'rift': return this.to(this.kind('rift'), 'fissure');
      case 'breach': return g.breach.open && g.breach.now ? this.to(g.breach.now.spot, 'breach') : undefined;
      case 'publish':
        return goal.what === 'leak' && !has('testimony') ? this.to(this.kind('timebleed'), 'Time-Bleed') : this.to(this.kind('board'), 'town board');
      case 'sabotage': {
        const kinds = Object.values(SABOTAGE);
        const armed = kinds.filter((k) => has(k.item));
        // Bell-Moss is the easiest of the four to come by.
        return armed.length > 0 ? this.to(this.near((s) => armed.some((k) => k.spot === s.type) && g.uses.ready(s.id)), 'something to break') : this.source('bellMoss');
      }
      case 'tribute': {
        const gift = (Object.keys(TRIBUTE) as ItemId[]).some(has);
        return gift ? this.to(this.kind('wyrm'), 'Vharoth') : this.source('emberCap');
      }
      case 'find': {
        if (goal.what === 'truth:wyrm') return this.to(this.kind('wyrm'), 'Iron Basin');
        if (goal.what === 'truth:pit') return this.to(g.world.spots.find((s) => s.type === 'cache'), 'East Pit');
        const id = goal.what.replace('place:', '');
        const place = TOWNS.find((t) => t.id === id) ?? LANDMARKS.find((l) => l.id === id);
        return this.to(place, place?.name ?? '');
      }
    }
  }
}
