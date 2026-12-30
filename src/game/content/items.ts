import type { FloraId } from './flora.ts';

export type RecipeId = 'brineTonic' | 'ghostInk' | 'veilGrease' | 'wyrmLure' | 'trueTongue' | 'blightDraft';
export type PartId =
  | 'boarLard' | 'boarHide' | 'carpBile' | 'carpFlesh' | 'glassBeetle' | 'dredgeAsh' | 'shedAntler' | 'crowCapsule'
  | 'mothDust' | 'batEar' | 'drakeScale' | 'boneShard' | 'rawSalt' | 'graftIron' | 'unboundSigil';
export type GoodId = 'saltCrate' | 'wardSpike' | 'linen' | 'testimony' | 'tornPage' | 'wyrmScale';
export type ItemId = FloraId | RecipeId | PartId | GoodId;

export interface ItemDef {
  id: ItemId;
  name: string;
  kind: 'flora' | 'brew' | 'part' | 'good';
  /** Base price in crowns, before the regional modifier. */
  price: number;
  contraband: boolean;
  icon: string;
  note: string;
}

const I = (id: ItemId, name: string, kind: ItemDef['kind'], price: number, icon: string, note: string, contraband = false): ItemDef =>
  ({ id, name, kind, price, contraband, icon, note });

export const ITEMS: Record<ItemId, ItemDef> = {
  rotBloom: I('rotBloom', 'Rot-Bloom', 'flora', 7, 'bloom', "Smells like a butcher's bin in August. Goes in truth-draughts and worse.", true),
  wyrmThistle: I('wyrmThistle', 'Wyrm-Thistle', 'flora', 16, 'thistle', "Red, and hard enough to turn a knife. The Order arrests people for owning it.", true),
  bellMoss: I('bellMoss', 'Bell-Moss', 'flora', 6, 'moss', "Rings by itself when something nasty's near, as long as it's in your pack."),
  nightshade: I('nightshade', "Censor's Nightshade", 'flora', 8, 'berry', "The clergy make their blackout ink from it, so only the clergy are allowed it.", true),
  saltFern: I('saltFern', 'Salt-Fern', 'flora', 5, 'fern', "Boil it down and you get ward-salt. Snaps if you look at it wrong."),
  griefWillow: I('griefWillow', 'Grief-Willow Sap', 'flora', 6, 'sap', "Sticky and bitter. Keeps the dead from being worn, and good for burns."),
  emberCap: I('emberCap', 'Ember-Cap', 'flora', 7, 'cap', "Eat it for 25 Composure. Let it cool first."),
  crownsClover: I('crownsClover', "Crown's Clover", 'flora', 9, 'clover', "Eat it for 15 Vitality. Tastes of grass, because it is."),
  choirReed: I('choirReed', 'Choir-Reed', 'flora', 5, 'reed', "Hums when the wind gets up. Needed for True-Tongue."),
  shroudVine: I('shroudVine', 'Shroud-Vine', 'flora', 7, 'vine', "The sap covers your smell. It'll never wash out of that shirt."),
  brineTonic: I('brineTonic', 'Brine-Tonic', 'brew', 22, 'flask', "Refills your Composure. You'll want water after."),
  ghostInk: I('ghostInk', 'Ghost-Ink', 'brew', 40, 'ink', "Blacks out a line on a town board, or forges a tax writ. Don't get searched with it.", true),
  veilGrease: I('veilGrease', 'Veil-Grease', 'brew', 34, 'grease', "Rub it on and the Hollowed ignore you for two minutes. So will your friends."),
  wyrmLure: I('wyrmLure', 'Wyrm-Lure Incense', 'brew', 38, 'incense', "Throw it and every animal nearby comes to it, drakes included.", true),
  trueTongue: I('trueTongue', 'True-Tongue Tincture', 'brew', 42, 'tongue', "The next person you talk to can't lie. Costs you 30 Composure.", true),
  blightDraft: I('blightDraft', 'Blight-Draft', 'brew', 45, 'blight', "For tipping into aqueducts. Please don't drink it.", true),
  boarLard: I('boarLard', 'Hollow-Boar Lard', 'part', 8, 'lard', "There's mould in it. That's normal, for these."),
  boarHide: I('boarHide', 'Rot-Proof Hide', 'part', 12, 'hide', "Never rots. The tanner won't have it in the house."),
  carpBile: I('carpBile', 'Mire-Carp Bile', 'part', 9, 'bile', "Keep the lid on. Really."),
  carpFlesh: I('carpFlesh', 'Mire-Carp Flesh', 'part', 6, 'fish', "Eat it for 20 Vitality. Pick out the scales."),
  glassBeetle: I('glassBeetle', 'Live Glass-Beetle', 'part', 11, 'beetle', "It's alive and it's trying to eat the jar. Loves a lens."),
  dredgeAsh: I('dredgeAsh', 'Dredge-Ash', 'part', 7, 'ash', "Fine grey stuff the fog leaves on things. Used in Ghost-Ink."),
  shedAntler: I('shedAntler', 'Shed Antler', 'part', 14, 'antler', "Ash-Stags drop them in autumn. Vharoth likes these."),
  crowCapsule: I('crowCapsule', 'Crow Capsule', 'part', 10, 'capsule', "Somebody else's post, still sealed."),
  mothDust: I('mothDust', 'Moth Dust', 'part', 6, 'dust', "Glows a bit. Gets everywhere."),
  batEar: I('batEar', 'Vesper-Bat Ear', 'part', 8, 'bat', "Coven buy these. Better not to ask."),
  drakeScale: I('drakeScale', 'Drake Scale', 'part', 18, 'scale', "Off one of the little ones. Illegal anyway.", true),
  boneShard: I('boneShard', 'Bone Shard', 'part', 5, 'bone', "Old, and much too big to be a person's. Unbound can smell it on you."),
  rawSalt: I('rawSalt', 'Raw Salt', 'part', 8, 'salt', "Chipped off one of the statues. You try not to think about which bit."),
  graftIron: I('graftIron', 'Rusted Plate', 'part', 9, 'plate', "Part of a breastplate. There's a name scratched on the inside."),
  unboundSigil: I('unboundSigil', 'Broken Sigil', 'part', 24, 'sigil', "A dragon guard's badge, cut nearly in half.", true),
  saltCrate: I('saltCrate', 'Salt Ration Crate', 'good', 30, 'crate', "Guild salt without the Guild stamp. Sells best where the fog's worst.", true),
  wardSpike: I('wardSpike', 'Ward-Spike', 'good', 20, 'spike', "Brass, packed with salt. Hammer it into a ward tower."),
  linen: I('linen', 'Linen Dressing', 'good', 10, 'linen', "Clean bandages. Use for 35 Vitality."),
  testimony: I('testimony', 'Time-Bleed Testimony', 'good', 50, 'page', "What you saw in a Time-Bleed, written down. Post it on a town board.", true),
  tornPage: I('tornPage', 'Torn Page', 'good', 0, 'page', "One page, mostly blacked out. You had it on you when you got here."),
  wyrmScale: I('wyrmScale', 'Shed Wyrm Scale', 'good', 60, 'scale', "Still warm. She left it for you on purpose, you think.", true),
};
export const ITEM_IDS = Object.keys(ITEMS) as ItemId[];
export const isItemId = (s: string): s is ItemId => Object.hasOwn(ITEMS, s);
export const EDIBLE: Partial<Record<ItemId, { vitality?: number; composure?: number }>> = {
  emberCap: { composure: 25 }, crownsClover: { vitality: 15 }, carpFlesh: { vitality: 20 }, linen: { vitality: 35 },
};
