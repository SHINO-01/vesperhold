/** Paints one surface per message, off the main thread. */
import { synthesize } from './ProceduralTextures.ts';

export interface SurfaceAsk { kind: 0 | 1; id: number; size: number }
export interface SurfaceReply extends SurfaceAsk { albedo: Uint8ClampedArray; surface: Uint8ClampedArray }

self.onmessage = (e: MessageEvent<SurfaceAsk>) => {
  const { kind, id, size } = e.data;
  const m = synthesize(kind, id, size);
  const reply: SurfaceReply = { kind, id, size, ...m };
  self.postMessage(reply, { transfer: [m.albedo.buffer, m.surface.buffer] });
};
