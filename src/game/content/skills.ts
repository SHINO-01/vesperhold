import type { Allegiance } from './factions.ts';

export type SkillShape =
  /** Hits in a cone in front of the caster. */
  | { kind: 'arc'; range: number; width: number }
  /** Hits everything around a point ahead of the caster. */
  | { kind: 'zone'; range: number; radius: number; linger: number }
  /** Affects the caster or friends nearby. */
  | { kind: 'self'; radius: number };

export interface SkillDef {
  id: string;
  name: string;
  icon: string;
  cooldown: number;
  damage: number;
  shape: SkillShape;
  stun?: number;
  slow?: number;
  heal?: number;
  calm?: number;
  /** Damage reduction while it lasts. */
  guard?: number;
  /** Pull creatures toward the caster's guard. */
  taunt?: boolean;
  color: number;
  /** 'light' adds a lamp to the zone, 'ward' keeps creatures out of it, 'anchor' calms a rift. */
  field?: 'light' | 'ward' | 'anchor' | 'thorns' | 'salt';
  tip: string;
}

/** Index 0 is the basic strike shared by all; each allegiance adds three. */
export const SKILLS: readonly SkillDef[] = [
  { id: 'strike', name: 'Strike', icon: 'strike', cooldown: 0.8, damage: 11, shape: { kind: 'arc', range: 1.9, width: 1.9 }, color: 0xd9cfb8, tip: "Hit whatever's in front of you." },

  { id: 'brace', name: 'Shield Brace', icon: 'shield', cooldown: 9, damage: 0, shape: { kind: 'self', radius: 6 }, guard: 3.5, taunt: true, color: 0x9fb0ba, tip: "Take 70% less damage for 3.5 seconds. Everything nearby turns on you instead of your friends." },
  { id: 'spike', name: 'Plant Ward-Spike', icon: 'spike', cooldown: 16, damage: 6, shape: { kind: 'zone', range: 1.2, radius: 3, linger: 8 }, field: 'ward', slow: 1, color: 0xe6c47a, tip: "Keeps creatures out of a small circle for 8 seconds." },
  { id: 'cleave', name: 'Cleave', icon: 'cleave', cooldown: 5, damage: 26, shape: { kind: 'arc', range: 2.5, width: 2.7 }, stun: 0.4, color: 0xd0d4d6, tip: "A wide swing that hits everything in front of you and stuns it for a moment." },

  { id: 'siphon', name: 'Siphon Pulse', icon: 'siphon', cooldown: 6, damage: 18, shape: { kind: 'zone', range: 5, radius: 1.7, linger: 0 }, heal: 6, color: 0x9a86d8, tip: "Hits at range and heals you a little." },
  { id: 'flare', name: 'Thermal Flare', icon: 'flare', cooldown: 8, damage: 30, shape: { kind: 'zone', range: 6, radius: 2.2, linger: 0.4 }, field: 'light', color: 0xffa04a, tip: "A big blast of heat at range. Everything for miles will notice." },
  { id: 'anchor', name: 'Rift Anchor', icon: 'anchor', cooldown: 18, damage: 0, shape: { kind: 'zone', range: 3, radius: 3.4, linger: 7 }, field: 'anchor', slow: 2.5, color: 0x7ea0d8, tip: "Slows creatures in a patch of ground and steadies anyone standing in it." },

  { id: 'snare', name: 'Briar Snare', icon: 'snare', cooldown: 8, damage: 5, shape: { kind: 'zone', range: 5, radius: 2.1, linger: 4 }, field: 'thorns', stun: 1.7, color: 0x7f9a5a, tip: "Thorns grab whatever's standing there and hold it for a couple of seconds." },
  { id: 'purge', name: 'Purge Poultice', icon: 'poultice', cooldown: 13, damage: 0, shape: { kind: 'self', radius: 4.5 }, heal: 26, calm: 20, color: 0xb9c98a, tip: "Heals you and anyone close by, Vitality and Composure both." },
  { id: 'hex', name: 'Hex of Salt', icon: 'hex', cooldown: 7, damage: 24, shape: { kind: 'zone', range: 5.5, radius: 1.6, linger: 1.2 }, field: 'salt', slow: 2, color: 0xe4e0d2, tip: "Salt crust. Damages at range and slows them down." },

  { id: 'whistle', name: 'Signal Whistle', icon: 'whistle', cooldown: 12, damage: 0, shape: { kind: 'self', radius: 8 }, stun: 1.1, calm: 12, color: 0xd6c08a, tip: "Stuns nearby creatures for a second and gives you some Composure back. Calls your mule, too." },
  { id: 'caltrop', name: 'Caltrop Salt', icon: 'caltrop', cooldown: 9, damage: 9, shape: { kind: 'zone', range: 2.6, radius: 2.3, linger: 6 }, field: 'salt', slow: 1.6, color: 0xd9d6c8, tip: "Throw it behind you when you're running away." },
  { id: 'toss', name: 'Lantern Toss', icon: 'lantern', cooldown: 7, damage: 24, shape: { kind: 'zone', range: 6, radius: 1.9, linger: 5 }, field: 'light', color: 0xffb45e, tip: "Throws burning oil. Hurts, and lights the place up for 5 seconds." },
];
export const SKILLSET: Record<Allegiance, readonly [number, number, number]> = {
  iron: [1, 2, 3], conclave: [4, 5, 6], briar: [7, 8, 9], lantern: [10, 11, 12],
};
