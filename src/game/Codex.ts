/** What the player has seen and proved. */
import { ANOMALIES, ANOMALY_IDS, FAUNA_IDS, MOBS } from './content/creatures.ts';
import { FLORA, FLORA_IDS } from './content/flora.ts';
import { ECHOES, TESTIMONY } from './content/lore.ts';
import { RECIPES } from './Alchemy.ts';
import { ITEMS } from './content/items.ts';
import { LANDMARKS, TOWNS } from './World.ts';

export interface CodexEntry { id: string; section: 'Flora' | 'Fauna' | 'Anomalies' | 'Brews' | 'Places' | 'Truths'; name: string; note: string }

export const CODEX: readonly CodexEntry[] = [
  ...FLORA_IDS.map((id): CodexEntry => ({ id: `flora:${id}`, section: 'Flora', name: FLORA[id].name, note: FLORA[id].note })),
  ...FAUNA_IDS.map((id): CodexEntry => ({ id: `mob:${id}`, section: 'Fauna', name: MOBS[id].name, note: MOBS[id].note })),
  ...ANOMALY_IDS.map((id): CodexEntry => ({ id: `anomaly:${id}`, section: 'Anomalies', name: ANOMALIES[id].name, note: ANOMALIES[id].note })),
  ...RECIPES.map((r): CodexEntry => ({ id: `brew:${r.id}`, section: 'Brews', name: ITEMS[r.id].name, note: `${r.effect} ${r.cost}` })),
  ...TOWNS.map((t): CodexEntry => ({ id: `place:${t.id}`, section: 'Places', name: t.name, note: t.note })),
  ...LANDMARKS.map((t): CodexEntry => ({ id: `place:${t.id}`, section: 'Places', name: t.name, note: t.note })),
  ...Object.entries(ECHOES).map(([id, e]): CodexEntry => ({ id: `truth:${id}`, section: 'Truths', name: e.name, note: e.truth })),
  ...Object.entries(TESTIMONY).map(([id, t]): CodexEntry => ({ id: `truth:${id}`, section: 'Truths', name: t.place, note: t.text })),
  { id: 'truth:pit', section: 'Truths', name: 'What the Guild sells as salt', note: "It's dragon bone. They saw it into lengths at the East Pit, grind it, and stamp the sacks SALT." },
  { id: 'truth:hale', section: 'Truths', name: "Hale's transcript", note: "Brannoc Hale has the official record of the Wyrm-Hunt. It's under the floor of the cooper's shop in Slagwatch, behind the good barrels." },
  { id: 'truth:wyrm', section: 'Truths', name: 'Vharoth', note: "The Order says the dragons are extinct. There's one lying in the Iron Basin, on top of whatever makes the rifts, and she's the reason it hasn't come all the way up." },
];
export const truthsKnown = (codex: readonly string[]): number => codex.filter((c) => c.startsWith('truth:')).length;
