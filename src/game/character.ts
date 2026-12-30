/** The player's save: one Character, and nothing else. Pure data plus validation, shared by the store, the net layer and tests. */
import { type Allegiance, ALLEGIANCES, FACTION_IDS, type FactionId, SUBFACTION_IDS, type SubfactionId } from './content/factions.ts';
import { type ItemId, isItemId } from './content/items.ts';
import { WORLD_H, WORLD_W, clamp } from './constants.ts';
import type { Look } from './content/looks.ts';
import { MAX_XP, TRADE_IDS, type TradeId, levelOf, levelVitality, xpAt } from './Progress.ts';

export const ORIGIN_IDS = ['scribe', 'dredger', 'runner'] as const;
export type OriginId = (typeof ORIGIN_IDS)[number];
export type Pack = Partial<Record<ItemId, number>>;

export interface ActiveQuest { id: string; key: string; progress: number }

export interface Character {
  v: 1;
  id: string;
  name: string;
  title: string;
  look: Look;
  allegiance: Allegiance;
  origin: OriginId;
  sub: SubfactionId | null;
  x: number;
  y: number;
  vitality: number;
  composure: number;
  credibility: number;
  crowns: number;
  pack: Pack;
  bank: Pack;
  notoriety: Record<FactionId, number>;
  codex: string[];
  active: ActiveQuest[];
  /** Key of the quest the trail and the tracker follow. */
  track: string;
  /** Finished quest keys: `id@story`, `id@d<day>` or `id@w<week>`. */
  done: string[];
  ftue: number;
  xp: number;
  /** Practice in each trade. `rankOf` turns it into a rank. */
  trades: Record<TradeId, number>;
  /** Explored map squares, as hex. */
  seen: string;
  /** Last breach this character was rewarded for. */
  breach: number;
  crates: number;
  /** Town the crates were loaded in. They only sell somewhere else. */
  crateFrom: string;
  /** Hearth the player wakes at. */
  hearth: string;
  /** Item bound to the quick slot. */
  quick: ItemId;
  /** Secret work done but not yet reported to a sub-faction contact. */
  deeds: number;
  createdAt: number;
  updatedAt: number;
}

export const BASE_SLOTS = 16;
export const STACK = 12;
export const maxVitality = (l: Pick<Character, 'allegiance' | 'origin' | 'xp'>): number =>
  100 + (l.allegiance === 'iron' ? 20 : 0) + (l.origin === 'dredger' ? 10 : 0) + levelVitality(levelOf(l.xp));
/** One more slot every four levels. */
export const packSlots = (l: Pick<Character, 'allegiance' | 'xp'>): number => BASE_SLOTS + (l.allegiance === 'lantern' ? 8 : 0) + Math.floor(levelOf(l.xp) / 4);
export const usedSlots = (p: Pack): number => {
  let n = 0;
  for (const k in p) n += Math.ceil((p[k as ItemId] ?? 0) / STACK);
  return n;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const str = (v: unknown, max: number, d = ''): string => (typeof v === 'string' ? cleanText(v).slice(0, max) : d);
const one = <V extends string>(v: unknown, list: readonly V[], d: V): V => (list.includes(v as V) ? (v as V) : d);

/** Removes control and bidirectional override characters from anything a player typed. */
export function cleanText(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function readLook(v: unknown): Look {
  const o = isObj(v) ? v : {};
  return {
    build: Math.round(num(o['build'], 0, 2, 1)),
    mantle: Math.round(num(o['mantle'], 0, 5, 0)),
    hood: Math.round(num(o['hood'], 0, 4, 0)),
    accent: Math.round(num(o['accent'], 0, 5, 0)),
    lantern: Math.round(num(o['lantern'], 0, 3, 0)),
    face: Math.round(num(o['face'], 0, 7, 0)),
    weapon: one(o['weapon'], ['sword', 'staff', 'sickle', 'hook', 'none'] as const, 'none'),
  };
}
function readPack(v: unknown): Pack {
  const out: Pack = {};
  if (!isObj(v)) return out;
  for (const was of Object.keys(v)) {
    // Renamed since the first saves were written.
    const k = was === 'ledgerLeaf' ? 'tornPage' : was;
    if (!isItemId(k)) continue;
    const n = Math.floor(num(v[was], 0, 999, 0));
    if (n > 0) out[k] = n;
  }
  return out;
}

/** Rebuilds a Character from untrusted JSON. Throws only when it is not a Character at all. */
export function readCharacter(raw: unknown): Character {
  if (!isObj(raw) || raw['v'] !== 1 || typeof raw['id'] !== 'string' || typeof raw['name'] !== 'string') throw new Error('That is not a Vesperhold character.');
  const allegiance = one(raw['allegiance'], ALLEGIANCES, 'lantern');
  const origin = one(raw['origin'], ORIGIN_IDS, 'runner');
  const rep = isObj(raw['notoriety']) ? raw['notoriety'] : {};
  const notoriety = {} as Record<FactionId, number>;
  for (const f of FACTION_IDS) notoriety[f] = num(rep[f], 0, 100, 0);
  const active: ActiveQuest[] = [];
  if (Array.isArray(raw['active'])) for (const a of raw['active'].slice(0, 10)) {
    if (isObj(a) && typeof a['id'] === 'string' && typeof a['key'] === 'string') active.push({ id: a['id'].slice(0, 40), key: a['key'].slice(0, 60), progress: num(a['progress'], 0, 999, 0) });
  }
  const strings = (v: unknown, n: number): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').slice(-n).map((s) => s.slice(0, 60)) : []);
  const codex = [...new Set(strings(raw['codex'], 200))];
  // The one errand that never expired used to be filed under `@first`.
  const done = strings(raw['done'], 160).map((k) => k.replace(/@first$/, '@story'));
  for (const a of active) a.key = a.key.replace(/@first$/, '@story');
  // Saves from before levels existed get credit for what they had done, and keep all three skills.
  const xp = typeof raw['xp'] === 'number' ? Math.floor(num(raw['xp'], 0, MAX_XP, 0)) : Math.min(xpAt(10), Math.max(xpAt(4), done.length * 60 + codex.length * 12));
  const old = isObj(raw['trades']) ? raw['trades'] : {};
  const trades = {} as Record<TradeId, number>;
  for (const t of TRADE_IDS) trades[t] = Math.floor(num(old[t], 0, 9999, 0));
  const max = maxVitality({ allegiance, origin, xp });
  return {
    v: 1,
    id: str(raw['id'], 64) || 'unknown',
    name: str(raw['name'], 20, 'Nameless') || 'Nameless',
    title: str(raw['title'], 24),
    look: readLook(raw['look']),
    allegiance, origin,
    sub: SUBFACTION_IDS.includes(raw['sub'] as SubfactionId) ? (raw['sub'] as SubfactionId) : null,
    x: num(raw['x'], 1, WORLD_W - 1, 104.5),
    y: num(raw['y'], 1, WORLD_H - 1, 78.5),
    vitality: num(raw['vitality'], 1, max, max),
    composure: num(raw['composure'], 0, 100, 100),
    credibility: num(raw['credibility'], 0, 100, 10),
    crowns: Math.floor(num(raw['crowns'], 0, 1e6, 0)),
    pack: readPack(raw['pack']),
    bank: readPack(raw['bank']),
    notoriety,
    codex,
    active,
    track: str(raw['track'], 60),
    done,
    ftue: Math.floor(num(raw['ftue'], 0, 9, 0)),
    xp,
    trades,
    seen: typeof raw['seen'] === 'string' && /^[0-9a-f]{192}$/.test(raw['seen']) ? raw['seen'] : '',
    breach: Math.floor(num(raw['breach'], 0, 1e9, 0)),
    crates: Math.floor(num(raw['crates'], 0, 3, 0)),
    crateFrom: str(raw['crateFrom'], 20),
    hearth: str(raw['hearth'], 40, 'hearth:spawn') || 'hearth:spawn',
    quick: typeof raw['quick'] === 'string' && isItemId(raw['quick']) ? raw['quick'] : 'linen',
    deeds: Math.floor(num(raw['deeds'], 0, 1e6, 0)),
    createdAt: num(raw['createdAt'], 0, Date.now() + 1e9, Date.now()),
    updatedAt: num(raw['updatedAt'], 0, Date.now() + 1e9, Date.now()),
  };
}

export interface NewCharacter { name: string; title: string; look: Omit<Look, 'weapon'>; allegiance: Allegiance; origin: OriginId }

/** A new Character, with allegiance and origin bonuses applied. */
export function createCharacter(c: NewCharacter, spawn: { x: number; y: number }, id: string, now = Date.now()): Character {
  const notoriety = { iron: 5, conclave: 0, briar: 0, wardens: 0, redseal: 20, censors: 5, lantern: 0 } satisfies Record<FactionId, number>;
  if (c.allegiance === 'lantern') notoriety.redseal -= 15;
  if (c.origin === 'runner') for (const f of FACTION_IDS) notoriety[f] = Math.max(0, notoriety[f] - 15);
  const weapon = ({ iron: 'sword', conclave: 'staff', briar: 'sickle', lantern: 'hook' } as const)[c.allegiance];
  const pack: Pack = { tornPage: 1, linen: 1 };
  // Each allegiance starts with something useful on the quick slot.
  const quick = ({ iron: 'linen', conclave: 'brineTonic', briar: 'emberCap', lantern: 'veilGrease' } as const satisfies Record<Allegiance, ItemId>)[c.allegiance];
  if (quick !== 'linen') pack[quick] = 1;
  if (c.origin === 'dredger') pack.emberCap = (pack.emberCap ?? 0) + 2;
  if (c.allegiance === 'iron') pack.wardSpike = 2;
  return {
    v: 1, id, name: cleanText(c.name).slice(0, 20) || 'Nameless', title: cleanText(c.title).slice(0, 24),
    look: { ...c.look, weapon }, allegiance: c.allegiance, origin: c.origin, sub: null, x: spawn.x, y: spawn.y,
    vitality: maxVitality({ ...c, xp: 0 }), composure: 100, credibility: 10 + (c.origin === 'scribe' ? 15 : 0), crowns: 20, pack, bank: {},
    notoriety, codex: [], active: [], track: '', done: [], ftue: 0, xp: 0, trades: { forage: 0, brew: 0, haul: 0 }, seen: '', breach: 0, crates: 0, crateFrom: '', hearth: 'hearth:spawn', quick, deeds: 0, createdAt: now, updatedAt: now,
  };
}
