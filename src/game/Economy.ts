/** Red Seal pricing, checkpoint inspections and smuggling payouts. */
import { clamp } from './constants.ts';
import { ITEMS, type ItemId } from './content/items.ts';
import { priceFor } from '../net/WorldStateSnapshot.ts';

export const priceModifier = priceFor;

/** Only salt goods and tonics swing with disaster. Everything else follows it at a third of the strength. */
const VOLATILE: ReadonlySet<ItemId> = new Set<ItemId>(['saltFern', 'brineTonic', 'saltCrate', 'emberCap', 'linen']);
export function buyPrice(id: ItemId, modifier: number): number {
  const m = VOLATILE.has(id) ? modifier : 1 + (modifier - 1) / 3;
  return Math.max(1, Math.round(ITEMS[id].price * m * 1.15));
}
export function sellPrice(id: ItemId, modifier: number, taxHalted: boolean): number {
  const m = VOLATILE.has(id) ? modifier : 1 + (modifier - 1) / 3;
  // The Crown's cut is a quarter, unless a writ has stopped collection.
  return Math.max(1, Math.floor(ITEMS[id].price * m * (taxHalted ? 0.92 : 0.7)));
}

/** Chance that a checkpoint opens your pack. */
export const inspectionChance = (notoriety: number, scrutiny: number): number => clamp((notoriety + scrutiny * 0.5) / 100, 0, 0.95);
export const inspected = (notoriety: number, scrutiny: number, roll: number): boolean => roll < inspectionChance(notoriety, scrutiny);

/** A crate pays twice to four times its base, scaling with the fog at the far end. */
export function cratePayout(crates: number, dredgeAtTarget: number, distance: number): number {
  const spike = 2 + clamp(dredgeAtTarget / 100, 0, 1) * 2;
  return Math.round(crates * ITEMS.saltCrate.price * spike * clamp(distance / 90, 0.7, 1.4));
}
