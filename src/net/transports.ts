/** Room transports for the mesh: Trystero over WebRTC, and BroadcastChannel between tabs for tests and offline play. */
import type { JsonValue, Room } from 'trystero';

export type Channel = 'hello' | 'pose' | 'mobs' | 'msg' | 'snap';
export type Payload = JsonValue | ArrayBuffer | ArrayBufferView;
export interface RoomHandlers {
  onJoin(link: string): void;
  onLeave(link: string): void;
  onMessage(link: string, ch: Channel, data: Payload): void;
}
export interface MeshRoom {
  send(ch: Channel, data: Payload, to?: string): void;
  leave(): void;
}
export interface MeshTransport {
  readonly mode: string;
  join(room: string, h: RoomHandlers): Promise<MeshRoom>;
}

export const APP_ID = 'vesperhold-dredge-v1';
const CHANNELS: readonly Channel[] = ['hello', 'pose', 'mobs', 'msg', 'snap'];

/** Public Nostr relays introduce the peers. After that all game traffic is peer to peer. */
export class TrysteroTransport implements MeshTransport {
  readonly mode = 'WebRTC mesh';

  async join(name: string, h: RoomHandlers): Promise<MeshRoom> {
    const { joinRoom } = await import('trystero');
    const room: Room = joinRoom({ appId: APP_ID, identity: 'none', relayConfig: { redundancy: 4, warnOnRelayFailure: false } }, name);
    const senders = new Map<Channel, (data: Payload, to?: string) => void>();
    for (const ch of CHANNELS) {
      const action = room.makeAction<JsonValue>(ch);
      action.onMessage((data, ctx) => h.onMessage(ctx.peerId, ch, data));
      senders.set(ch, (data, to) => {
        // Binary payloads travel as-is; the action type only names the JSON case.
        void action.send(data as JsonValue, to === undefined ? {} : { target: to }).catch(() => { /* the link closed mid-send */ });
      });
    }
    room.onPeerJoin(({ peerId }) => h.onJoin(peerId));
    room.onPeerLeave(({ peerId }) => h.onLeave(peerId));
    room.onError((e) => {
      if (e.code === 'relay-failed') console.warn('A signalling relay is unreachable; others are still in use.');
    });
    return {
      send: (ch, data, to) => senders.get(ch)?.(data, to),
      leave: () => void room.leave().catch(() => { /* already closed */ }),
    };
  }
}

interface Envelope { from: string; to?: string; ch: Channel | 'join' | 'here' | 'bye' | 'beat'; data?: Payload }
const BEAT = 2000;

/** Same-browser rooms. Tabs find each other with no network at all. */
export class BroadcastTransport implements MeshTransport {
  readonly mode = 'local tabs';

  join(name: string, h: RoomHandlers): Promise<MeshRoom> {
    const me = crypto.randomUUID();
    const bc = new BroadcastChannel(`${APP_ID}:${name}`);
    const seen = new Map<string, number>();
    const post = (e: Omit<Envelope, 'from'>): void => bc.postMessage({ ...e, from: me } satisfies Envelope);
    const meet = (id: string): void => {
      const fresh = !seen.has(id);
      seen.set(id, Date.now());
      if (fresh) h.onJoin(id);
    };
    const drop = (id: string): void => {
      if (seen.delete(id)) h.onLeave(id);
    };
    bc.onmessage = (ev: MessageEvent<Envelope>) => {
      const m = ev.data;
      if (m.from === me || (m.to !== undefined && m.to !== me)) return;
      if (m.ch === 'bye') return drop(m.from);
      if (m.ch === 'join') post({ ch: 'here', to: m.from });
      meet(m.from);
      if (m.ch !== 'join' && m.ch !== 'here' && m.ch !== 'beat' && m.data !== undefined) h.onMessage(m.from, m.ch, m.data);
    };
    post({ ch: 'join' });
    const timer = setInterval(() => {
      post({ ch: 'beat' });
      const now = Date.now();
      // Background tabs throttle timers to once a minute, so silence is only a leave after longer than that.
      for (const [id, t] of seen) if (now - t > 70_000) drop(id);
    }, BEAT);
    let open = true;
    const leave = (): void => {
      if (!open) return;
      open = false;
      clearInterval(timer);
      post({ ch: 'bye' });
      bc.close();
    };
    if (typeof window !== 'undefined') window.addEventListener('pagehide', leave, { once: true });
    return Promise.resolve({
      send: (ch, data, to) => {
        if (open) post(to === undefined ? { ch, data } : { ch, data, to });
      },
      leave,
    });
  }
}

/** No peers at all. The player hosts every chunk they stand near. */
export class SoloTransport implements MeshTransport {
  readonly mode = 'solo';
  join(): Promise<MeshRoom> {
    return Promise.resolve({ send: () => {}, leave: () => {} });
  }
}
