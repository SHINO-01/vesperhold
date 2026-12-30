/** Texture arrays for the ground and for everything standing on it, filled by worker threads as they are needed. */
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RepeatWrapping, SRGBColorSpace } from 'three';
import { DETAIL_COUNT, synthesize } from './ProceduralTextures.ts';
import type { SurfaceAsk, SurfaceReply } from './surface.worker.ts';


export interface SurfaceArrays { albedo: DataArrayTexture; surface: DataArrayTexture }

function array(size: number, layers: number, colour: boolean, fill: readonly [number, number, number, number]): DataArrayTexture {
  const data = new Uint8Array(size * size * 4 * layers);
  for (let i = 0; i < data.length; i += 4) data.set(fill, i);
  const t = new DataArrayTexture(data, size, size, layers);
  t.format = RGBAFormat;
  t.colorSpace = colour ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export class SurfaceBank {
  readonly ground: SurfaceArrays;
  readonly detail: SurfaceArrays;
  private readonly sizes: readonly [number, number];
  private readonly workers: Worker[] = [];
  private readonly idle: Worker[] = [];
  private readonly queue: { ask: SurfaceAsk; done: () => void }[] = [];
  private readonly asked = new Map<number, Promise<void>>();

  constructor(low: boolean) {
    this.sizes = low ? [512, 256] : [1024, 512];
    this.ground = { albedo: array(this.sizes[0], 16, true, [92, 84, 70, 128]), surface: array(this.sizes[0], 16, false, [128, 128, 220, 255]) };
    this.detail = { albedo: array(this.sizes[1], DETAIL_COUNT, true, [190, 190, 190, 128]), surface: array(this.sizes[1], DETAIL_COUNT, false, [128, 128, 210, 255]) };
    const n = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
    try {
      for (let i = 0; i < n; i++) this.workers.push(new Worker(new URL('./surface.worker.ts', import.meta.url), { type: 'module' }));
    } catch {
      // Some embedded browsers refuse module workers. The main thread paints instead.
    }
    this.idle.push(...this.workers);
  }

  /** Paints a surface once. Later calls share the first promise. */
  want(kind: 0 | 1, id: number): Promise<void> {
    const key = kind * 100 + id;
    const had = this.asked.get(key);
    if (had) return had;
    const p = new Promise<void>((resolve) => {
      this.queue.push({ ask: { kind, id, size: this.sizes[kind] as number }, done: resolve });
    });
    this.asked.set(key, p);
    this.next();
    return p;
  }

  private next(): void {
    if (this.workers.length === 0) {
      const q = this.queue.shift();
      if (!q) return;
      setTimeout(() => {
        this.store({ ...q.ask, ...synthesize(q.ask.kind, q.ask.id, q.ask.size) });
        q.done();
        this.next();
      }, 0);
      return;
    }
    while (this.queue.length > 0 && this.idle.length > 0) {
      const w = this.idle.pop() as Worker;
      const q = this.queue.shift() as (typeof this.queue)[number];
      w.onmessage = (e: MessageEvent<SurfaceReply>) => {
        this.store(e.data);
        this.idle.push(w);
        q.done();
        this.next();
      };
      w.onerror = () => {
        // Paint it here rather than leave a hole.
        this.store({ ...q.ask, ...synthesize(q.ask.kind, q.ask.id, q.ask.size) });
        q.done();
      };
      w.postMessage(q.ask);
    }
  }

  private store(r: SurfaceReply): void {
    const set = r.kind === 0 ? this.ground : this.detail;
    const at = r.id * r.size * r.size * 4;
    for (const [tex, px] of [[set.albedo, r.albedo], [set.surface, r.surface]] as const) {
      (tex.image.data as Uint8Array).set(px, at);
      tex.addLayerUpdate(r.id);
      tex.needsUpdate = true;
    }
  }
}
