/**
 * Every shared change to the world is an operation. A client asks, the Room Host checks it
 * against position, cooldown, ingredients and numeric limits, applies it, and broadcasts the
 * resulting registers. Clients never send raw meter values.
 */
import {
  type ChronicleEntry, type EntryKind, type Era, LIMITS, METER_IDS, type MeterId, RANGES, REGION_FIELDS, REGION_IDS, type RegionId, type RegionState,
  type WorldEvent, type WorldState, eraOf, mergeWorld, priceFor, readEntry, readEvent, writeLww, MAX_SKEW,
} from '../net/WorldStateSnapshot.ts';
import { sealId } from './Breach.ts';
import { SUBFACTIONS, type SubfactionId, SUBFACTION_IDS } from './content/factions.ts';
import type { ItemId } from './content/items.ts';
import type { SpotType } from './World.ts';
import type { Pack } from './character.ts';

export type SabotageKind = 'blight' | 'beetle' | 'swap' | 'frame';
export type WorldOp =
  | { t: 'entry'; entry: ChronicleEntry }
  | { t: 'redact'; region: RegionId; hash: string; proof: Pack }
  | { t: 'taxhalt'; region: RegionId; proof: Pack }
  | { t: 'sabotage'; kind: SabotageKind; region: RegionId; proof: Pack }
  | { t: 'trade'; region: RegionId; fern: number }
  | { t: 'deliver'; region: RegionId; crates: number }
  | { t: 'rift'; region: RegionId }
  /** Closes a breach. `slot` names which one. */
  | { t: 'seal'; region: RegionId; slot: number }
  | { t: 'ward'; region: RegionId; proof: Pack }
  | { t: 'wyrm'; proof: Pack }
  | { t: 'deed'; sub: SubfactionId }
  | { t: 'drift'; region: RegionId; seconds: number; surge: boolean };

export interface SabotageDef { kind: SabotageKind; name: string; item: ItemId; spot: SpotType; blurb: string }
export const SABOTAGE: Record<SabotageKind, SabotageDef> = {
  blight: { kind: 'blight', name: 'Pour Blight-Draft in the basin', item: 'blightDraft', spot: 'valve', blurb: 'The garrison is too busy being sick to search anybody. The Dredge here goes up 2% for good.' },
  beetle: { kind: 'beetle', name: 'Let a beetle into the relay', item: 'glassBeetle', spot: 'pylon', blurb: "That's a lens gone already. The relay will be down for days, and the rift gets a rest." },
  swap: { kind: 'swap', name: 'Swap in some Bell-Moss', item: 'bellMoss', spot: 'shipment', blurb: "Their next ward ritual is going to go badly wrong. Don't be here for it." },
  frame: { kind: 'frame', name: "Plant Wyrm-Thistle in a desk", item: 'wyrmThistle', spot: 'hq', blurb: "Some captain has a lot of explaining to do. The Censors will be searching officers for a while, and not you." },
};

/** Where a player must stand, how often they may ask, and what it costs. */
interface Rule { cooldown: number; spots: readonly SpotType[]; range: number; cost: Pack }
export const RULES: Record<Exclude<WorldOp['t'], 'drift'>, Rule> = {
  entry: { cooldown: 8000, spots: [], range: 0, cost: {} },
  redact: { cooldown: 6000, spots: ['board'], range: 5, cost: { ghostInk: 1 } },
  taxhalt: { cooldown: 30000, spots: ['board'], range: 5, cost: { ghostInk: 1 } },
  sabotage: { cooldown: 15000, spots: ['valve', 'pylon', 'shipment', 'hq'], range: 5, cost: {} },
  trade: { cooldown: 300, spots: ['market', 'tavern'], range: 6, cost: {} },
  deliver: { cooldown: 10000, spots: ['market'], range: 6, cost: {} },
  rift: { cooldown: 12000, spots: ['rift'], range: 6, cost: {} },
  seal: { cooldown: 5000, spots: ['rift'], range: 6, cost: {} },
  ward: { cooldown: 8000, spots: ['wardtower'], range: 6, cost: { wardSpike: 1 } },
  wyrm: { cooldown: 8000, spots: ['wyrm'], range: 8, cost: {} },
  deed: { cooldown: 5000, spots: [], range: 0, cost: {} },
};
/** What Vharoth will accept, and how much it moves her. */
export const TRIBUTE: Partial<Record<ItemId, number>> = { griefWillow: 1, crownsClover: 1.5, emberCap: 1, wyrmThistle: 3, shedAntler: 2, brineTonic: 3 };

export interface OpContext {
  uid: string;
  now: number;
  /** Actor position as the host knows it, or null when unknown. */
  x: number;
  y: number;
  nearest: (types: readonly SpotType[], x: number, y: number) => number;
  region: RegionId;
  /** The open breach as this machine sees it, or null. `ready` once enough has been killed. */
  breach?: { slot: number; ready: boolean; x: number; y: number } | null;
  /** Last time this peer had an operation of this type accepted. */
  last: Map<string, number>;
  /** True only for the host itself. */
  self: boolean;
}

export const covers = (proof: Pack, cost: Pack): boolean => {
  for (const k in cost) if ((proof[k as ItemId] ?? 0) < (cost[k as ItemId] ?? 0)) return false;
  return true;
};

/** Null when the operation is allowed, otherwise the reason it is refused. */
export function checkOp(op: WorldOp, c: OpContext): string | null {
  if (op.t === 'drift') return c.self && op.seconds > 0 && op.seconds <= 60 ? null : 'only the host may advance the world';
  const rule = RULES[op.t];
  const key = `${c.uid}:${op.t}`;
  if (c.now - (c.last.get(key) ?? -1e12) < rule.cooldown) return 'too soon';
  if ('region' in op && op.region !== c.region) return 'wrong region';
  if (rule.spots.length > 0 && c.nearest(rule.spots, c.x, c.y) > rule.range) return 'too far away';
  if ('proof' in op && !covers(op.proof, rule.cost)) return 'missing ingredients';
  switch (op.t) {
    case 'entry':
      if (op.entry.kind === 'decree' || op.entry.kind === 'era') return 'players cannot write decrees';
      if (Math.abs(op.entry.createdAt - c.now) > MAX_SKEW) return 'stale entry';
      break;
    case 'sabotage': {
      const def = SABOTAGE[op.kind];
      if ((op.proof[def.item] ?? 0) < 1) return 'missing ingredients';
      if (c.nearest([def.spot], c.x, c.y) > rule.range) return 'too far away';
      break;
    }
    case 'seal':
      if (!c.breach || c.breach.slot !== op.slot) return 'no breach';
      if (Math.hypot(c.breach.x - c.x, c.breach.y - c.y) > rule.range) return 'too far away';
      if (!c.breach.ready) return 'still coming';
      break;
    case 'wyrm':
      if (tributeOf(op.proof) <= 0) return 'nothing offered';
      break;
    case 'trade':
      if (!Number.isInteger(op.fern) || Math.abs(op.fern) > 24) return 'bad quantity';
      break;
    case 'deliver':
      if (!Number.isInteger(op.crates) || op.crates < 1 || op.crates > 3) return 'bad quantity';
      break;
  }
  c.last.set(key, c.now);
  return null;
}
export function tributeOf(p: Pack): number {
  let n = 0;
  for (const k in p) n += (TRIBUTE[k as ItemId] ?? 0) * Math.min(1, p[k as ItemId] ?? 0);
  return Math.min(4, n);
}

export interface WorldDelta {
  regions?: Partial<Record<RegionId, RegionState>>;
  meters?: Partial<WorldState['globalMeters']>;
  entries?: ChronicleEntry[];
  events?: WorldEvent[];
}

/** Applies a checked operation in place and returns what changed. */
export function applyOp(s: WorldState, op: WorldOp, now: number, uid: string): WorldDelta {
  const d: WorldDelta = {};
  const region = (id: RegionId, dredge = 0, trust = 0, scrutiny = 0, supply = 0): void => {
    const r = s.regions[id];
    if (dredge) writeLww(r.dredgeLevel, r.dredgeLevel.v + dredge, 0, 100, now);
    if (trust) writeLww(r.trust, r.trust.v + trust, 0, 100, now);
    if (scrutiny) writeLww(r.scrutiny, r.scrutiny.v + scrutiny, 0, 100, now);
    if (supply) writeLww(r.supplySaltFern, r.supplySaltFern.v + supply, 0, RANGES.supplySaltFern[1], now);
    const price = priceFor(r.dredgeLevel.v, r.supplySaltFern.v);
    if (Math.abs(price - r.priceModifier.v) > 1e-6) writeLww(r.priceModifier, price, 0.5, 4, now);
    (d.regions ??= {})[id] = r;
  };
  const meter = (id: MeterId, by: number): void => {
    if (!by) return;
    const m = s.globalMeters[id];
    writeLww(m, m.v + by, 0, 100, now);
    (d.meters ??= {})[id] = m;
  };
  const event = (type: WorldEvent['type'], where: RegionId | '', data: string, id = `${type}:${uid.slice(0, 12)}:${now}`): void => {
    if (s.worldEvents.some((e) => e.id === id)) return;
    const e: WorldEvent = { id, type, region: where, at: now, data };
    s.worldEvents.unshift(e);
    trimEvents(s);
    (d.events ??= []).push(e);
  };

  switch (op.t) {
    case 'entry': {
      if (!s.chronicleEntries.some((e) => e.entryHash === op.entry.entryHash)) {
        s.chronicleEntries.unshift(op.entry);
        s.chronicleEntries.length = Math.min(s.chronicleEntries.length, LIMITS.entries);
        d.entries = [op.entry];
        const weight = 0.4 + op.entry.credibility / 60;
        if (op.entry.kind === 'leak') {
          region(op.entry.region, 0, 5 * weight, 3);
          meter('leakedTruth', 3 * weight);
        } else if (op.entry.kind === 'rumor') region(op.entry.region, 0, 0.8 * weight, 0.5);
      }
      break;
    }
    case 'redact':
      event('redaction', op.region, op.hash, `redaction:${op.hash.slice(0, 40)}`);
      region(op.region, 0, -2, 4);
      break;
    case 'taxhalt': {
      const r = s.regions[op.region];
      writeLww(r.taxHaltUntil, now + 72 * 3600_000, 0, Number.MAX_SAFE_INTEGER, now);
      region(op.region, 0, 6, 5);
      break;
    }
    case 'sabotage':
      event('sabotage', op.region, op.kind);
      if (op.kind === 'blight') { region(op.region, 2, -3, -14); meter('wardIntegrity', -1); }
      if (op.kind === 'beetle') { region(op.region, -3, 0, 5); meter('riftSeverity', -3); meter('leakedTruth', 0.5); }
      if (op.kind === 'swap') { region(op.region, 1, 0, 4); meter('wardIntegrity', -2); meter('riftSeverity', 1); }
      if (op.kind === 'frame') { region(op.region, 0, 2, -10); meter('leakedTruth', 1.5); }
      break;
    case 'trade':
      region(op.region, 0, 0, 0, op.fern);
      break;
    case 'deliver':
      region(op.region, -0.5 * op.crates, 2 * op.crates, 1.5 * op.crates, 60 * op.crates);
      break;
    case 'rift':
      region(op.region, -3, 1.5, 0);
      meter('riftSeverity', -1.5);
      meter('wardIntegrity', 0.6);
      break;
    case 'seal':
      event('sealed', op.region, uid.slice(0, 40), sealId(op.slot));
      region(op.region, -8, 4, 0);
      meter('riftSeverity', -2.5);
      meter('wardIntegrity', 1);
      break;
    case 'ward':
      region(op.region, -1, 1.5, 0);
      meter('wardIntegrity', 2);
      break;
    case 'wyrm':
      meter('dragonAlignment', tributeOf(op.proof));
      break;
    case 'deed': {
      const pull = SUBFACTIONS[op.sub].pull;
      for (const m of METER_IDS) meter(m, pull[m]);
      break;
    }
    case 'drift': {
      const r = s.regions[op.region];
      const k = op.seconds / 60;
      const severity = s.globalMeters.riftSeverity.v;
      const wards = s.globalMeters.wardIntegrity.v;
      const exposure = { gilded: -0.5, salt: 0.35, blackbough: 0.2, cinder: 0.45, sunken: 0.4 }[op.region];
      const era = eraOf(s);
      const bias = era === 'reforge' ? -0.9 : era === 'eclipse' ? (op.region === 'gilded' ? -0.6 : 0.4) : era === 'reclamation' ? (op.region === 'gilded' ? 1.2 : 0.1) : 0;
      const target = 34 + exposure * 40 + (severity - 50) * 0.4 - (wards - 50) * 0.3 + bias * 26;
      region(op.region, (target - r.dredgeLevel.v) * 0.05 * k, (50 - r.trust.v) * 0.01 * k, (12 - r.scrutiny.v) * 0.06 * k, (r.supplySaltFern.v < 900 ? 9 : -4) * k);
      if (op.surge) {
        region(op.region, 9);
        meter('riftSeverity', 0.8);
        event('outbreak', op.region, 'Fog came up through the ground.');
      }
      break;
    }
  }
  const era = dueEra(s);
  if (era) event('era', '', era, `era:${era}`);
  return d;
}

function trimEvents(s: WorldState): void {
  while (s.worldEvents.length > LIMITS.events) {
    let i = s.worldEvents.length - 1;
    while (i > 0 && s.worldEvents[i]?.type === 'era') i--;
    s.worldEvents.splice(i, 1);
  }
}

/** Decides whether the four meters have reached one of the three permanent resolutions. */
export function dueEra(s: WorldState): Era | null {
  if (eraOf(s)) return null;
  const m = s.globalMeters;
  if (m.leakedTruth.v >= 75 && m.wardIntegrity.v >= 60 && m.dragonAlignment.v >= 70 && m.riftSeverity.v <= 45) return 'reforge';
  if (m.riftSeverity.v >= 80 && m.wardIntegrity.v >= 60 && m.leakedTruth.v <= 50) return 'eclipse';
  if (m.riftSeverity.v >= 75 && m.wardIntegrity.v <= 22 && m.dragonAlignment.v <= 28) return 'reclamation';
  return null;
}

/* ------------------------------------------------------------------ wire readers */

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRegion = (v: unknown): v is RegionId => typeof v === 'string' && (REGION_IDS as readonly string[]).includes(v);
const readProof = (v: unknown): Pack => {
  const out: Record<string, number> = {};
  if (isObj(v)) for (const k of Object.keys(v).slice(0, 8)) if (typeof v[k] === 'number' && Number.isFinite(v[k])) out[k] = Math.floor(v[k]);
  return out as Pack;
};

export async function readOp(raw: unknown, now = Date.now()): Promise<WorldOp | null> {
  if (!isObj(raw)) return null;
  const region = raw['region'];
  switch (raw['t']) {
    case 'entry': {
      const entry = await readEntry(raw['entry'], now);
      return entry ? { t: 'entry', entry } : null;
    }
    case 'redact':
      return isRegion(region) && typeof raw['hash'] === 'string' && /^[0-9a-f]{64}$/.test(raw['hash']) ? { t: 'redact', region, hash: raw['hash'], proof: readProof(raw['proof']) } : null;
    case 'taxhalt':
    case 'ward':
      return isRegion(region) ? { t: raw['t'], region, proof: readProof(raw['proof']) } : null;
    case 'sabotage': {
      const kind = raw['kind'];
      return isRegion(region) && typeof kind === 'string' && Object.hasOwn(SABOTAGE, kind) ? { t: 'sabotage', region, kind: kind as SabotageKind, proof: readProof(raw['proof']) } : null;
    }
    case 'trade':
      return isRegion(region) && typeof raw['fern'] === 'number' ? { t: 'trade', region, fern: raw['fern'] } : null;
    case 'deliver':
      return isRegion(region) && typeof raw['crates'] === 'number' ? { t: 'deliver', region, crates: raw['crates'] } : null;
    case 'rift':
      return isRegion(region) ? { t: 'rift', region } : null;
    case 'seal':
      return isRegion(region) && Number.isSafeInteger(raw['slot']) ? { t: 'seal', region, slot: raw['slot'] as number } : null;
    case 'wyrm':
      return { t: 'wyrm', proof: readProof(raw['proof']) };
    case 'deed':
      return SUBFACTION_IDS.includes(raw['sub'] as SubfactionId) ? { t: 'deed', sub: raw['sub'] as SubfactionId } : null;
    default:
      // `drift` never travels: the host applies it locally.
      return null;
  }
}

/** Merges a delta from the Room Host. Every register is range-checked and time-checked first. */
export async function mergeDelta(s: WorldState, raw: unknown, now = Date.now()): Promise<WorldState> {
  if (!isObj(raw)) return s;
  const patch: WorldState = {
    ...s, regions: { ...s.regions }, globalMeters: { ...s.globalMeters }, chronicleEntries: [], worldEvents: [],
  };
  const lww = (v: unknown, lo: number, hi: number): { v: number; t: number } | null => {
    if (!isObj(v) || typeof v['v'] !== 'number' || typeof v['t'] !== 'number' || !Number.isFinite(v['v']) || !(v['t'] <= now + MAX_SKEW)) return null;
    return { v: Math.min(hi, Math.max(lo, v['v'])), t: v['t'] };
  };
  const regions = raw['regions'];
  if (isObj(regions)) for (const id of REGION_IDS) {
    const r = regions[id];
    if (!isObj(r)) continue;
    const next = { ...s.regions[id] };
    for (const f of REGION_FIELDS) next[f] = lww(r[f], RANGES[f][0], RANGES[f][1]) ?? next[f];
    next.taxHaltUntil = lww(r['taxHaltUntil'], 0, now + 96 * 3600_000) ?? next.taxHaltUntil;
    patch.regions[id] = next;
  }
  const meters = raw['meters'];
  if (isObj(meters)) for (const m of METER_IDS) patch.globalMeters[m] = lww(meters[m], 0, 100) ?? patch.globalMeters[m];
  if (Array.isArray(raw['entries'])) for (const e of raw['entries'].slice(0, 40)) {
    const ok = await readEntry(e, now);
    if (ok) patch.chronicleEntries.push(ok);
  }
  if (Array.isArray(raw['events'])) for (const e of raw['events'].slice(0, 40)) {
    const ok = readEvent(e, now);
    if (ok) patch.worldEvents.push(ok);
  }
  return mergeWorld(s, patch);
}
export type { EntryKind };
