// Validates a world snapshot: schema, ranges, entry hashes and checksum. Used by CI on every push and pull request.
import { readFile } from 'node:fs/promises';
import { importSnapshot } from '../src/net/WorldStateSnapshot.ts';

const file = process.argv[2] ?? new URL('../public/world-state.json', import.meta.url);
try {
  const text = await readFile(file, 'utf8');
  const s = await importSnapshot(text);
  const listed = JSON.parse(text).chronicleEntries.length;
  if (listed !== s.chronicleEntries.length) throw new Error(`${listed - s.chronicleEntries.length} chronicle entries failed their hash check.`);
  console.log(`World snapshot v${s.worldVersion} is valid: ${s.chronicleEntries.length} entries, ${s.worldEvents.length} events.`);
} catch (err) {
  console.error(`World snapshot is invalid: ${err.message}`);
  process.exit(1);
}
