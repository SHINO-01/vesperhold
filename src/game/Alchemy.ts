/** The six recipes and their costs. Pure functions over packs. */
import type { Allegiance } from './content/factions.ts';
import { ITEMS, type ItemId, type RecipeId } from './content/items.ts';
import type { Pack } from './character.ts';
import { covers } from './worldOps.ts';

export interface Recipe { id: RecipeId; needs: Pack; effect: string; cost: string }

export const RECIPES: readonly Recipe[] = [
  { id: 'brineTonic', needs: { saltFern: 1, griefWillow: 1 }, effect: 'Refills your Composure.', cost: "Leaves you so thirsty you're slow and noisy for 20 seconds." },
  { id: 'ghostInk', needs: { nightshade: 1, dredgeAsh: 1 }, effect: 'Blacks out an entry on a town board, or forges a writ that stops tax for three days.', cost: 'The Iron Order hangs people for carrying it.' },
  { id: 'veilGrease', needs: { shroudVine: 1, boarLard: 1 }, effect: 'The Hollowed ignore you for two minutes unless you bump into them.', cost: 'Unbound can smell it from almost twice as far.' },
  { id: 'wyrmLure', needs: { wyrmThistle: 1, emberCap: 1 }, effect: 'Burns where you throw it. Animals come to it and Dredge-things clear off.', cost: 'Cinder-Drakes come looking for whoever lit it.' },
  { id: 'trueTongue', needs: { rotBloom: 1, choirReed: 1 }, effect: 'The next person or Echo you talk to has to tell you the truth.', cost: 'You lose 30 Composure and may see things.' },
  { id: 'blightDraft', needs: { carpBile: 1, rotBloom: 1 }, effect: 'Tip it in an aqueduct basin and the whole garrison goes down sick.', cost: 'Raises the Dredge in that region by 2% for good.' },
];
export const recipeOf = (id: RecipeId): Recipe => RECIPES.find((r) => r.id === id) as Recipe;

export function craftCount(id: RecipeId, allegiance: Allegiance, roll: number, rank = 0): number {
  // The Coven wastes less: one brew in three yields a second dose. Practice adds to that.
  return id !== 'ghostInk' && roll < (allegiance === 'briar' ? 1 / 3 : 0) + rank * 0.03 ? 2 : 1;
}
export const canCraft = (pack: Pack, id: RecipeId): boolean => covers(pack, recipeOf(id).needs);

export function take(pack: Pack, id: ItemId, n = 1): boolean {
  const have = pack[id] ?? 0;
  if (have < n) return false;
  if (have === n) delete pack[id];
  else pack[id] = have - n;
  return true;
}
export function give(pack: Pack, id: ItemId, n = 1): void {
  pack[id] = Math.min(999, (pack[id] ?? 0) + n);
}

/** Spends the ingredients and adds the brew. Returns how many were made, 0 when something is missing. */
export function craft(pack: Pack, id: RecipeId, allegiance: Allegiance, roll: number, rank = 0): number {
  if (!canCraft(pack, id)) return 0;
  const { needs } = recipeOf(id);
  for (const k in needs) take(pack, k as ItemId, needs[k as ItemId]);
  const n = craftCount(id, allegiance, roll, rank);
  give(pack, id, n);
  return n;
}
export const contrabandIn = (pack: Pack): ItemId[] => (Object.keys(pack) as ItemId[]).filter((k) => ITEMS[k].contraband && (pack[k] ?? 0) > 0);

/** What a fallen traveller loses: 30% of unbanked contraband, rounded up per stack. */
export function dropContraband(pack: Pack, share: number): Pack {
  const lost: Pack = {};
  for (const id of contrabandIn(pack)) {
    const n = Math.ceil((pack[id] ?? 0) * share);
    if (n > 0 && take(pack, id, n)) lost[id] = n;
  }
  return lost;
}
