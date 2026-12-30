/**
 * The seam between the game and whatever carries it. The mesh adapter and the future Go
 * server adapter implement the same interface, so gameplay and UI never learn which is live.
 */
import type { Allegiance } from '../game/content/factions.ts';
import type { WorldDelta, WorldOp } from '../game/worldOps.ts';
import type { Look } from '../game/content/looks.ts';
import type { Pose } from './codec.ts';
import type { SnapshotInterpolator } from './SnapshotInterpolator.ts';
import type { WorldState } from './WorldStateSnapshot.ts';

/** What other players may know about you. Sub-faction membership is deliberately absent. */
export interface PeerCard { uid: string; name: string; title: string; look: Look; allegiance: Allegiance; level: number }

export interface RemotePeer {
  card: PeerCard;
  pose: Pose;
  interp: SnapshotInterpolator;
  lastSeen: number;
  strikes: number;
}

/** Combat intent, sent to the chunk's authority. `a` is an index into the skill table. */
export interface ActMsg { a: number; x: number; y: number; dx: number; dy: number; q: number }

/** Rulings, sent by the chunk's authority. */
export type RulingMsg =
  | { k: 'hit'; m: number; d: number; by: string }
  | { k: 'slain'; m: number; by: string; n: number }
  | { k: 'hurt'; to: string; d: number; c: number; m: number }
  | { k: 'aid'; to: string; d: number; c: number }
  | { k: 'cast'; by: string; a: number; x: number; y: number; dx: number; dy: number; q: number }
  | { k: 'fix'; to: string; x: number; y: number };

export type SocialMsg =
  | { k: 'chat'; t: string }
  | { k: 'emote'; e: number }
  | { k: 'jam'; i: number; s: number; n: number }
  | { k: 'revive'; to: string }
  /** Which group the sender is in, or '' for none. Repeated now and then so late arrivals hear it. */
  | { k: 'group'; id: string }
  | { k: 'invite'; to: string; id: string };

export interface BackendEvents {
  onPeer(peer: RemotePeer, joined: boolean): void;
  onAct(uid: string, chunk: number, act: ActMsg): void;
  onRuling(chunk: number, r: RulingMsg): void;
  onMobs(chunk: number, bytes: ArrayBuffer | ArrayBufferView): void;
  onSocial(uid: string, m: SocialMsg): void;
  /** Called on the authority only. */
  onOp(uid: string, chunk: number, op: WorldOp): void;
  onWorld(update: { full: WorldState } | { delta: unknown }): void;
  onHost(chunk: number, self: boolean): void;
  snapshot(): WorldState;
  /** True when a sudden move to this spot is legitimate, such as waking at a hearth. */
  /** True for a jump the rules allow: waking at a fire, or stepping off a cart. */
  legalJump(x: number, y: number, from: { x: number; y: number; flags: number }): boolean;
}

export interface NetStatus { mode: string; online: boolean; rooms: number; peers: number; hosting: number }

export interface BackendAdapter {
  readonly uid: string;
  readonly peers: ReadonlyMap<string, RemotePeer>;
  readonly status: NetStatus;
  connect(card: PeerCard, events: BackendEvents, x: number, y: number): Promise<void>;
  /** Tells everyone nearby that something on the card changed, such as a new level. */
  announce(card: PeerCard): void;
  /** Tells the backend where the player is, so it can move room subscriptions. */
  updateInterest(x: number, y: number): void;
  isHost(chunk: number): boolean;
  /** Rate-limited to 10 Hz inside. Safe to call every frame. */
  sendPose(pose: Pose, now: number): void;
  sendMobs(chunk: number, packet: Uint8Array): void;
  act(chunk: number, msg: ActMsg): void;
  ruling(chunk: number, msg: RulingMsg): void;
  social(msg: SocialMsg): void;
  op(chunk: number, op: WorldOp): void;
  publish(chunk: number, delta: WorldDelta): void;
  tick(now: number): void;
  close(): void;
}
