/**
 * Serverless multiplayer. Each map chunk is a room; a player joins the chunk they stand in and
 * its eight neighbours. The oldest member of a room is its host and rules on combat, anomalies
 * and world operations there. When the host leaves, the next oldest carries on from the last
 * snapshot everyone already holds.
 */
import { SPEED_SPRINT } from '../game/constants.ts';
import type { World } from '../game/World.ts';
import { CHUNKS_X, clamp } from '../game/constants.ts';
import { ALLEGIANCES } from '../game/content/factions.ts';
import { cleanText, readLook } from '../game/character.ts';
import { MAX_LEVEL } from '../game/Progress.ts';
import { type WorldDelta, type WorldOp, readOp } from '../game/worldOps.ts';
import { AoIManager, roomName } from './AoIManager.ts';
import type { ActMsg, BackendAdapter, BackendEvents, NetStatus, PeerCard, RemotePeer, RulingMsg, SocialMsg } from './BackendAdapter.ts';
import { HostElection } from './HostElection.ts';
import { SnapshotInterpolator } from './SnapshotInterpolator.ts';
import type { Channel, MeshRoom, MeshTransport, Payload } from './transports.ts';
import { POSE_BYTES, type Pose, decodePose, encodePose } from './codec.ts';
import { parseWorld } from './WorldStateSnapshot.ts';

const POSE_MS = 100;
const KEEPALIVE_MS = 1000;
/** Messages a peer may send per second before the rest are dropped, and the size limit for each. */
const RATE = 90;
const MAX_JSON = 48_000;
const MAX_SNAP = 400_000;

interface ChunkRoom {
  index: number;
  net: MeshRoom | null;
  election: HostElection;
  joinedAt: number;
  /** Transport link id to player uid. */
  links: Map<string, string>;
  wasHost: boolean;
  gone: boolean;
}
interface Bucket { tokens: number; at: number }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v) && !ArrayBuffer.isView(v) && !(v instanceof ArrayBuffer);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isBytes = (v: unknown): v is ArrayBuffer | ArrayBufferView => v instanceof ArrayBuffer || ArrayBuffer.isView(v);

export class P2PMeshAdapter implements BackendAdapter {
  readonly uid: string;
  readonly peers = new Map<string, RemotePeer>();
  readonly status: NetStatus;
  private readonly transport: MeshTransport;
  private readonly world: World;
  private readonly aoi = new AoIManager();
  private readonly rooms = new Map<number, ChunkRoom>();
  private readonly buckets = new Map<string, Bucket>();
  private card!: PeerCard;
  private events!: BackendEvents;
  private readonly poseBuf = new ArrayBuffer(POSE_BYTES);
  private readonly poseView = new DataView(this.poseBuf);
  private readonly inPose: Pose = { seq: 0, x: 0, y: 0, dir: 0, flags: 0, hp: 0 };
  private readonly sent: Pose = { seq: 0, x: -1, y: -1, dir: 0, flags: 0, hp: 0 };
  private lastPose = 0;
  private seq = 0;
  private closed = false;

  constructor(transport: MeshTransport, world: World, uid: string = crypto.randomUUID()) {
    this.transport = transport;
    this.world = world;
    this.uid = uid;
    this.status = { mode: transport.mode, online: false, rooms: 0, peers: 0, hosting: 0 };
  }

  connect(card: PeerCard, events: BackendEvents, x: number, y: number): Promise<void> {
    this.card = { ...card, uid: this.uid };
    this.events = events;
    this.updateInterest(x, y);
    this.status.online = true;
    return Promise.resolve();
  }

  /* ---------------------------------------------------------------- rooms */

  updateInterest(x: number, y: number): void {
    if (!this.aoi.update(x, y)) return;
    const want = new Set(this.aoi.rooms);
    for (const [i, r] of this.rooms) if (!want.has(i)) this.leaveRoom(r);
    for (const i of this.aoi.rooms) if (!this.rooms.has(i)) this.joinRoom(i);
    this.refreshStatus();
  }

  private joinRoom(index: number): void {
    const cx = index % CHUNKS_X;
    const cy = Math.floor(index / CHUNKS_X);
    const room: ChunkRoom = { index, net: null, election: new HostElection(), joinedAt: Date.now(), links: new Map(), wasHost: false, gone: false };
    room.election.set(this.uid, room.joinedAt);
    this.rooms.set(index, room);
    this.noteHost(room);
    this.transport.join(roomName(this.world.chunkBiome(cx, cy), cx, cy), {
      onJoin: (link) => this.greet(room, link),
      onLeave: (link) => this.farewell(room, link),
      onMessage: (link, ch, data) => {
        void this.receive(room, link, ch, data);
      },
    }).then((net) => {
      if (room.gone) net.leave();
      else {
        room.net = net;
        this.sendHello(room);
      }
    }).catch((err: unknown) => {
      // Signalling can be blocked by a network. Play continues, hosted locally.
      console.warn('Room join failed; continuing alone in this chunk.', err);
    });
  }

  private leaveRoom(room: ChunkRoom): void {
    room.gone = true;
    room.net?.leave();
    this.rooms.delete(room.index);
    for (const uid of room.links.values()) this.maybeForget(uid);
  }

  private hello(room: ChunkRoom): Payload {
    const { name, title, look, allegiance, level } = this.card;
    return { uid: this.uid, at: room.joinedAt, name, title, look: { ...look }, allegiance, level };
  }
  private sendHello(room: ChunkRoom, link?: string): void {
    room.net?.send('hello', this.hello(room), link);
  }
  announce(card: PeerCard): void {
    this.card = { ...card, uid: this.uid };
    for (const r of this.rooms.values()) if (r.links.size > 0) this.sendHello(r);
  }
  private greet(room: ChunkRoom, link: string): void {
    this.sendHello(room, link);
  }

  private farewell(room: ChunkRoom, link: string): void {
    const uid = room.links.get(link);
    if (uid === undefined) return;
    room.links.delete(link);
    room.election.delete(uid);
    this.noteHost(room);
    this.maybeForget(uid);
    this.refreshStatus();
  }

  /** Drops a player once no shared room links to them. */
  private maybeForget(uid: string): void {
    for (const r of this.rooms.values()) for (const u of r.links.values()) if (u === uid) return;
    const p = this.peers.get(uid);
    if (!p) return;
    this.peers.delete(uid);
    this.buckets.delete(uid);
    this.events.onPeer(p, false);
  }

  private noteHost(room: ChunkRoom): void {
    const self = room.election.host === this.uid;
    if (self === room.wasHost) return;
    room.wasHost = self;
    this.events.onHost(room.index, self);
    this.refreshStatus();
  }
  private refreshStatus(): void {
    let hosting = 0;
    for (const r of this.rooms.values()) if (r.wasHost) hosting++;
    this.status.rooms = this.rooms.size;
    this.status.hosting = hosting;
    this.status.peers = this.peers.size;
  }

  isHost(chunk: number): boolean {
    const r = this.rooms.get(chunk);
    // Outside every subscription there is nobody to defer to.
    return r === undefined || r.election.host === this.uid;
  }

  /* ---------------------------------------------------------------- inbound */

  private allow(link: string): boolean {
    const now = performance.now();
    let b = this.buckets.get(link);
    if (!b) this.buckets.set(link, (b = { tokens: RATE, at: now }));
    b.tokens = Math.min(RATE, b.tokens + ((now - b.at) / 1000) * RATE);
    b.at = now;
    if (b.tokens < 1) return false;
    b.tokens--;
    return true;
  }

  private async receive(room: ChunkRoom, link: string, ch: Channel, data: Payload): Promise<void> {
    if (this.closed || room.gone || !this.allow(link)) return;
    if (ch === 'hello') return this.onHello(room, link, data);
    const uid = room.links.get(link);
    if (uid === undefined) return;
    const fromHost = room.election.host === uid;
    switch (ch) {
      case 'pose':
        if (isBytes(data)) this.onPose(room, uid, data);
        return;
      case 'mobs':
        if (fromHost && isBytes(data)) this.events.onMobs(room.index, data);
        return;
      case 'snap': {
        if (!fromHost || typeof data !== 'string' || data.length > MAX_SNAP) return;
        try {
          this.events.onWorld({ full: await parseWorld(JSON.parse(data) as unknown) });
        } catch (err) {
          console.warn('Ignored an invalid world snapshot from a peer.', err);
        }
        return;
      }
      case 'msg':
        if (typeof data === 'string' && data.length <= MAX_JSON) await this.onMsg(room, uid, fromHost, data);
    }
  }

  private onHello(room: ChunkRoom, link: string, data: Payload): void {
    if (!isObj(data)) return;
    const { uid, at, name, title, look, allegiance, level } = data;
    if (typeof uid !== 'string' || uid.length > 64 || uid === this.uid || !isNum(at)) return;
    // One link speaks for one uid. A second link may not claim a uid that is already present.
    const bound = room.links.get(link);
    if (bound !== undefined && bound !== uid) return;
    if (bound === undefined) for (const u of room.links.values()) if (u === uid) return;
    const now = Date.now();
    const first = !this.peers.has(uid);
    if (first) {
      const card: PeerCard = {
        uid,
        name: cleanText(typeof name === 'string' ? name : '').slice(0, 20) || 'Nameless',
        title: cleanText(typeof title === 'string' ? title : '').slice(0, 24),
        look: readLook(look),
        allegiance: ALLEGIANCES.find((a) => a === allegiance) ?? 'lantern',
        level: readLevel(level),
      };
      this.peers.set(uid, { card, pose: { seq: -1, x: 0, y: 0, dir: 0, flags: 0, hp: 100 }, interp: new SnapshotInterpolator(), lastSeen: 0, strikes: 0 });
    }
    else (this.peers.get(uid) as RemotePeer).card.level = readLevel(level);
    room.links.set(link, uid);
    // Join times are self-reported. Bound them so a clock set to 1970 cannot seize a room.
    room.election.set(uid, clamp(at, now - 12 * 3600_000, now + 5000));
    this.noteHost(room);
    if (bound === undefined) {
      this.sendHello(room, link);
      if (room.election.host === this.uid) room.net?.send('snap', JSON.stringify(this.events.snapshot()), link);
    }
    if (first) this.events.onPeer(this.peers.get(uid) as RemotePeer, true);
    this.refreshStatus();
  }

  private onPose(room: ChunkRoom, uid: string, data: ArrayBuffer | ArrayBufferView): void {
    const peer = this.peers.get(uid);
    const p = this.inPose;
    if (!peer || !decodePose(data, p)) return;
    const now = performance.now();
    const cur = peer.pose;
    if (cur.seq >= 0) {
      const ahead = (p.seq - cur.seq) & 0xffff;
      if (ahead === 0 || ahead > 0x8000) return;
      const dt = Math.max(0.05, (now - peer.lastSeen) / 1000);
      const dist = Math.hypot(p.x - cur.x, p.y - cur.y);
      const far = dist > SPEED_SPRINT * 1.35 * dt + 0.9;
      const woke = far && this.events.legalJump(p.x, p.y, cur);
      if ((far || this.world.solid(p.x, p.y)) && !woke) {
        peer.strikes++;
        // Hold the last good position. Give up after a while, so a real desync can heal.
        if (peer.strikes < 25) {
          if (room.election.host === this.uid && peer.strikes % 5 === 1) this.ruling(room.index, { k: 'fix', to: uid, x: cur.x, y: cur.y });
          return;
        }
      }
    }
    peer.strikes = 0;
    cur.seq = p.seq;
    cur.x = p.x;
    cur.y = p.y;
    cur.dir = p.dir;
    cur.flags = p.flags;
    cur.hp = p.hp;
    peer.lastSeen = now;
    peer.interp.push(now, p.x, p.y);
  }

  private async onMsg(room: ChunkRoom, uid: string, fromHost: boolean, text: string): Promise<void> {
    let m: unknown;
    try {
      m = JSON.parse(text);
    } catch {
      return;
    }
    if (!isObj(m)) return;
    switch (m['k']) {
      case 'act': {
        const { a, x, y, dx, dy, q } = m;
        if (room.election.host === this.uid && isNum(a) && isNum(x) && isNum(y) && isNum(dx) && isNum(dy) && isNum(q)) this.events.onAct(uid, room.index, { a, x, y, dx, dy, q });
        return;
      }
      case 'op': {
        if (room.election.host !== this.uid) return;
        const op = await readOp(m['op']);
        if (op) this.events.onOp(uid, room.index, op);
        return;
      }
      case 'delta':
        if (fromHost) this.events.onWorld({ delta: m['d'] });
        return;
      case 'chat':
        if (typeof m['t'] === 'string') this.events.onSocial(uid, { k: 'chat', t: cleanText(m['t']).slice(0, 140) });
        return;
      case 'emote':
        if (isNum(m['e'])) this.events.onSocial(uid, { k: 'emote', e: clamp(Math.floor(m['e']), 0, 7) });
        return;
      case 'jam':
        if (isNum(m['i']) && isNum(m['s']) && isNum(m['n'])) this.events.onSocial(uid, { k: 'jam', i: clamp(Math.floor(m['i']), 0, 2), s: m['s'], n: clamp(Math.floor(m['n']), 0, 7) });
        return;
      case 'revive':
        if (typeof m['to'] === 'string') this.events.onSocial(uid, { k: 'revive', to: m['to'] });
        return;
      case 'group':
        if (typeof m['id'] === 'string') this.events.onSocial(uid, { k: 'group', id: m['id'].slice(0, 40) });
        return;
      case 'invite':
        if (typeof m['to'] === 'string' && typeof m['id'] === 'string') this.events.onSocial(uid, { k: 'invite', to: m['to'], id: m['id'].slice(0, 40) });
        return;
      default:
        if (fromHost) {
          const r = readRuling(m);
          if (r) this.events.onRuling(room.index, r);
        }
    }
  }

  /* ---------------------------------------------------------------- outbound */

  sendPose(p: Pose, now: number): void {
    const since = now - this.lastPose;
    if (since < POSE_MS) return;
    const s = this.sent;
    const same = Math.abs(p.x - s.x) < 0.004 && Math.abs(p.y - s.y) < 0.004 && p.dir === s.dir && p.flags === s.flags && p.hp === s.hp;
    if (same && since < KEEPALIVE_MS) return;
    this.lastPose = now;
    this.seq = (this.seq + 1) & 0xffff;
    s.x = p.x;
    s.y = p.y;
    s.dir = p.dir;
    s.flags = p.flags;
    s.hp = p.hp;
    s.seq = this.seq;
    const room = this.rooms.get(this.aoi.active);
    if (!room?.net || room.links.size === 0) return;
    encodePose(s, this.poseView);
    room.net.send('pose', new Uint8Array(this.poseBuf.slice(0)));
  }
  sendMobs(chunk: number, packet: Uint8Array): void {
    const r = this.rooms.get(chunk);
    if (r?.net && r.links.size > 0) r.net.send('mobs', packet);
  }
  /** True when anyone would receive a mob snapshot for this chunk. */
  hasAudience(chunk: number): boolean {
    return (this.rooms.get(chunk)?.links.size ?? 0) > 0;
  }
  private toHost(chunk: number, body: Record<string, unknown>): void {
    const r = this.rooms.get(chunk);
    if (!r?.net) return;
    for (const [link, uid] of r.links) if (uid === r.election.host) return r.net.send('msg', JSON.stringify(body), link);
  }
  act(chunk: number, msg: ActMsg): void {
    if (this.isHost(chunk)) this.events.onAct(this.uid, chunk, msg);
    else this.toHost(chunk, { k: 'act', ...msg });
  }
  ruling(chunk: number, msg: RulingMsg): void {
    this.rooms.get(chunk)?.net?.send('msg', JSON.stringify(msg));
    this.events.onRuling(chunk, msg);
  }
  social(msg: SocialMsg): void {
    this.rooms.get(this.aoi.active)?.net?.send('msg', JSON.stringify(msg));
  }
  op(chunk: number, op: WorldOp): void {
    if (this.isHost(chunk)) this.events.onOp(this.uid, chunk, op);
    else this.toHost(chunk, { k: 'op', op });
  }
  publish(chunk: number, delta: WorldDelta): void {
    const text = JSON.stringify({ k: 'delta', d: delta });
    // The authority for a chunk may also lead its neighbours. Tell every room it hosts.
    for (const r of this.rooms.values()) if (r.index === chunk || r.wasHost) r.net?.send('msg', text);
  }

  private lastGossip = 0;
  /** Hosts repeat the world every so often, which carries news between rooms that share no host. */
  tick(now: number): void {
    if (now - this.lastGossip < 30_000) return;
    this.lastGossip = now;
    let text = '';
    for (const r of this.rooms.values()) {
      if (!r.wasHost || r.links.size === 0) continue;
      text ||= JSON.stringify(this.events.snapshot());
      r.net?.send('snap', text);
    }
  }

  close(): void {
    this.closed = true;
    for (const r of [...this.rooms.values()]) this.leaveRoom(r);
    this.status.online = false;
  }
}

/** Levels are self-reported, like everything on a card, so hold them to the legal range. */
export const readLevel = (v: unknown): number => (isNum(v) ? clamp(Math.floor(v), 1, MAX_LEVEL) : 1);

function readRuling(m: Record<string, unknown>): RulingMsg | null {
  const { k, m: mob, d, by, n, to, c, a, x, y, dx, dy, q } = m;
  switch (k) {
    case 'hit':
      return isNum(mob) && isNum(d) && typeof by === 'string' ? { k, m: mob, d: clamp(d, 0, 200), by } : null;
    case 'slain':
      return isNum(mob) && isNum(n) && typeof by === 'string' ? { k, m: mob, by, n } : null;
    case 'hurt':
      // One blow can never take more than half a healthy traveller.
      return typeof to === 'string' && isNum(d) && isNum(c) && isNum(mob) ? { k, to, d: clamp(d, 0, 50), c: clamp(c, 0, 40), m: mob } : null;
    case 'aid':
      return typeof to === 'string' && isNum(d) && isNum(c) ? { k, to, d: clamp(d, 0, 60), c: clamp(c, 0, 60) } : null;
    case 'cast':
      return typeof by === 'string' && isNum(a) && isNum(x) && isNum(y) && isNum(dx) && isNum(dy) && isNum(q) ? { k, by, a, x, y, dx, dy, q } : null;
    case 'fix':
      return typeof to === 'string' && isNum(x) && isNum(y) ? { k, to, x, y } : null;
    default:
      return null;
  }
}
