/**
 * Breaches: a rift bursts open somewhere in the Dredge, and anybody who gets there can help shut it.
 *
 * Where and when is worked out from the clock, like the weather, so every player sees the same one
 * without a server. Kills are counted by the host of that area, and the sealing is a world event.
 */
import type { MobId } from './content/creatures.ts';
import type { Spot } from './World.ts';

export const BREACH_EVERY = 10 * 60_000;
export const BREACH_OPEN = 7 * 60_000;
/** Creatures to kill before the rift can be closed. */
export const BREACH_GOAL = 10;
/** What comes out. Each one is a fixed creature slot, so peers always agree on who is who. */
export const SQUAD: readonly MobId[] = ['hollowed', 'hollowed', 'hollowed', 'hollowed', 'hollowed', 'hollowed', 'dredgeHound', 'dredgeHound', 'unbound'];
/** How close somebody must be to share the reward without having fought. */
export const BREACH_RANGE = 16;

export interface BreachSlot { slot: number; spot: Spot; ends: number }

export const slotAt = (now: number): number => Math.floor(now / BREACH_EVERY);
export const sealId = (slot: number): string => `sealed:${slot}`;

/** The breach open at a moment, or null between them. Never the same rift twice running. */
export function breachAt(now: number, rifts: readonly Spot[]): BreachSlot | null {
  const slot = slotAt(now);
  if (rifts.length === 0 || now - slot * BREACH_EVERY >= BREACH_OPEN) return null;
  const n = rifts.length;
  return { slot, spot: rifts[(slot * stride(n)) % n] as Spot, ends: slot * BREACH_EVERY + BREACH_OPEN };
}
/** A step that shares no factor with the length, so a cycle visits every rift once. */
function stride(n: number): number {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  for (let s = Math.max(1, Math.floor(n * 0.4)); s < n; s++) if (gcd(s, n) === 1) return s;
  return 1;
}

/** This player's view of the current breach. */
export class Breach {
  now: BreachSlot | null = null;
  kills = 0;
  sealed = false;
  /** Set once this player has fought in it. */
  joined = false;

  get open(): boolean {
    return this.now !== null && !this.sealed;
  }
  get ready(): boolean {
    return this.open && this.kills >= BREACH_GOAL;
  }
  start(b: BreachSlot, sealed: boolean): void {
    this.now = b;
    this.kills = 0;
    this.sealed = sealed;
    this.joined = false;
  }
  count(total: number): void {
    this.kills = Math.min(BREACH_GOAL, Math.max(this.kills, total));
  }
}
