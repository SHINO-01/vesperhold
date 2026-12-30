/** Business done face to face: trade, smuggling, storage, secret work, redaction and tribute. */
import { give, take } from './Alchemy.ts';
import { craft } from './Alchemy.ts';
import { SUBFACTIONS, type SubfactionId } from './content/factions.ts';
import { ITEMS, type ItemId, type RecipeId } from './content/items.ts';
import type { NpcDef } from './content/npcs.ts';
import { buyPrice, cratePayout, sellPrice } from './Economy.ts';
import type { Game } from './Game.ts';
import { TOWNS, townOf, type TownId } from './World.ts';
import { TRIBUTE } from './worldOps.ts';
import { XP, rankOf } from './Progress.ts';
import { FRAGMENTS } from './content/lore.ts';

export const CRATE_COST = 14;
export const MULE_FEE = 8;
export const BRIBE = 25;
export const JOIN_CREDIBILITY = 18;
/** What every Red Seal stall keeps in stock, plus one local good per region. */
const STAPLES: readonly ItemId[] = ['linen', 'saltFern', 'wardSpike', 'emberCap', 'griefWillow'];
const LOCAL: Record<string, readonly ItemId[]> = { gilded: ['crownsClover'], salt: ['choirReed', 'rawSalt'], blackbough: ['shroudVine', 'bellMoss'], cinder: ['glassBeetle'], sunken: ['carpFlesh'] };

export class Dealings {
  private readonly game: Game;
  constructor(game: Game) {
    this.game = game;
  }

  stock(): ItemId[] {
    return [...STAPLES, ...(LOCAL[this.game.regionId()] ?? [])];
  }
  get taxHalted(): boolean {
    return this.game.region().taxHaltUntil.v > Date.now();
  }
  buyCost(id: ItemId): number {
    return buyPrice(id, this.game.region().priceModifier.v);
  }
  sellGain(id: ItemId): number {
    return sellPrice(id, this.game.region().priceModifier.v, this.taxHalted);
  }

  buy(id: ItemId): boolean {
    const g = this.game;
    const cost = this.buyCost(id);
    if (!this.stock().includes(id)) return false;
    if (g.hero.crowns < cost) return this.no("You can't afford that.");
    if (!g.gain(id, 1)) return false;
    g.hero.crowns -= cost;
    if (id === 'saltFern') g.net.op(g.chunk(), { t: 'trade', region: g.regionId(), fern: -1 });
    return this.done();
  }
  sell(id: ItemId, n = 1): boolean {
    const g = this.game;
    const each = this.sellGain(id);
    if (ITEMS[id].price <= 0) return this.no('Nobody will buy that.');
    if (!take(g.hero.pack, id, n)) return this.no('You do not have that many.');
    g.hero.crowns += each * n;
    if (id === 'saltFern') g.net.op(g.chunk(), { t: 'trade', region: g.regionId(), fern: n });
    if (ITEMS[id].contraband) g.notoriety('redseal', 1);
    return this.done();
  }
  private done(): true {
    const g = this.game;
    g.audio.cue('coin', g.player.x, g.player.y);
    g.ui.changed();
    return true;
  }
  private no(why: string): false {
    const g = this.game;
    g.ui.toast(why, 'bad');
    g.audio.cue('error', g.player.x, g.player.y);
    return false;
  }

  /* ---------------------------------------------------------------- smuggling */

  load(crates: number, town: TownId): boolean {
    const g = this.game;
    const n = Math.floor(crates);
    if (g.hero.crates > 0) return this.no("You've already got a loaded mule.");
    if (n < 1 || n > 3) return false;
    const cost = MULE_FEE + CRATE_COST * n;
    if (g.hero.crowns < cost) return this.no("You can't afford that many.");
    g.hero.crowns -= cost;
    g.hero.crates = n;
    g.hero.crateFrom = town;
    g.player.setMule(true);
    g.learn('mob:boneMule');
    g.audio.cue('mule', g.player.x, g.player.y);
    g.ui.toast(`${n === 1 ? 'One crate' : `${n} crates`} loaded. Sell in any other town, and keep the mule out of deep water or you'll be there all day.`, 'gold');
    g.save();
    return this.done();
  }
  payout(town: TownId): number {
    const g = this.game;
    const to = TOWNS.find((t) => t.id === town);
    const from = TOWNS.find((t) => t.id === g.hero.crateFrom) ?? townOf('sunken');
    if (!to || g.hero.crates < 1 || to.id === from.id) return 0;
    return Math.round((1 + rankOf(g.hero.trades.haul) * 0.03) * cratePayout(g.hero.crates, g.state.regions[to.region].dredgeLevel.v, Math.hypot(to.x - from.x, to.y - from.y)));
  }
  deliver(town: TownId): boolean {
    const g = this.game;
    const pay = this.payout(town);
    if (pay <= 0) return this.no(g.hero.crates > 0 ? 'You bought these here. Take them to another town.' : "You haven't got any crates.");
    const n = g.hero.crates;
    if (!g.op({ t: 'deliver', region: g.regionId(), crates: n })) return false;
    g.hero.crates = 0;
    g.hero.crateFrom = '';
    g.hero.crowns += pay;
    g.player.setMule(false);
    g.notoriety('redseal', 4 * n);
    g.notoriety('lantern', -2);
    g.hero.deeds++;
    g.xp(XP.crate * n);
    g.practise('haul', 5 * n);
    g.advance('deliver', 'crate', n);
    g.ui.toast(`Sold ${n === 1 ? 'the crate' : `${n} crates`} for ${pay} crowns.`, 'gold');
    g.save();
    return this.done();
  }

  /* ---------------------------------------------------------------- alchemy and storage */

  brew(id: RecipeId): boolean {
    const g = this.game;
    const n = craft(g.hero.pack, id, g.hero.allegiance, Math.random(), rankOf(g.hero.trades.brew));
    if (n === 0) return this.no("You're missing an ingredient.");
    g.audio.cue('brew', g.player.x, g.player.y);
    g.learn(`brew:${id}`);
    g.xp(XP.brew);
    g.practise('brew', 3);
    g.advance('craft', id, n);
    g.ui.toast(n > 1 ? `Got two bottles of ${ITEMS[id].name} out of that.` : `Brewed ${ITEMS[id].name}.`, 'good');
    g.ui.changed();
    return true;
  }
  bank(id: ItemId, deposit: boolean): void {
    const l = this.game.hero;
    if (deposit) {
      const n = l.pack[id] ?? 0;
      if (n > 0 && take(l.pack, id, n)) give(l.bank, id, n);
    } else {
      const n = Math.min(12, l.bank[id] ?? 0);
      if (n > 0 && this.game.gain(id, n)) take(l.bank, id, n);
    }
    this.game.ui.changed();
  }
  rest(): void {
    const g = this.game;
    g.player.mend(g.player.max, 100);
    if (g.tavern?.town) g.hero.hearth = `${g.tavern.town}:hearth`;
    g.ui.toast('You feel a lot better. If you go down, you\'ll wake up here.', 'good');
    g.save();
    g.ui.changed();
  }

  /* ---------------------------------------------------------------- secret work */

  /** Whether a contact will say who they really are to this player. */
  trusts(n: NpcDef): boolean {
    return n.sub !== undefined && (this.game.hero.sub === n.sub || this.game.hero.credibility >= JOIN_CREDIBILITY);
  }
  join(sub: SubfactionId): void {
    const g = this.game;
    const l = g.hero;
    if (l.sub === sub || l.credibility < JOIN_CREDIBILITY) return;
    const old = l.sub;
    l.sub = sub;
    l.deeds = 0;
    if (old) {
      l.credibility = Math.max(0, l.credibility - (SUBFACTIONS[old].rival === sub ? 12 : 5));
      g.ui.toast(`You've joined ${SUBFACTIONS[sub].name}. ${SUBFACTIONS[old].name} won't be happy.`, 'gold');
    } else g.ui.toast(`You've joined ${SUBFACTIONS[sub].name}. Keep it to yourself.`, 'gold');
    g.audio.cue('seal', g.player.x, g.player.y);
    g.save();
    g.ui.changed();
  }
  /** Turns one finished piece of secret work into pressure on the four meters. */
  report(sub: SubfactionId): void {
    const g = this.game;
    if (g.hero.sub !== sub) return;
    if (g.hero.deeds < 1) {
      this.no("You've nothing to report yet. Sabotage, leaks, smuggled crates and closed rifts all count.");
      return;
    }
    if (!g.op({ t: 'deed', sub })) return;
    g.hero.deeds--;
    g.hero.crowns += 12;
    g.xp(XP.ward);
    g.ui.toast('They pass it on, and slip you 12 crowns.', 'gold');
    this.done();
  }
  bribe(): void {
    const g = this.game;
    if (g.hero.crowns < BRIBE) {
      this.no(`They want ${BRIBE}.`);
      return;
    }
    g.hero.crowns -= BRIBE;
    g.notoriety('iron', -15);
    g.ui.toast('Funny how paperwork goes missing. The Order is less interested in you.', 'plain');
    this.done();
  }
  /** With True-Tongue active, an officer says what the sealed orders say. */
  question(n: NpcDef): string | null {
    const g = this.game;
    if (g.player.tongue <= 0) return null;
    g.player.tongue = 0;
    g.hero.credibility = Math.min(100, g.hero.credibility + 4);
    g.hero.deeds++;
    g.save();
    g.ui.changed();
    const faction = n.faction ?? 'iron';
    return TRUTHS[faction] ?? TRUTHS['iron'] ?? null;
  }

  /** The page every newcomer arrives with. */
  readPage(): void {
    const f = FRAGMENTS[this.game.hero.origin];
    this.game.ui.read(f.title, f.text);
  }

  /** What the carter charges to a town, or null when they will not go. */
  fare(town: TownId): number | null {
    const g = this.game;
    const to = TOWNS.find((t) => t.id === town);
    if (!to || !g.hero.codex.includes(`place:${town}`) || g.hero.crates > 0) return null;
    return 5 + Math.round(Math.hypot(to.x - g.player.x, to.y - g.player.y) / 12);
  }
  ride(town: TownId): void {
    const g = this.game;
    const cost = this.fare(town);
    const at = g.spot(`${town}:stable`) ?? TOWNS.find((t) => t.id === town);
    if (cost === null || !at) return;
    if (g.hero.crowns < cost) {
      this.no("You can't afford the fare.");
      return;
    }
    g.hero.crowns -= cost;
    g.ui.close();
    g.journey(at.x, at.y + 1.2);
    this.done();
  }

  redact(hash: string): boolean {
    const g = this.game;
    if (!g.op({ t: 'redact', region: g.regionId(), hash, proof: { ghostInk: g.hero.pack.ghostInk ?? 0 } }, { ghostInk: 1 })) return false;
    g.notoriety('censors', 4);
    g.hero.deeds++;
    g.audio.cue('paper', g.player.x, g.player.y);
    return true;
  }
  forge(): boolean {
    const g = this.game;
    if (!g.op({ t: 'taxhalt', region: g.regionId(), proof: { ghostInk: g.hero.pack.ghostInk ?? 0 } }, { ghostInk: 1 })) return false;
    g.notoriety('redseal', 8);
    g.hero.deeds++;
    g.ui.toast('Nobody will look at that too closely. No tax here for three days.', 'gold');
    g.audio.cue('seal', g.player.x, g.player.y);
    return true;
  }

  tribute(id: ItemId): void {
    const g = this.game;
    if (!TRIBUTE[id] || (g.hero.pack[id] ?? 0) < 1) return;
    if (!g.op({ t: 'wyrm', proof: { [id]: 1 } }, { [id]: 1 })) return;
    g.player.mend(20, 40);
    g.xp(XP.tribute);
    g.advance('tribute', 'wyrm', 1);
    g.notoriety('wardens', -5);
    g.audio.cue('rift', g.player.x, g.player.y, 0.6);
    if (Math.random() < 0.18 && g.gain('wyrmScale', 1)) g.ui.toast('She breathes out, and you can\'t see a thing for steam. When it clears there\'s a scale by your foot.', 'gold');
    else g.ui.toast('She opens one eye and has a look at you. The ground stops shaking for a bit.', 'good');
    g.hero.deeds++;
    g.save();
  }
}

/** What an officer admits when the tincture is working. */
const TRUTHS: Record<string, string> = {
  iron: "It's not the citadel we guard, it's the hole under it. There's ribs down there you could drive a cart through. I did, once, for a bet. Oh no. Why did I say that?",
  redseal: "We sit on the salt for eleven days. That's the rule, eleven days, so they're good and frightened by the time it turns up. It's on page nine of the pricing manual. I wrote page nine.",
  conclave: "Every relay makes the rift wider. We've always known. If we switched them off the city would be dark by the weekend, and nobody wants to be the one who... could you go away, please?",
  briar: "There's three eggs left. I won't say where. I won't! It's a root cellar. Damn it.",
  lantern: "I keep a list of everyone who's gone missing. The real one. It's under the third stair.",
  censors: "The archive didn't catch fire. I carried the oil in. I had to make two trips.",
};
