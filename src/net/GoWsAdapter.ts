/**
 * Client half of the dedicated backend described in Part IV of the design document:
 * Go, WebSockets, binary MessagePack, Redis and PostgreSQL. No such server ships with this
 * repository. Point the game at one with `?server=wss://host/ws` once it exists.
 *
 * Wire contract. Every frame is one MessagePack array `[type, ...fields]`.
 *   client -> server: ["hello", card] ["pose", bin] ["act", chunk, act] ["op", chunk, op] ["social", msg]
 *   server -> client: ["world", snapshot] ["delta", delta] ["peer", card, joined] ["pose", uid, bin]
 *                     ["mobs", chunk, bin] ["ruling", chunk, ruling] ["social", uid, msg]
 * The server is the authority for every chunk, so `isHost` is always false here.
 */
import { ALLEGIANCES } from '../game/content/factions.ts';
import { cleanText, readLook } from '../game/character.ts';
import type { WorldOp } from '../game/worldOps.ts';
import type { ActMsg, BackendAdapter, BackendEvents, NetStatus, PeerCard, RemotePeer, RulingMsg, SocialMsg } from './BackendAdapter.ts';
import { readLevel } from './P2PMeshAdapter.ts';
import { SnapshotInterpolator } from './SnapshotInterpolator.ts';
import { POSE_BYTES, type Pose, decodePose, encodePose } from './codec.ts';
import { type Packable, pack, unpack } from './msgpack.ts';
import { parseWorld } from './WorldStateSnapshot.ts';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export class GoWsAdapter implements BackendAdapter {
  readonly uid = crypto.randomUUID();
  readonly peers = new Map<string, RemotePeer>();
  readonly status: NetStatus = { mode: 'dedicated server', online: false, rooms: 0, peers: 0, hosting: 0 };
  private readonly url: string;
  private ws: WebSocket | null = null;
  private events!: BackendEvents;
  private card!: PeerCard;
  private lastPose = 0;
  private seq = 0;
  private retry = 1000;
  private closed = false;
  private readonly buf = new ArrayBuffer(POSE_BYTES);
  private readonly view = new DataView(this.buf);
  private readonly inPose: Pose = { seq: 0, x: 0, y: 0, dir: 0, flags: 0, hp: 0 };

  constructor(url: string) {
    this.url = url;
  }

  connect(card: PeerCard, events: BackendEvents): Promise<void> {
    this.card = { ...card, uid: this.uid };
    this.events = events;
    this.open();
    return Promise.resolve();
  }
  private open(): void {
    const ws = new WebSocket(this.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 1000;
      this.status.online = true;
      this.hello();
    };
    ws.onmessage = (e: MessageEvent<ArrayBuffer>) => {
      try {
        const m = unpack(new Uint8Array(e.data));
        if (Array.isArray(m)) void this.receive(m as unknown[]);
      } catch (err) {
        console.warn('Dropped a malformed server frame.', err);
      }
    };
    ws.onclose = () => {
      this.status.online = false;
      if (this.closed) return;
      setTimeout(() => this.open(), this.retry);
      this.retry = Math.min(30_000, this.retry * 2);
    };
  }
  private hello(): void {
    const { uid, name, title, look, allegiance, level } = this.card;
    this.send(['hello', { uid, name, title, look: { ...look }, allegiance, level }]);
  }
  announce(card: PeerCard): void {
    this.card = { ...card, uid: this.uid };
    this.hello();
  }
  private send(m: Packable): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(pack(m));
  }

  private async receive(m: unknown[]): Promise<void> {
    const [type, a, b] = m;
    switch (type) {
      case 'world':
        this.events.onWorld({ full: await parseWorld(a) });
        break;
      case 'delta':
        this.events.onWorld({ delta: a });
        break;
      case 'peer': {
        if (!isObj(a) || typeof a['uid'] !== 'string' || a['uid'] === this.uid) return;
        const uid = a['uid'];
        if (b === false) {
          const gone = this.peers.get(uid);
          if (gone) {
            this.peers.delete(uid);
            this.events.onPeer(gone, false);
          }
        } else if (!this.peers.has(uid)) {
          const text = (v: unknown, n: number): string => cleanText(typeof v === 'string' ? v : '').slice(0, n);
          const peer: RemotePeer = {
            card: { uid, name: text(a['name'], 20) || 'Nameless', title: text(a['title'], 24), look: readLook(a['look']), allegiance: ALLEGIANCES.find((x) => x === a['allegiance']) ?? 'lantern', level: readLevel(a['level']) },
            pose: { seq: -1, x: 0, y: 0, dir: 0, flags: 0, hp: 100 }, interp: new SnapshotInterpolator(), lastSeen: 0, strikes: 0,
          };
          this.peers.set(uid, peer);
          this.events.onPeer(peer, true);
        }
        else (this.peers.get(uid) as RemotePeer).card.level = readLevel(a['level']);
        this.status.peers = this.peers.size;
        break;
      }
      case 'pose': {
        const peer = typeof a === 'string' ? this.peers.get(a) : undefined;
        if (!peer || !(b instanceof Uint8Array) || !decodePose(b, this.inPose)) return;
        Object.assign(peer.pose, this.inPose);
        peer.lastSeen = performance.now();
        peer.interp.push(peer.lastSeen, peer.pose.x, peer.pose.y);
        break;
      }
      case 'mobs':
        if (typeof a === 'number' && b instanceof Uint8Array) this.events.onMobs(a, b);
        break;
      case 'ruling':
        if (typeof a === 'number' && isObj(b) && typeof b['k'] === 'string') this.events.onRuling(a, b as RulingMsg);
        break;
      case 'social':
        if (typeof a === 'string' && isObj(b) && typeof b['k'] === 'string') this.events.onSocial(a, b as SocialMsg);
    }
  }

  updateInterest(): void { /* the server filters by position */ }
  isHost(): boolean {
    return false;
  }
  sendPose(p: Pose, now: number): void {
    if (now - this.lastPose < 100) return;
    this.lastPose = now;
    this.seq = (this.seq + 1) & 0xffff;
    encodePose({ ...p, seq: this.seq }, this.view);
    this.send(['pose', new Uint8Array(this.buf.slice(0))]);
  }
  sendMobs(): void { /* server authority */ }
  act(chunk: number, msg: ActMsg): void {
    this.send(['act', chunk, { ...msg }]);
  }
  ruling(): void { /* server authority */ }
  social(msg: SocialMsg): void {
    this.send(['social', { ...msg }]);
  }
  op(chunk: number, op: WorldOp): void {
    this.send(['op', chunk, JSON.parse(JSON.stringify(op)) as Packable]);
  }
  publish(): void { /* server authority */ }
  tick(): void { /* the socket keeps itself alive */ }
  close(): void {
    this.closed = true;
    this.ws?.close();
  }
}
