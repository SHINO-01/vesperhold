/**
 * The shared world as data: regions, chronicles, events and the four global meters.
 *
 * Merging is CRDT-lite. Chronicle entries are append-only and keyed by content hash, numeric
 * meters are last-writer-wins registers clamped to their legal range, and era decisions keep
 * the earliest writer. Merging is commutative and idempotent, so peers converge in any order.
 */
import { canonicalJson, sha256 } from './canonical.ts';

export const SCHEMA_VERSION = 1;
export const REGION_IDS = ['gilded', 'salt', 'blackbough', 'cinder', 'sunken'] as const;
export type RegionId = (typeof REGION_IDS)[number];
export const METER_IDS = ['leakedTruth', 'wardIntegrity', 'dragonAlignment', 'riftSeverity'] as const;
export type MeterId = (typeof METER_IDS)[number];
export const REGION_FIELDS = ['dredgeLevel', 'trust', 'scrutiny', 'supplySaltFern', 'priceModifier'] as const;
export type RegionField = (typeof REGION_FIELDS)[number];

export interface Lww { v: number; t: number }
export interface RegionState {
  id: RegionId;
  dredgeLevel: Lww;
  trust: Lww;
  scrutiny: Lww;
  supplySaltFern: Lww;
  priceModifier: Lww;
  controlledBy: { v: string; t: number };
  /** Tax collection is halted until this time (forged writs). */
  taxHaltUntil: Lww;
}
export type EntryKind = 'arrival' | 'record' | 'leak' | 'rumor' | 'decree' | 'era';
export interface ChronicleEntry {
  region: RegionId;
  author: string;
  body: string;
  kind: EntryKind;
  credibility: number;
  createdAt: number;
  /** 0 when the entry never expires. */
  expiresAt: number;
  entryHash: string;
}
export type Era = 'reforge' | 'eclipse' | 'reclamation';
export interface WorldEvent { id: string; type: 'era' | 'redaction' | 'sabotage' | 'outbreak' | 'sealed'; region: RegionId | ''; at: number; data: string }
export interface WorldState {
  schemaVersion: number;
  worldVersion: number;
  exportedAt: number;
  regions: Record<RegionId, RegionState>;
  chronicleEntries: ChronicleEntry[];
  worldEvents: WorldEvent[];
  globalMeters: Record<MeterId, Lww>;
}
export interface WorldSnapshot extends WorldState { checksum: string }

export const RANGES: Record<RegionField, readonly [number, number]> = {
  dredgeLevel: [0, 100], trust: [0, 100], scrutiny: [0, 100], supplySaltFern: [0, 2000], priceModifier: [0.5, 4],
};
export const LIMITS = { entries: 240, events: 160, body: 420, author: 48, data: 200 } as const;
/** Peers with a fast clock may lead by this much before their writes are held back. */
export const MAX_SKEW = 90_000;

const clampN = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRegion = (v: unknown): v is RegionId => typeof v === 'string' && (REGION_IDS as readonly string[]).includes(v);
const ENTRY_KINDS: readonly string[] = ['arrival', 'record', 'leak', 'rumor', 'decree', 'era'];
const EVENT_TYPES: readonly string[] = ['era', 'redaction', 'sabotage', 'outbreak', 'sealed'];

export const priceFor = (dredge: number, supply: number): number =>
  clampN(0.6 + (dredge / 100) * 2.8 + (Math.max(0, 500 - supply) / 500) * 0.6, 0.5, 4);

export function hashEntry(e: Omit<ChronicleEntry, 'entryHash'>): Promise<string> {
  const { region, author, body, kind, credibility, createdAt, expiresAt } = e;
  return sha256(canonicalJson({ region, author, body, kind, credibility, createdAt, expiresAt }));
}
export async function makeEntry(e: Omit<ChronicleEntry, 'entryHash'>): Promise<ChronicleEntry> {
  const clean = { ...e, body: e.body.slice(0, LIMITS.body), author: e.author.slice(0, LIMITS.author), credibility: Math.round(clampN(e.credibility, 0, 100)) };
  return { ...clean, entryHash: await hashEntry(clean) };
}

/* ------------------------------------------------------------------ merge */

/** Later write wins. Equal stamps resolve to the larger value, so the order of merging never matters. */
function mergeLww(a: Lww, b: Lww, lo: number, hi: number): Lww {
  const pick = b.t > a.t || (b.t === a.t && b.v > a.v) ? b : a;
  return { v: clampN(pick.v, lo, hi), t: pick.t };
}

export function mergeEntries(a: readonly ChronicleEntry[], b: readonly ChronicleEntry[]): ChronicleEntry[] {
  const by = new Map<string, ChronicleEntry>();
  for (const e of a) by.set(e.entryHash, e);
  for (const e of b) if (!by.has(e.entryHash)) by.set(e.entryHash, e);
  return [...by.values()]
    .sort((x, y) => y.createdAt - x.createdAt || (x.entryHash < y.entryHash ? -1 : 1))
    .slice(0, LIMITS.entries);
}

function mergeEvents(a: readonly WorldEvent[], b: readonly WorldEvent[]): WorldEvent[] {
  const by = new Map<string, WorldEvent>();
  for (const e of [...a, ...b]) {
    const cur = by.get(e.id);
    if (!cur || canonicalJson(e) < canonicalJson(cur)) by.set(e.id, e);
  }
  // An era, once written, is never pushed out by routine events.
  return [...by.values()]
    .sort((x, y) => Number(y.type === 'era') - Number(x.type === 'era') || y.at - x.at || (x.id < y.id ? -1 : 1))
    .slice(0, LIMITS.events);
}

export function mergeWorld(a: WorldState, b: WorldState): WorldState {
  const regions = {} as Record<RegionId, RegionState>;
  for (const id of REGION_IDS) {
    const x = a.regions[id];
    const y = b.regions[id];
    const r = { id } as RegionState;
    for (const f of REGION_FIELDS) r[f] = mergeLww(x[f], y[f], RANGES[f][0], RANGES[f][1]);
    r.taxHaltUntil = mergeLww(x.taxHaltUntil, y.taxHaltUntil, 0, Number.MAX_SAFE_INTEGER);
    r.controlledBy = y.controlledBy.t > x.controlledBy.t || (y.controlledBy.t === x.controlledBy.t && y.controlledBy.v > x.controlledBy.v) ? { ...y.controlledBy } : { ...x.controlledBy };
    regions[id] = r;
  }
  const globalMeters = {} as Record<MeterId, Lww>;
  for (const m of METER_IDS) globalMeters[m] = mergeLww(a.globalMeters[m], b.globalMeters[m], 0, 100);
  return {
    schemaVersion: SCHEMA_VERSION,
    worldVersion: Math.max(a.worldVersion, b.worldVersion),
    exportedAt: Math.max(a.exportedAt, b.exportedAt),
    regions,
    chronicleEntries: mergeEntries(a.chronicleEntries, b.chronicleEntries),
    worldEvents: mergeEvents(a.worldEvents, b.worldEvents),
    globalMeters,
  };
}

/** The first era ever recorded is the permanent one. */
export function eraOf(s: WorldState): Era | null {
  let first: WorldEvent | null = null;
  for (const e of s.worldEvents) {
    if (e.type !== 'era') continue;
    if (!first || e.at < first.at || (e.at === first.at && e.data < first.data)) first = e;
  }
  return first && (first.data === 'reforge' || first.data === 'eclipse' || first.data === 'reclamation') ? first.data : null;
}
export function redactedHashes(s: WorldState, into: Set<string>): Set<string> {
  into.clear();
  for (const e of s.worldEvents) if (e.type === 'redaction') into.add(e.data);
  return into;
}

/* ------------------------------------------------------------------ validation */

function readLww(v: unknown, lo: number, hi: number, now: number): Lww | null {
  if (!isObj(v) || !isNum(v['v']) || !isNum(v['t'])) return null;
  if (v['t'] > now + MAX_SKEW || v['t'] < 0) return null;
  return { v: clampN(v['v'], lo, hi), t: v['t'] };
}

/**
 * Rebuilds a snapshot from untrusted JSON. Unknown fields are dropped, numbers are clamped and
 * chronicle entries whose hash does not match their content are rejected.
 */
export async function parseWorld(raw: unknown, now = Date.now()): Promise<WorldState> {
  if (!isObj(raw)) throw new Error('Snapshot is not an object.');
  if (raw['schemaVersion'] !== SCHEMA_VERSION) throw new Error(`Snapshot uses schema ${String(raw['schemaVersion'])}, this build reads ${SCHEMA_VERSION}.`);
  const { worldVersion, exportedAt, regions, chronicleEntries, worldEvents, globalMeters } = raw;
  if (!isNum(worldVersion) || !isNum(exportedAt) || !isObj(regions) || !Array.isArray(chronicleEntries) || !Array.isArray(worldEvents) || !isObj(globalMeters)) {
    throw new Error('Snapshot is missing required sections.');
  }
  const outRegions = {} as Record<RegionId, RegionState>;
  for (const id of REGION_IDS) {
    const r = regions[id];
    if (!isObj(r)) throw new Error(`Snapshot has no region "${id}".`);
    const o = { id } as RegionState;
    for (const f of REGION_FIELDS) {
      const l = readLww(r[f], RANGES[f][0], RANGES[f][1], now);
      if (!l) throw new Error(`Region "${id}" has a bad ${f}.`);
      o[f] = l;
    }
    const halt = readLww(r['taxHaltUntil'], 0, now + 96 * 3600_000, now);
    const ctl = r['controlledBy'];
    if (!halt || !isObj(ctl) || typeof ctl['v'] !== 'string' || !isNum(ctl['t']) || ctl['t'] > now + MAX_SKEW) throw new Error(`Region "${id}" has a bad owner or tax record.`);
    o.taxHaltUntil = halt;
    o.controlledBy = { v: ctl['v'].slice(0, 24), t: ctl['t'] };
    outRegions[id] = o;
  }
  const meters = {} as Record<MeterId, Lww>;
  for (const m of METER_IDS) {
    const l = readLww(globalMeters[m], 0, 100, now);
    if (!l) throw new Error(`Global meter "${m}" is invalid.`);
    meters[m] = l;
  }
  const entries: ChronicleEntry[] = [];
  for (const e of chronicleEntries.slice(0, LIMITS.entries)) {
    const ok = await readEntry(e, now);
    if (ok) entries.push(ok);
  }
  const events: WorldEvent[] = [];
  for (const e of worldEvents.slice(0, LIMITS.events)) {
    const ok = readEvent(e, now);
    if (ok) events.push(ok);
  }
  return {
    schemaVersion: SCHEMA_VERSION, worldVersion: Math.max(0, Math.floor(worldVersion)), exportedAt: Math.min(exportedAt, now + MAX_SKEW),
    regions: outRegions, chronicleEntries: mergeEntries(entries, []), worldEvents: mergeEvents(events, []), globalMeters: meters,
  };
}

export async function readEntry(e: unknown, now = Date.now()): Promise<ChronicleEntry | null> {
  if (!isObj(e)) return null;
  const { region, author, body, kind, credibility, createdAt, expiresAt, entryHash } = e;
  if (!isRegion(region) || typeof author !== 'string' || typeof body !== 'string' || typeof entryHash !== 'string') return null;
  if (typeof kind !== 'string' || !ENTRY_KINDS.includes(kind) || !isNum(credibility) || !isNum(createdAt) || !isNum(expiresAt)) return null;
  if (author.length > LIMITS.author || body.length > LIMITS.body || createdAt > now + MAX_SKEW || credibility < 0 || credibility > 100) return null;
  const core = { region, author, body, kind: kind as EntryKind, credibility, createdAt, expiresAt };
  return (await hashEntry(core)) === entryHash ? { ...core, entryHash } : null;
}

export function readEvent(e: unknown, now = Date.now()): WorldEvent | null {
  if (!isObj(e)) return null;
  const { id, type, region, at, data } = e;
  if (typeof id !== 'string' || id.length > 90 || typeof type !== 'string' || !EVENT_TYPES.includes(type)) return null;
  if (!(region === '' || isRegion(region)) || !isNum(at) || at > now + MAX_SKEW || typeof data !== 'string' || data.length > LIMITS.data) return null;
  return { id, type: type as WorldEvent['type'], region, at, data };
}

/* ------------------------------------------------------------------ export, import, boot order */

const bare = (s: WorldState): WorldState => ({
  schemaVersion: s.schemaVersion, worldVersion: s.worldVersion, exportedAt: s.exportedAt, regions: s.regions,
  chronicleEntries: s.chronicleEntries, worldEvents: s.worldEvents, globalMeters: s.globalMeters,
});
export const checksumOf = (s: WorldState): Promise<string> => sha256(canonicalJson(bare(s)));

/** Deterministic export: the same world and time always give the same bytes. */
export async function exportSnapshot(s: WorldState, now = Date.now()): Promise<string> {
  const out = { ...bare(s), worldVersion: s.worldVersion + 1, exportedAt: now };
  const checksum = await checksumOf(out);
  return `${JSON.stringify(JSON.parse(canonicalJson({ ...out, checksum })), null, 2)}\n`;
}
export async function importSnapshot(text: string, now = Date.now()): Promise<WorldState> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Snapshot is not valid JSON.');
  }
  if (!isObj(raw) || typeof raw['checksum'] !== 'string') throw new Error('Snapshot has no checksum.');
  const { checksum, ...rest } = raw;
  if ((await sha256(canonicalJson(rest))) !== checksum) throw new Error('Snapshot checksum does not match its contents.');
  return parseWorld(rest, now);
}

/**
 * Boot order: a live host first, then the local cache if it is not older than the shipped file,
 * then the shipped file. Whatever loses is still merged in, so no chronicle entry is dropped,
 * except old wordings of an entry the shipped file has since corrected.
 */
export function hydrate(live: WorldState | null, stored: WorldState | null, baseline: WorldState): { state: WorldState; source: 'live' | 'cache' | 'static' } {
  const dated = new Map(baseline.chronicleEntries.map((e) => [`${e.author}@${e.createdAt}`, e.entryHash]));
  const cache = stored && { ...stored, chronicleEntries: stored.chronicleEntries.filter((e) => (dated.get(`${e.author}@${e.createdAt}`) ?? e.entryHash) === e.entryHash) };
  if (live) {
    let s = mergeWorld(baseline, live);
    if (cache && cache.worldVersion >= baseline.worldVersion) s = mergeWorld(cache, s);
    return { state: s, source: 'live' };
  }
  if (cache && cache.worldVersion >= baseline.worldVersion) return { state: mergeWorld(baseline, cache), source: 'cache' };
  if (cache) return { state: { ...baseline, chronicleEntries: mergeEntries(baseline.chronicleEntries, cache.chronicleEntries), worldEvents: mergeEvents(baseline.worldEvents, cache.worldEvents) }, source: 'static' };
  return { state: baseline, source: 'static' };
}

/* ------------------------------------------------------------------ live edits */

/** Mutates one register in place, stamped so it beats the value it replaces. */
export function writeLww(l: Lww, v: number, lo: number, hi: number, now: number): void {
  l.v = clampN(v, lo, hi);
  l.t = Math.max(now, l.t + 1);
}
