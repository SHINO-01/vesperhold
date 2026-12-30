/** Everything the Interact key can do. `scan` picks the nearest use; `run` performs it. */
import { EMOTES } from './content/emotes.ts';
import { FLORA } from './content/flora.ts';
import type { FloraId } from './content/flora.ts';
import { BREACH_GOAL } from './Breach.ts';
import { XP, rankOf } from './Progress.ts';
import { ECHOES, ECHO_TRUTH, TESTIMONY } from './content/lore.ts';
import { ITEMS } from './content/items.ts';
import { PF } from '../net/codec.ts';
import { SABOTAGE, type SabotageKind } from './worldOps.ts';
import type { Game } from './Game.ts';
import { TOWNS, type FloraNode, type Spot } from './World.ts';
import { CHUNKS_X, CHUNKS_Y, CHUNK } from './constants.ts';

export interface Use {
  id: string;
  label: string;
  /** Seconds the traveller must stand still. */
  hold: number;
  /** Being hit doesn't break it off. */
  steady?: boolean;
  x: number;
  y: number;
  run: () => void;
}
const REACH: Partial<Record<Spot['type'], number>> = { rift: 3.6, wyrm: 6.5, tavern: 2.6, timebleed: 2.6, saltbound: 3.4, falsebell: 3, hearth: 2.6, market: 2.6 };
const HIDDEN: ReadonlySet<Spot['type']> = new Set(['checkpoint']);

export class Interactions {
  private readonly game: Game;
  /** Flora picked by this player: node id to regrowth time. */
  readonly picked = new Map<number, number>();
  private readonly cooled = new Map<string, number>();

  constructor(game: Game) {
    this.game = game;
  }

  ready(id: string, now = Date.now()): boolean {
    return (this.cooled.get(id) ?? 0) <= now;
  }
  private cool(id: string, seconds: number): void {
    this.cooled.set(id, Date.now() + seconds * 1000);
  }

  /** Nearest thing in reach of a point, or null. */
  scan(x: number, y: number, extra = 0): Use | null {
    const g = this.game;
    let best: Use | null = null;
    let bestD = 1e9;
    for (const peer of g.net.peers.values()) {
      if (!(peer.pose.flags & PF.DOWN) || peer.lastSeen === 0) continue;
      const d = Math.hypot(peer.interp.x - x, peer.interp.y - y);
      if (d < 2 + extra && d < bestD) {
        bestD = d - 2;
        best = { id: `raise:${peer.card.uid}`, label: `Help ${peer.card.name} up`, hold: 3, x: peer.interp.x, y: peer.interp.y, run: () => g.net.social({ k: 'revive', to: peer.card.uid }) };
      }
    }
    const f = this.floraNear(x, y, 1.35 + extra);
    if (f) {
      const d = Math.hypot(f.x - x, f.y - y) - 0.3;
      if (d < bestD) {
        bestD = d;
        best = { id: `flora:${f.id}`, label: `Pick ${ITEMS[f.kind].name}`, hold: 0.7 * (1 - rankOf(g.hero.trades.forage) * 0.04), x: f.x, y: f.y, run: () => this.gather(f) };
      }
    }
    for (const s of g.world.spots) {
      if (HIDDEN.has(s.type)) continue;
      const r = (REACH[s.type] ?? 1.9) + extra;
      const dx = s.x - x;
      const dy = s.y - y;
      if (dx * dx + dy * dy > r * r) continue;
      // Compare by how deep inside its own reach the player stands, so big spots do not smother small ones.
      const d = Math.hypot(dx, dy) - ((REACH[s.type] ?? 1.9) - 1.9) * 0.4;
      if (d >= bestD) continue;
      const u = this.forSpot(s);
      if (!u) continue;
      bestD = d;
      best = u;
    }
    return best;
  }

  floraNear(x: number, y: number, r: number, kind?: FloraId): FloraNode | null {
    const g = this.game;
    const now = Date.now();
    let best: FloraNode | null = null;
    let bestD = r;
    const cx0 = Math.max(0, Math.floor((x - r) / CHUNK));
    const cx1 = Math.min(CHUNKS_X - 1, Math.floor((x + r) / CHUNK));
    const cy0 = Math.max(0, Math.floor((y - r) / CHUNK));
    const cy1 = Math.min(CHUNKS_Y - 1, Math.floor((y + r) / CHUNK));
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const list = g.world.flora[cy * CHUNKS_X + cx];
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const n = list[i] as FloraNode;
        if (kind && n.kind !== kind) continue;
        const d = Math.hypot(n.x - x, n.y - y);
        if (d < bestD && (this.picked.get(n.id) ?? 0) <= now) {
          bestD = d;
          best = n;
        }
      }
    }
    return best;
  }

  private gather(n: FloraNode): void {
    const g = this.game;
    const def = FLORA[n.kind];
    const count = 1 + (g.hero.allegiance === 'briar' ? 1 : 0) + (Math.random() < rankOf(g.hero.trades.forage) * 0.04 ? 1 : 0);
    if (!g.gain(n.kind, count)) return;
    this.picked.set(n.id, Date.now() + def.regrow * 1000);
    g.audio.cue('harvest', n.x, n.y);
    g.fx.burst(n.x, n.y, 8, 7, 0x8a9a6a, false);
    g.learn(`flora:${n.kind}`);
    if (n.kind === 'rotBloom') g.player.mend(0, -9);
    if (n.kind === 'saltFern' && g.regionId() === 'salt') g.notoriety('redseal', 0.5);
    g.xp(XP.gather);
    g.practise('forage', 1);
    g.advance('gather', n.kind, count);
    g.ftue.did('fern', n.kind === 'saltFern');
  }

  private forSpot(s: Spot): Use | null {
    const g = this.game;
    const at = (label: string, hold: number, run: () => void): Use => ({ id: s.id, label, hold, x: s.x, y: s.y, run });
    const open = (label: string, panel: Parameters<Game['ui']['open']>[0]): Use => at(label, 0, () => g.ui.open(panel, s));
    const spent = !this.ready(s.id);
    switch (s.type) {
      case 'board': return open('Read the town board', 'chronicle');
      case 'contracts': return open('Look for work', 'contracts');
      case 'market': return open('Buy and sell', 'market');
      case 'tavern': return open(`Enter ${TOWNS.find((t) => t.id === s.town)?.tavern ?? 'the tavern'}`, 'tavern');
      case 'stable': return open('Hire a mule or a cart', 'stable');
      case 'cauldron': return open('Brew something', 'alchemy');
      case 'npc': return s.npc ? at(`Talk to ${s.npc.name}`, 0, () => g.ui.open('npc', s)) : null;
      case 'wyrm': return at('Go up to Vharoth', 0, () => {
        g.learn('truth:wyrm');
        g.ui.open('wyrm', s);
      });
      case 'hearth': return at('Sit by the fire', 1.2, () => this.warm(s));
      case 'echo': return ECHOES[s.id] ? at('Listen', 1.6, () => this.listen(s)) : null;
      case 'falsebell': return spent ? null : at('Find the bell', 1.4, () => {
        this.cool(s.id, 60);
        g.player.mend(0, g.hero.pack.bellMoss ? 0 : -8);
        g.audio.cue('falseBell', s.x, s.y);
        g.learn('anomaly:falseBell');
        g.ui.read('False Bell', g.hero.pack.bellMoss
          ? "The Bell-Moss in your pack is ringing too, just slightly out of tune with it. No bell. No tower either. It's coming from about head height, in the open air."
          : "This is where it's loudest, and there's nothing here. Some reeds, a boot. While you're looking at the boot, whatever was splashing about behind you stops splashing.");
      });
      case 'timebleed': return spent ? null : at('Go in and write down what you see', 3, () => this.testify(s));
      case 'saltbound': return spent ? null : at('Chip off some salt', 1.8, () => {
        if (!g.gain('rawSalt', 1)) return;
        this.cool(s.id, 40);
        g.player.mend(0, -8);
        g.learn('anomaly:saltBound');
        g.audio.cue('harvest', s.x, s.y);
      });
      case 'cache': return spent ? null : at('Open a crate', 2.4, () => {
        if (!g.gain('boneShard', 2)) return;
        this.cool(s.id, 180);
        g.notoriety('redseal', 6);
        g.learn('truth:pit');
        g.ui.read('A crate at the East Pit', "SALT, BULK, it says on the lid. Inside there's a rib. Somebody has sawn it into four pieces so it would fit, and packed straw round it so it wouldn't rattle. You've seen cows and you've seen horses and it isn't either of those. It'd be longer than a cart if you put it back together.\n\nYou take a couple of the loose bits.");
        g.audio.cue('paper', s.x, s.y);
      });
      case 'rift': {
        const b = g.breach;
        if (b.open && b.now?.spot === s) {
          return b.ready ? { ...at('Close the breach', 3, () => {
            if (!g.closeBreach()) return;
            this.cool(s.id, 45);
            g.audio.cue('seal', s.x, s.y);
          }), steady: true } : at(`Breach: ${b.kills} of ${BREACH_GOAL} killed`, 0, () => g.ui.toast(`More of them keep coming. Kill ${BREACH_GOAL} and you can close it.`));
        }
        return spent ? null : at('Close the fissure', g.hero.allegiance === 'conclave' ? 2 : 4, () => {
        if (!g.op({ t: 'rift', region: g.regionId() })) return;
        this.cool(s.id, 45);
        g.player.mend(0, g.hero.allegiance === 'conclave' ? -6 : -14);
        g.audio.cue('seal', s.x, s.y);
        g.fx.burst(s.x, s.y, 12, 26, 0x9a7ad0, true);
        g.ui.toast('That should hold it for a while.', 'good');
        g.xp(XP.rift);
        g.advance('rift', 'seal', 1);
        g.hero.deeds++;
      });
      }
      case 'wardtower': return at(`Hammer in a Ward-Spike (you have ${g.hero.pack.wardSpike ?? 0})`, 1.6, () => {
        if (!g.op({ t: 'ward', region: g.regionId(), proof: { wardSpike: g.hero.pack.wardSpike ?? 0 } }, { wardSpike: 1 })) return;
        g.audio.cue('seal', s.x, s.y);
        g.ui.toast("The tower's humming again. The wards are a bit stronger.", 'good');
        g.xp(XP.ward);
        g.notoriety('iron', -3);
      });
      case 'valve': return this.sabotage(s, 'blight');
      case 'pylon': return this.sabotage(s, 'beetle');
      case 'shipment': return this.sabotage(s, 'swap');
      case 'hq': return this.sabotage(s, 'frame');
      case 'checkpoint': return null;
    }
  }

  private sabotage(s: Spot, kind: SabotageKind): Use | null {
    const g = this.game;
    const def = SABOTAGE[kind];
    const have = g.hero.pack[def.item] ?? 0;
    // Nothing gives the option away to someone who is not carrying the means.
    if (have < 1 || !this.ready(s.id)) return null;
    return {
      id: s.id, label: `${def.name} (${ITEMS[def.item].name})`, hold: 2.6, x: s.x, y: s.y,
      run: () => {
        if (!g.op({ t: 'sabotage', kind, region: g.regionId(), proof: { [def.item]: have } }, { [def.item]: 1 })) return;
        this.cool(s.id, 60);
        g.hero.deeds++;
        g.notoriety(kind === 'beetle' || kind === 'swap' ? 'conclave' : 'iron', 5);
        g.audio.cue('brew', s.x, s.y);
        g.ui.toast(def.blurb, 'gold');
        g.xp(XP.sabotage);
        g.advance('sabotage', kind, 1);
      },
    };
  }

  private warm(s: Spot): void {
    const g = this.game;
    g.hero.hearth = s.id;
    const caps = g.hero.pack.emberCap ?? 0;
    if (caps > 0 && g.player.composure < 70) {
      g.spend('emberCap', 1);
      g.player.mend(5, 45);
      g.fx.burst(s.x, s.y, 20, 18, 0xffa04a, true);
      g.ui.toast('You throw an Ember-Cap on the fire and it roars up. Much better.', 'good');
    } else g.ui.toast('If you go down, this is where you\'ll wake up.', 'plain');
    g.audio.cue('flare', s.x, s.y, 0.4);
    g.save();
  }

  private listen(s: Spot): void {
    const g = this.game;
    const e = ECHOES[s.id];
    if (!e) return;
    g.learn('anomaly:echo');
    if (g.player.composure < 30) {
      g.ui.read(e.name, "You can't make out a word over your own heartbeat. Get your Composure up to 30 and try again.");
      return;
    }
    g.learn(`truth:${s.id}`);
    g.player.mend(0, -4);
    g.audio.cue('voice', s.x, s.y);
    let text = e.text;
    if (g.player.tongue > 0) {
      g.player.tongue = 0;
      g.learn('truth:hale');
      text += `\n\nThen it stops, and looks straight at you. They don't usually do that.\n\n"${ECHO_TRUTH}"`;
    }
    g.ui.read(e.name, text);
  }

  private testify(s: Spot): void {
    const g = this.game;
    const t = TESTIMONY[s.id];
    if (!t || !g.gain('testimony', 1)) return;
    this.cool(s.id, 600);
    g.player.mend(0, -12);
    g.learn(`truth:${s.id}`);
    g.learn('anomaly:timeBleed');
    g.testimony = t.text;
    g.audio.cue('rift', s.x, s.y);
    g.ui.read(t.place, `${t.text}\n\nYou got it all down before the place closed up. Post it on a town board and people will have to deal with it.`);
  }

  emote(i: number): void {
    const e = EMOTES[i];
    if (!e) return;
    const g = this.game;
    g.net.social({ k: 'emote', e: i });
    g.fx.bubble('me', e.text, true);
    g.ui.chat(g.hero.name, e.text, 'emote');
  }
}
