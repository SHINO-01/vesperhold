/** What a traveller can wear. Plain data, shared by the hero, the wire and the model builder. */
export type C3 = readonly [number, number, number];

export interface Look {
  /** 0 slight, 1 even, 2 broad. */
  build: number;
  mantle: number;
  /** 0 hood, 1 deep cowl, 2 cap, 3 nasal helm, 4 bare head. */
  hood: number;
  accent: number;
  /** Belt lantern glass. */
  lantern: number;
  weapon: 'sword' | 'staff' | 'sickle' | 'hook' | 'none';
  /** Index into FACES. */
  face: number;
}
/** Features are grown from a seed. Soft faces have finer brows, longer hair and no stubble. */
export interface Face { seed: number; soft: boolean }
export const FACES: readonly Face[] = [
  { seed: 7, soft: false }, { seed: 12, soft: false }, { seed: 31, soft: false }, { seed: 58, soft: false },
  { seed: 7, soft: true }, { seed: 19, soft: true }, { seed: 33, soft: true }, { seed: 44, soft: true },
];
export const faceOf = (look: Pick<Look, 'face'>): Face => FACES[look.face] ?? (FACES[0] as Face);

export const MANTLES: readonly { name: string; c: C3 }[] = [
  { name: 'Soot wool', c: [62, 58, 56] },
  { name: 'Undyed linen', c: [142, 128, 102] },
  { name: 'Moss felt', c: [82, 88, 60] },
  { name: 'Slate serge', c: [80, 86, 98] },
  { name: 'Iron grey', c: [102, 106, 108] },
  { name: 'Madder brown', c: [112, 70, 54] },
];
export const ACCENTS: readonly { name: string; c: C3 }[] = [
  { name: 'Oxblood', c: [118, 46, 40] },
  { name: 'Woad', c: [66, 84, 112] },
  { name: 'Weld', c: [158, 132, 62] },
  { name: 'Lichen', c: [112, 126, 86] },
  { name: 'Ember', c: [166, 92, 48] },
  { name: 'Bone', c: [178, 168, 146] },
];
export const HOODS = ['Hood', 'Deep cowl', 'Felt cap', 'Nasal helm', 'Bare head'] as const;
export const LANTERNS: readonly { name: string; hex: number }[] = [
  { name: 'Amber', hex: 0xffb45e },
  { name: 'Tallow', hex: 0xffd193 },
  { name: 'Copper', hex: 0xff8a4a },
  { name: 'Pale', hex: 0xe9dcc0 },
];
