import type { ItemId } from './items.ts';

export const FAUNA_IDS = ['ashStag', 'cairnCrow', 'lanternMoth', 'dredgeHound', 'mireCarp', 'glassBeetle', 'hollowBoar', 'vesperBat', 'boneMule', 'cinderDrake'] as const;
export const ANOMALY_IDS = ['echo', 'hollowed', 'unbound', 'timeBleed', 'falseBell', 'rotBloomCloud', 'saltBound', 'graft'] as const;
export type FaunaId = (typeof FAUNA_IDS)[number];
export type AnomalyId = (typeof ANOMALY_IDS)[number];
export const MOB_IDS = [...FAUNA_IDS, 'hollowed', 'unbound', 'graft', 'phantom'] as const;
export type MobId = (typeof MOB_IDS)[number];
export const mobIndex = (id: string): number => MOB_IDS.indexOf(id as MobId);

export interface MobDef {
  id: MobId;
  name: string;
  hp: number;
  speed: number;
  /** Tiles at which the creature notices a walking, unlit traveller. */
  detect: number;
  damage: number;
  /** Composure lost with each hit. */
  dread: number;
  reach: number;
  temper: 'flee' | 'calm' | 'charge' | 'hunt' | 'ambush' | 'swarm';
  radius: number;
  fauna: boolean;
  loot: readonly (readonly [ItemId, number])[];
  note: string;
}

const M = (d: MobDef): MobDef => d;
export const MOBS: Record<MobId, MobDef> = {
  ashStag: M({ id: 'ashStag', name: 'Ash-Stag', hp: 40, speed: 5.2, detect: 6, damage: 0, dread: 0, reach: 0, temper: 'flee', radius: 0.5, fauna: true, loot: [['shedAntler', 0.7]], note: "Shy. Won't set foot on bad ground, so the safe path is wherever it just ran." }),
  cairnCrow: M({ id: 'cairnCrow', name: 'Cairn-Crow', hp: 10, speed: 5.8, detect: 4, damage: 0, dread: 0, reach: 0, temper: 'flee', radius: 0.25, fauna: true, loot: [['crowCapsule', 0.5], ['boneShard', 0.5]], note: "Smugglers tie letters to their legs. You can usually get the letter off." }),
  lanternMoth: M({ id: 'lanternMoth', name: 'Lantern-Moth', hp: 6, speed: 1.6, detect: 2, damage: 0, dread: 0, reach: 0, temper: 'calm', radius: 0.2, fauna: true, loot: [['mothDust', 1]], note: "They like dry land. If you're stuck in a bog at night, walk towards the moths." }),
  dredgeHound: M({ id: 'dredgeHound', name: 'Dredge-Hound', hp: 46, speed: 4.6, detect: 7.5, damage: 11, dread: 4, reach: 1.2, temper: 'hunt', radius: 0.45, fauna: true, loot: [['dredgeAsh', 0.9], ['boneShard', 0.6]], note: "No skin, bad temper. Hunts in pairs, and some of them are wearing collars." }),
  mireCarp: M({ id: 'mireCarp', name: 'Mire-Carp', hp: 18, speed: 2.4, detect: 3, damage: 0, dread: 0, reach: 0, temper: 'flee', radius: 0.35, fauna: true, loot: [['carpBile', 0.8], ['carpFlesh', 0.9]], note: "Armour on the outside, dinner on the inside. Keep the bile off your hands." }),
  glassBeetle: M({ id: 'glassBeetle', name: 'Glass-Beetle', hp: 8, speed: 1.8, detect: 2.5, damage: 0, dread: 0, reach: 0, temper: 'flee', radius: 0.2, fauna: true, loot: [['glassBeetle', 1]], note: "Eats glass. The Conclave grinds up the shells for lenses, and the live ones come back for the lenses." }),
  hollowBoar: M({ id: 'hollowBoar', name: 'Hollow-Boar', hp: 58, speed: 4.4, detect: 5.5, damage: 15, dread: 1, reach: 1.1, temper: 'charge', radius: 0.5, fauna: true, loot: [['boarLard', 1], ['boarHide', 0.6]], note: "Full of fungus and always angry about it. Step sideways when it charges." }),
  vesperBat: M({ id: 'vesperBat', name: 'Vesper-Bat', hp: 14, speed: 4.2, detect: 6, damage: 4, dread: 6, reach: 1.3, temper: 'swarm', radius: 0.25, fauna: true, loot: [['batEar', 0.7]], note: "The screech hurts more than the teeth. Lantern-Keepers keep them as pets, God knows why." }),
  boneMule: M({ id: 'boneMule', name: 'Bone-Mule', hp: 60, speed: 2.2, detect: 3, damage: 0, dread: 0, reach: 0, temper: 'calm', radius: 0.5, fauna: true, loot: [], note: "Nothing frightens a Bone-Mule. Nothing hurries one either." }),
  cinderDrake: M({ id: 'cinderDrake', name: 'Cinder-Drake', hp: 72, speed: 3.6, detect: 6.5, damage: 16, dread: 2, reach: 1.4, temper: 'charge', radius: 0.55, fauna: true, loot: [['drakeScale', 0.8]], note: "Can't fly, and takes it out on everybody else. About the size of a cow." }),
  hollowed: M({ id: 'hollowed', name: 'Hollowed', hp: 38, speed: 2.7, detect: 6, damage: 9, dread: 5, reach: 1.1, temper: 'hunt', radius: 0.32, fauna: false, loot: [['dredgeAsh', 0.8], ['linen', 0.25]], note: "Used to be someone. Bright lanterns and noise bring them over, so go dark and crouch." }),
  unbound: M({ id: 'unbound', name: 'Unbound', hp: 64, speed: 3.7, detect: 7, damage: 14, dread: 9, reach: 1.4, temper: 'hunt', radius: 0.4, fauna: false, loot: [['unboundSigil', 0.6], ['dredgeAsh', 0.8]], note: "Dragon guards who didn't stay dead. They go for Order iron and anyone carrying dragon bone." }),
  graft: M({ id: 'graft', name: 'Graft', hp: 52, speed: 3.9, detect: 3.6, damage: 17, dread: 7, reach: 1.2, temper: 'ambush', radius: 0.42, fauna: false, loot: [['graftIron', 0.9], ['boneShard', 0.5]], note: "Climbs into a dead knight's armour and calls for help. It does a very good voice." }),
  phantom: M({ id: 'phantom', name: 'Hollowed', hp: 1, speed: 2.9, detect: 99, damage: 0, dread: 6, reach: 0.8, temper: 'hunt', radius: 0.3, fauna: false, loot: [], note: "It isn't there." }),
};

export const ANOMALIES: Record<AnomalyId, { name: string; note: string }> = {
  echo: { name: 'Echo', note: "Someone stuck repeating the last thing they did. You can listen if your nerves are up to it." },
  hollowed: { name: 'Hollowed', note: MOBS.hollowed.note },
  unbound: { name: 'Unbound', note: MOBS.unbound.note },
  timeBleed: { name: 'Time-Bleed', note: "A thin place you can walk into and see the day the knights came. You get about a minute." },
  falseBell: { name: 'False Bell', note: "A bell where there isn't one. Carts follow it off the road." },
  rotBloomCloud: { name: 'Rot-Bloom Cloud', note: "Spores hanging over a patch of Rot-Bloom. Hold your breath, pick, get out." },
  saltBound: { name: 'Salt-Bound', note: "Townspeople who turned to salt while running. Hard to stand near for long." },
  graft: { name: 'Graft', note: MOBS.graft.note },
};
