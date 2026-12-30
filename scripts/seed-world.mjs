// Writes public/world-state.json from the seed chronicle. Same input, same bytes.
import { writeFile, mkdir } from 'node:fs/promises';
import { SEED_CHRONICLE } from '../src/game/content/lore.ts';
import { exportSnapshot, makeEntry, priceFor } from '../src/net/WorldStateSnapshot.ts';

const EPOCH = Date.UTC(2026, 11, 1);
const DAY = 86_400_000;
const at = (v) => ({ v, t: EPOCH });
const region = (id, dredge, trust, scrutiny, supply, owner) => ({
  id, dredgeLevel: at(dredge), trust: at(trust), scrutiny: at(scrutiny), supplySaltFern: at(supply),
  priceModifier: at(priceFor(dredge, supply)), controlledBy: { v: owner, t: EPOCH }, taxHaltUntil: at(0),
});
const chronicleEntries = [];
for (const e of SEED_CHRONICLE) {
  chronicleEntries.push(await makeEntry({
    region: e.region, author: e.author, body: e.body, kind: e.kind, credibility: e.credibility, createdAt: EPOCH - e.daysAgo * DAY, expiresAt: 0,
  }));
}
const world = {
  schemaVersion: 1, worldVersion: 0, exportedAt: EPOCH,
  regions: {
    gilded: region('gilded', 14, 62, 34, 640, 'iron'),
    salt: region('salt', 48, 41, 26, 310, 'redseal'),
    blackbough: region('blackbough', 42, 36, 18, 420, 'briar'),
    cinder: region('cinder', 57, 33, 30, 260, 'conclave'),
    sunken: region('sunken', 46, 48, 20, 380, 'lantern'),
  },
  chronicleEntries, worldEvents: [],
  globalMeters: { leakedTruth: at(12), wardIntegrity: at(58), dragonAlignment: at(34), riftSeverity: at(46) },
};
await mkdir(new URL('../public/', import.meta.url), { recursive: true });
await writeFile(new URL('../public/world-state.json', import.meta.url), await exportSnapshot(world, EPOCH));
console.log(`Wrote public/world-state.json with ${chronicleEntries.length} chronicle entries.`);
