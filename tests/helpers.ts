import { readFileSync } from 'node:fs';
import { type Character, type NewCharacter, createCharacter } from '../src/game/character.ts';
import type { Channel, MeshRoom, MeshTransport, Payload, RoomHandlers } from '../src/net/transports.ts';
import { type WorldState, importSnapshot } from '../src/net/WorldStateSnapshot.ts';

export const seedText = readFileSync(new URL('../public/world-state.json', import.meta.url), 'utf8');
export const seedWorld = (): Promise<WorldState> => importSnapshot(seedText);

export const makeHero = (over: Partial<NewCharacter> = {}, id = 'test-id'): Character =>
  createCharacter({ name: 'Edda', title: '', look: { build: 1, mantle: 0, hood: 0, accent: 0, lantern: 0, face: 0 }, allegiance: 'iron', origin: 'scribe', ...over }, { x: 104.5, y: 78.5 }, id);

export const settle = async (turns = 40): Promise<void> => {
  for (let i = 0; i < turns; i++) await new Promise((r) => setTimeout(r, 0));
};

interface Member { link: string; h: RoomHandlers }
/** An in-memory signalling server and network. `cut` drops a client the way a closed laptop does. */
export class Hub {
  readonly rooms = new Map<string, Member[]>();
  readonly traffic: { from: string; room: string; ch: Channel; data: Payload }[] = [];
  client(link: string): MeshTransport & { cut: () => void } {
    const leave = (name: string): void => {
      const list = this.rooms.get(name) ?? [];
      const rest = list.filter((m) => m.link !== link);
      if (rest.length === list.length) return;
      this.rooms.set(name, rest);
      for (const m of rest) m.h.onLeave(link);
    };
    return {
      mode: 'memory',
      join: (name: string, h: RoomHandlers): Promise<MeshRoom> => {
        const list = this.rooms.get(name) ?? [];
        this.rooms.set(name, list);
        const others = [...list];
        list.push({ link, h });
        queueMicrotask(() => {
          for (const o of others) {
            o.h.onJoin(link);
            h.onJoin(o.link);
          }
        });
        return Promise.resolve({
          send: (ch, data, to) => {
            this.traffic.push({ from: link, room: name, ch, data });
            for (const m of this.rooms.get(name) ?? []) if (m.link !== link && (to === undefined || to === m.link)) setTimeout(() => m.h.onMessage(link, ch, data), 0);
          },
          leave: () => leave(name),
        });
      },
      cut: () => {
        for (const name of this.rooms.keys()) leave(name);
      },
    };
  }
}
