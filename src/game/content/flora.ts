import type { BiomeKey } from '../terrain.ts';

export const FLORA_IDS = [
  'rotBloom', 'wyrmThistle', 'bellMoss', 'nightshade', 'saltFern',
  'griefWillow', 'emberCap', 'crownsClover', 'choirReed', 'shroudVine',
] as const;
export type FloraId = (typeof FLORA_IDS)[number];

export interface FloraDef { id: FloraId; name: string; biome: BiomeKey; note: string; regrow: number }

export const FLORA: Record<FloraId, FloraDef> = {
  rotBloom: { id: 'rotBloom', name: 'Rot-Bloom', biome: 'sunken', regrow: 150, note: "Grows over seeping water. The spores get at your nerves while you're picking." },
  wyrmThistle: { id: 'wyrmThistle', name: 'Wyrm-Thistle', biome: 'cinder', regrow: 240, note: "Only comes up where a dragon's buried, which is why the Order would rather you didn't have any." },
  bellMoss: { id: 'bellMoss', name: 'Bell-Moss', biome: 'blackbough', regrow: 160, note: "Keep some in your pack. It chimes when something from the Dredge is close." },
  nightshade: { id: 'nightshade', name: "Censor's Nightshade", biome: 'gilded', regrow: 180, note: "Black berries on the Aurelmark verges. Crushed for ink." },
  saltFern: { id: 'saltFern', name: 'Salt-Fern', biome: 'salt', regrow: 120, note: "Grows by salty water, near most roads on the Flats and the odd ditch elsewhere." },
  griefWillow: { id: 'griefWillow', name: 'Grief-Willow Sap', biome: 'sunken', regrow: 140, note: "Cut the bark low down and hold the jar there. It takes a minute." },
  emberCap: { id: 'emberCap', name: 'Ember-Cap', biome: 'cinder', regrow: 150, note: "A mushroom you can warm your hands on. Slagwatch lives on them." },
  crownsClover: { id: 'crownsClover', name: "Crown's Clover", biome: 'gilded', regrow: 130, note: "Four leaves. The rich take it for the ash cough and pretend they haven't got one." },
  choirReed: { id: 'choirReed', name: 'Choir-Reed', biome: 'salt', regrow: 140, note: "The cantors want these for organ pipes. They hum to cover up the noise from under the chapel." },
  shroudVine: { id: 'shroudVine', name: 'Shroud-Vine', biome: 'blackbough', regrow: 170, note: "Thorny black creeper off the grave pits. Wear gloves." },
};
