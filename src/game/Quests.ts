/**
 * Quests. A story told by the people who give it, plus daily and weekly work on the notice boards
 * that every player shares by date. Everything counts as you do it; there is no walk back to be paid.
 */
import { hashString, mulberry32 } from '../engine/Prng.ts';
import type { FactionId } from './content/factions.ts';
import type { MobId } from './content/creatures.ts';
import type { ItemId, RecipeId } from './content/items.ts';
import type { ActiveQuest, Character } from './character.ts';

export type Goal =
  | { on: 'gather'; what: ItemId; n: number }
  | { on: 'slay'; what: MobId; n: number }
  | { on: 'craft'; what: RecipeId; n: number }
  | { on: 'deliver'; what: 'crate'; n: number }
  | { on: 'rift'; what: 'seal'; n: number }
  | { on: 'publish'; what: 'leak' | 'record'; n: number }
  | { on: 'sabotage'; what: 'any'; n: number }
  | { on: 'tribute'; what: 'wyrm'; n: number }
  | { on: 'breach'; what: 'seal'; n: number }
  /** Codex entry to discover, such as `place:brinehollow`. */
  | { on: 'find'; what: string; n: 1 };

export interface QuestDef {
  id: string;
  name: string;
  from: FactionId;
  /** What the giver says. */
  text: string;
  /** The same thing as a plain instruction, for the tracker. */
  task: string;
  goal: Goal;
  crowns: number;
  cred: number;
  xp: number;
  span: 'story' | 'daily' | 'weekly';
  /** Who offers a story quest. */
  giver?: string;
}
type Pay = readonly [crowns: number, cred: number, xp: number];
const D = (id: string, name: string, from: FactionId, goal: Goal, [crowns, cred, xp]: Pay, task: string, text: string, span: QuestDef['span'] = 'daily'): QuestDef =>
  ({ id, name, from, goal, crowns, cred, xp, task, text, span });
const S = (giver: string, id: string, name: string, from: FactionId, goal: Goal, pay: Pay, task: string, text: string): QuestDef => ({ ...D(id, name, from, goal, pay, task, text, 'story'), giver });

/** In order. Each opens when the one before it is finished. */
export const STORY: readonly QuestDef[] = [
  S('maud', 'short-weight', 'Short weight', 'lantern', { on: 'gather', what: 'saltFern', n: 3 }, [30, 4, 60], 'Pick 3 Salt-Fern',
    "The Guild's last sack of ward-salt was half chalk, and I've eleven people upstairs breathing fog. Salt-Fern does the same job if you boil it long enough. Three would get us to Sunday."),
  S('maud', 'west-dike', 'The west dike crew', 'lantern', { on: 'slay', what: 'hollowed', n: 3 }, [45, 5, 90], 'Kill 3 Hollowed',
    "You'll have seen them stood about on the dike road. That's Tam Orrell's crew, or it was. They don't know you and they won't let you by, and I can't have the children finding them. Put three of them down for me, would you? Take their hats off first if you can bear to."),
  S('maud', 'ask-bette', 'Ask my cousin', 'lantern', { on: 'find', what: 'place:brinehollow', n: 1 }, [40, 4, 110], 'Travel to Brinehollow, in the south-east',
    "Our salt comes from Brinehollow, so somebody there knows who's cutting it with chalk. My cousin Bette runs the Salted Tongue. She's rude, but she's straight. Follow the south-east road and don't stop for anybody calling out of the reeds."),
  S('bette', 'east-pit', 'What comes up in the baskets', 'lantern', { on: 'find', what: 'truth:pit', n: 1 }, [55, 5, 130], 'Search the crate at the East Pit',
    "Chalk? I wish it was chalk. The Guild's digging out at the East Pit, nights only, and they pay double if you don't ask what you're carrying. I carried for a week. Go and open one of the crates. I'm not telling you what's in it because you'd think I was drunk."),
  S('bette', 'in-writing', 'Get it in writing', 'censors', { on: 'publish', what: 'leak', n: 1 }, [90, 12, 200], 'Take testimony at a Time-Bleed, then post it on a town board',
    "Right, so now you know, and nobody'll believe you either. There's a spot in the old orchard where the air's gone thin and you can see straight back to the day it happened. Go in, write down what you see, and pin it up on a town board. Do it quick. I only ever managed a minute in there."),
  S('bette', 'north-road', 'A man in Slagwatch', 'iron', { on: 'find', what: 'place:slagwatch', n: 1 }, [50, 4, 140], 'Travel to Slagwatch, in the north-east',
    "A fella came in after you'd posted that. Iron Order boots, no badge. Said if you ever got to Slagwatch, ask for Brannoc Hale, and then he left without finishing his pint, which is how I know he meant it."),
  S('brannoc', 'under-the-scars', "She's still alive", 'wardens', { on: 'find', what: 'truth:wyrm', n: 1 }, [80, 8, 220], 'Find Vharoth, in the basin east of Slagwatch',
    "I was on the Wyrm-Hunt. I'm not proud of it. We were told we got all of them and we didn't, there's one lying up in the iron basin east of here. I've been twice and both times I stood on the ridge like a coward. She won't hurt you. Go and look at her, and then come and tell me I'm wrong about the rest."),
  S('brannoc', 'something-for-her', 'Something for the pain', 'wardens', { on: 'tribute', what: 'wyrm', n: 2 }, [120, 10, 260], 'Bring Vharoth 2 healing gifts, such as Grief-Willow or Ember-Cap',
    "Isaura says willow sap takes the edge off, and Ember-Caps for the cold. I'd go myself, only I put one of those spears in her. Take her a couple of things. Whatever you can find."),
];

export const BOARD: readonly QuestDef[] = [
  D('fern-count', 'Ferns for the dike crews', 'lantern', { on: 'gather', what: 'saltFern', n: 6 }, [45, 3, 60], 'Pick 6 Salt-Fern', "Six Salt-Fern, delivered to whoever's on shift. Please don't mention it to the Guild."),
  D('sap-run', 'Sap for the burial club', 'lantern', { on: 'gather', what: 'griefWillow', n: 4 }, [40, 3, 60], 'Collect 4 Grief-Willow Sap', "We've four to bury and nothing to wrap them in. Grafts don't touch a body that's been sapped. Soon as you can, it's warm out."),
  D('warm-hands', 'Slagwatch is out of firewood', 'lantern', { on: 'gather', what: 'emberCap', n: 4 }, [46, 3, 60], 'Pick 4 Ember-Cap', "The Conclave bought all our timber. Ember-Caps will burn overnight if you dry them. Four does a household."),
  D('walking-dead', 'Hollowed on the road', 'iron', { on: 'slay', what: 'hollowed', n: 4 }, [55, 4, 80], 'Kill 4 Hollowed', "Carts won't run until the road's clear. Four, please. The Order pays on the nail and doesn't need to see heads."),
  D('off-the-leash', 'Hounds near the farms', 'briar', { on: 'slay', what: 'dredgeHound', n: 2 }, [70, 5, 90], 'Kill 2 Dredge-Hounds', "Two Dredge-Hounds, and check for collars. Somebody is breeding the bloody things and I'd like a word."),
  D('borrowed-plate', "That isn't a knight", 'iron', { on: 'slay', what: 'graft', n: 2 }, [75, 5, 100], 'Kill 2 Grafts', "If you hear a man calling for help from the reeds, it's a Graft in a dead man's armour. We lost Corporal Dyce to one on Tuesday. Two of them, please."),
  D('boar-season', 'Sick boars by the wells', 'briar', { on: 'slay', what: 'hollowBoar', n: 3 }, [60, 3, 85], 'Kill 3 Hollow-Boars', "The boars have got the rot and they will keep drinking from our wells. Three down would help. Don't eat them."),
  D('steady-now', 'Tonic for the salt pickers', 'briar', { on: 'craft', what: 'brineTonic', n: 2 }, [50, 4, 80], 'Brew 2 Brine-Tonic', "Two of the pickers sat too long by the statues and now they won't come indoors. Brine-Tonic brings most people round."),
  D('night-run', 'Two crates, no questions', 'lantern', { on: 'deliver', what: 'crate', n: 2 }, [90, 5, 120], 'Smuggle 2 salt crates to another town', "Hire a mule from any drover, load two crates, sell them in some other town. If you take the road there are checkpoints. If you take the marsh there's the marsh."),
  D('stitch', 'Fissures need closing', 'conclave', { on: 'rift', what: 'seal', n: 2 }, [80, 5, 110], 'Close 2 fissures', "Two fissures want closing. We'd send our own people but they're all in a meeting about it."),
  D('say-it', 'Tell us what you saw', 'censors', { on: 'publish', what: 'record', n: 1 }, [35, 6, 50], 'Post a signed record on a town board', "Nobody's written anything true on the board since harvest. Put down one thing you've seen yourself and sign it."),
  D('great-cull', 'Keep the road open', 'iron', { on: 'slay', what: 'hollowed', n: 18 }, [260, 10, 420], 'Kill 18 Hollowed', "Eighteen over the week. The garrison is down to nine men and a cook.", 'weekly'),
  D('salt-line', 'Feed the parishes', 'lantern', { on: 'deliver', what: 'crate', n: 9 }, [380, 14, 520], 'Smuggle 9 salt crates', "Nine crates past the Guild by the end of the week. That's a winter's salt for one parish, and we've picked which one.", 'weekly'),
  D('unblot', 'Two more pages', 'censors', { on: 'publish', what: 'leak', n: 2 }, [300, 18, 480], 'Post 2 verified leaks from Time-Bleeds', "They struck out the last one within the hour. Bring us two more and they'll run out of ink.", 'weekly'),
  D('for-vharoth', "Vharoth isn't eating", 'wardens', { on: 'tribute', what: 'wyrm', n: 4 }, [280, 12, 440], 'Bring Vharoth 4 healing gifts', "She's been off her food since the new relay went up. Sap, clover, Ember-Caps, a tonic if you've got one. Four visits' worth.", 'weekly'),
  D('spanner', 'Things keep breaking', 'conclave', { on: 'sabotage', what: 'any', n: 3 }, [320, 8, 460], 'Sabotage 3 Order or Conclave sites', "Beetles in a relay, something in a basin, whatever you fancy. Three before the inspector gets here. I work there, so be a dear and wait until I'm off shift.", 'weekly'),
  D('breach-watch', 'Hands wanted for breaches', 'iron', { on: 'breach', what: 'seal', n: 3 }, [340, 12, 520], 'Help close 3 breaches', "When a breach opens, get there. Bring whoever's nearby. Three this week and we'll call it square with the Order, whatever it was you did.", 'weekly'),
];
export const QUESTS: readonly QuestDef[] = [...STORY, ...BOARD];
export const questOf = (id: string): QuestDef | undefined => QUESTS.find((c) => c.id === id);

export const dayOf = (now: number): number => Math.floor(now / 86_400_000);
/** Weeks turn over on Monday, UTC. */
export const weekOf = (now: number): number => Math.floor((dayOf(now) + 3) / 7);

function pick(span: 'daily' | 'weekly', seed: string, n: number): QuestDef[] {
  const pool = BOARD.filter((c) => c.span === span);
  const rng = mulberry32(hashString(seed));
  const out: QuestDef[] = [];
  while (out.length < n && pool.length > 0) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0] as QuestDef);
  return out;
}

export interface Offer { def: QuestDef; key: string; state: 'open' | 'active' | 'done' }
export const keyFor = (def: QuestDef, now: number): string =>
  def.span === 'story' ? `${def.id}@story` : def.span === 'daily' ? `${def.id}@d${dayOf(now)}` : `${def.id}@w${weekOf(now)}`;
const offer = (def: QuestDef, l: Character, now: number): Offer => {
  const key = keyFor(def, now);
  return { def, key, state: l.done.includes(key) ? 'done' : l.active.some((a) => a.key === key) ? 'active' : 'open' };
};

/** The next part of the story this character has not finished, or null at the end of it. */
export function nextStory(l: Character): Offer | null {
  const def = STORY.find((q) => !l.done.includes(`${q.id}@story`));
  return def ? offer(def, l, 0) : null;
}
/** What a person has to say about the story right now. */
export function storyFrom(npc: string, l: Character): Offer | null {
  const o = nextStory(l);
  return o?.def.giver === npc ? o : null;
}

/** What the notice board in a town shows today. The first errand is pinned up everywhere until it is done. */
export function offers(town: string, l: Character, now: number): Offer[] {
  const defs = [...pick('daily', `${town}:${dayOf(now)}`, 3), ...pick('weekly', `week:${weekOf(now)}`, 2)];
  const first = STORY[0] as QuestDef;
  if (!l.done.includes(keyFor(first, now))) defs.unshift(first);
  return defs.map((def) => offer(def, l, now));
}

export const MAX_ACTIVE = 8;
export function accept(l: Character, o: Offer): boolean {
  if (o.state !== 'open' || l.active.length >= MAX_ACTIVE || l.active.some((a) => a.key === o.key)) return false;
  l.active.push({ id: o.def.id, key: o.key, progress: 0 });
  // Story quests take over the trail. Board work only does so when nothing else is being followed.
  if (o.def.span === 'story' || !l.active.some((a) => a.key === l.track)) l.track = o.key;
  return true;
}
export function abandon(l: Character, key: string): void {
  l.active = l.active.filter((a) => a.key !== key);
  if (l.track === key) l.track = l.active[0]?.key ?? '';
}
/** Drops board work whose day or week has passed. */
export function expire(l: Character, now: number): void {
  for (const a of [...l.active]) {
    const def = questOf(a.id);
    if (!def || a.key !== keyFor(def, now)) abandon(l, a.key);
  }
}

/** Advances matching quests. Returns those that just finished; crowns and credibility are paid here, experience by the caller. */
export function progress(l: Character, on: Goal['on'], what: string, n: number, now: number): QuestDef[] {
  const finished: QuestDef[] = [];
  expire(l, now);
  for (let i = l.active.length - 1; i >= 0; i--) {
    const a = l.active[i] as ActiveQuest;
    const def = questOf(a.id);
    if (!def || def.goal.on !== on || (def.goal.what !== what && def.goal.what !== 'any')) continue;
    a.progress = Math.min(def.goal.n, a.progress + n);
    if (a.progress < def.goal.n) continue;
    abandon(l, a.key);
    l.done.push(a.key);
    // The story is never forgotten; old board work is.
    if (l.done.length > 140) l.done.splice(l.done.findIndex((k) => !k.endsWith('@story')), 1);
    l.crowns += def.crowns;
    l.credibility = Math.min(100, l.credibility + def.cred);
    l.notoriety[def.from] = Math.max(0, l.notoriety[def.from] - 4);
    finished.push(def);
  }
  return finished;
}
