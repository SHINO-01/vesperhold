/** The first few minutes. Each step says what to do and where, and a gold trail leads there. */
import type { Game } from './Game.ts';
import { SPAWN, townOf } from './World.ts';

export type FtueStep = 'fern' | 'bell' | 'tavern' | 'chronicle' | 'contract';
const ORDER: readonly FtueStep[] = ['fern', 'bell', 'tavern', 'chronicle', 'contract'];
const HINT: Record<FtueStep, (touch: boolean) => string> = {
  fern: (t) => `Follow the gold lights to the Salt-Fern by the cart, then ${t ? 'tap the hand button' : 'hold still and press E'} to pick it.`,
  bell: (t) => `Head east along the road. If you meet a Hollowed, crouch (${t ? 'the bent figure' : 'C'}) and go round it.`,
  tavern: () => "Get indoors before your nerves go. The Drowned Lantern is the tavern in Vesperhold.",
  chronicle: (t) => `Find the town board outside and open one of the entries. ${t ? 'Tap the hand button' : 'Press E'} to read it.`,
  contract: () => "Pick up some work from the notice board.",
};

export class Ftue {
  private readonly game: Game;
  /** Where the trail leads. Meaningless once `done`. */
  gx = 0;
  gy = 0;
  constructor(game: Game) {
    this.game = game;
  }
  get step(): FtueStep | null {
    return ORDER[this.game.hero.ftue] ?? null;
  }
  hint(touch: boolean): string {
    const s = this.step;
    return s ? HINT[s](touch) : '';
  }

  /** Marks a step finished. Steps can be completed early; the trail then skips ahead. */
  did(step: FtueStep, ok = true): void {
    if (!ok || this.step !== step) return;
    const g = this.game;
    g.hero.ftue++;
    g.audio.cue('chime', g.player.x, g.player.y, 0.5);
    g.xp(15);
    if (this.step === null) {
      g.hero.credibility = Math.min(100, g.hero.credibility + 3);
      g.ui.toast('The trail will follow whichever quest you pick in your journal from now on.', 'gold');
    }
    g.guide.aim();
    g.ui.changed();
    g.save();
  }

  /** Ten times a second: aims the trail and notices passive steps. */
  tick(): void {
    const s = this.step;
    if (!s) return;
    const g = this.game;
    const p = g.player;
    const town = townOf('sunken');
    switch (s) {
      case 'fern': {
        const f = g.uses.floraNear(p.x, p.y, 18, 'saltFern');
        this.gx = f?.x ?? SPAWN.x + 3.2;
        this.gy = f?.y ?? SPAWN.y + 1.1;
        if ((g.hero.pack.saltFern ?? 0) > 0) this.did('fern');
        break;
      }
      case 'bell':
        this.gx = SPAWN.x + 13;
        this.gy = SPAWN.y + 1;
        if (Math.hypot(this.gx - p.x, this.gy - p.y) < 8.5) {
          g.audio.cue('falseBell', this.gx, this.gy);
          g.ui.caption('[A bell rings, close by]');
          g.learn('anomaly:falseBell');
          g.learn('anomaly:hollowed');
          g.ui.toast("Careful, that's a Hollowed up ahead. Crouch, and it'll probably walk straight past you.");
          this.did('bell');
        }
        break;
      case 'tavern':
        this.at(`${town.id}:tavern`);
        if (p.indoors) this.did('tavern');
        break;
      case 'chronicle':
        this.at(`${town.id}:board`);
        break;
      case 'contract':
        this.at(`${town.id}:contracts`);
        if (g.hero.active.length > 0) this.did('contract');
        break;
    }
  }
  private at(id: string): void {
    const s = this.game.spot(id);
    if (!s) return;
    this.gx = s.x;
    this.gy = s.y;
  }
}
