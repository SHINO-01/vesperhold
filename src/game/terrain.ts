/** Terrain ids, tile flags and biome ids. Kept import-free so every layer can share them. */
export const T = {
  DEEP: 0, FLOOD: 1, MUD: 2, COBBLE: 3, LIMESTONE: 4, OCHRE: 5, ROAD: 6, SALT: 7,
  BRINE: 8, PEAT: 9, MOSS: 10, BASALT: 11, IRON: 12, PLANK: 13, SLAG: 14, SCAR: 15,
} as const;
export const TERRAIN_COUNT = 16;

export const F = { SOLID: 1, WATER: 2, OPAQUE: 4, SAFE: 8, ROAD: 16, REACH: 32, PROP: 64 } as const;

export const B = { GILDED: 0, SALT: 1, BLACKBOUGH: 2, CINDER: 3, SUNKEN: 4 } as const;
export type BiomeId = 0 | 1 | 2 | 3 | 4;
export const BIOME_IDS = ['gilded', 'salt', 'blackbough', 'cinder', 'sunken'] as const;
export type BiomeKey = (typeof BIOME_IDS)[number];
export const biomeKey = (b: number): BiomeKey => BIOME_IDS[b] ?? 'sunken';
