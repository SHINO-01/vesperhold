/** Fixed binary layouts for the two high-rate packets: player poses and mob snapshots. */
import { clamp } from '../game/constants.ts';

/** 1/200th of a tile. The world is 256 tiles wide, so a u16 covers it. */
const Q = 200;
const qpos = (v: number): number => clamp(Math.round(v * Q), 0, 65535);

export const PF = { CROUCH: 4, LANTERN: 8, SPRINT: 16, DOWN: 32, STRIKE: 64, MULE: 128, VEIL: 256, BRACE: 512 } as const;

export interface Pose { seq: number; x: number; y: number; dir: number; flags: number; hp: number }
export const POSE_BYTES = 10;

export function encodePose(p: Pose, view: DataView): void {
  view.setUint16(0, p.seq & 0xffff);
  view.setUint16(2, qpos(p.x));
  view.setUint16(4, qpos(p.y));
  view.setUint16(6, (p.dir & 3) | (p.flags & 0x3fc));
  view.setUint8(8, clamp(Math.round(p.hp), 0, 255));
  view.setUint8(9, 0xa1);
}
/** Returns false when the packet is malformed. */
export function decodePose(buf: ArrayBuffer | ArrayBufferView, out: Pose): boolean {
  const v = asView(buf);
  if (v.byteLength !== POSE_BYTES || v.getUint8(9) !== 0xa1) return false;
  out.seq = v.getUint16(0);
  out.x = v.getUint16(2) / Q;
  out.y = v.getUint16(4) / Q;
  const b = v.getUint16(6);
  out.dir = b & 3;
  out.flags = b & 0x3fc;
  out.hp = v.getUint8(8);
  return true;
}

export interface MobRecord { id: number; x: number; y: number; hp: number; state: number }
export const MOB_BYTES = 8;

export class MobPacket {
  private readonly buf = new ArrayBuffer(4 + MOB_BYTES * 255);
  private readonly view = new DataView(this.buf);
  private n = 0;

  begin(chunk: number, tick: number): void {
    this.n = 0;
    this.view.setUint8(0, chunk);
    this.view.setUint16(1, tick & 0xffff);
  }
  add(id: number, x: number, y: number, hp01: number, state: number): void {
    if (this.n >= 255) return;
    const o = 4 + this.n++ * MOB_BYTES;
    this.view.setUint16(o, id);
    this.view.setUint16(o + 2, qpos(x));
    this.view.setUint16(o + 4, qpos(y));
    // Alive mobs never round down to zero health.
    this.view.setUint8(o + 6, hp01 <= 0 ? 0 : Math.max(1, Math.round(clamp(hp01, 0, 1) * 255)));
    this.view.setUint8(o + 7, state);
  }
  get size(): number {
    return this.n;
  }
  /** Copies the used part. Called at most ten times a second per hosted chunk. */
  finish(): Uint8Array {
    this.view.setUint8(3, this.n);
    return new Uint8Array(this.buf.slice(0, 4 + this.n * MOB_BYTES));
  }
}

const scratch: MobRecord = { id: 0, x: 0, y: 0, hp: 0, state: 0 };
/** Visits each record in a snapshot. Returns the chunk index, or -1 when the packet is malformed. */
export function decodeMobs(buf: ArrayBuffer | ArrayBufferView, visit: (m: MobRecord) => void): number {
  const v = asView(buf);
  if (v.byteLength < 4) return -1;
  const n = v.getUint8(3);
  if (v.byteLength !== 4 + n * MOB_BYTES) return -1;
  for (let i = 0; i < n; i++) {
    const o = 4 + i * MOB_BYTES;
    scratch.id = v.getUint16(o);
    scratch.x = v.getUint16(o + 2) / Q;
    scratch.y = v.getUint16(o + 4) / Q;
    scratch.hp = v.getUint8(o + 6) / 255;
    scratch.state = v.getUint8(o + 7);
    visit(scratch);
  }
  return v.getUint8(0);
}

function asView(b: ArrayBuffer | ArrayBufferView): DataView {
  return ArrayBuffer.isView(b) ? new DataView(b.buffer, b.byteOffset, b.byteLength) : new DataView(b);
}
