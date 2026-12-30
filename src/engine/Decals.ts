/** Rings and soft shadows laid on the ground. They read the height map, so they follow every bump. */
import { BufferAttribute, BufferGeometry, Color, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial } from 'three';
import { GH, GRID, GW, type Relief } from './Relief.ts';

const MAX = 64;
export const DECAL = { RING: 0, SHADE: 1, FILL: 2 } as const;

export class Decals {
  readonly mesh: Mesh;
  private readonly at = new Float32Array(MAX * 4);
  private readonly ink = new Float32Array(MAX * 4);
  private readonly aAt: InstancedBufferAttribute;
  private readonly aInk: InstancedBufferAttribute;
  private readonly geo: InstancedBufferGeometry;
  private readonly c = new Color();
  private n = 0;

  constructor(relief: Relief) {
    const rings = 8;
    const seg = 40;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= rings; i++) {
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        pos.push((Math.cos(a) * i) / rings, 0, (Math.sin(a) * i) / rings);
        if (i === rings) continue;
        const k = (j + 1) % seg;
        idx.push(i * seg + j, i * seg + k, (i + 1) * seg + j, i * seg + k, (i + 1) * seg + k, (i + 1) * seg + j);
      }
    }
    const base = new BufferGeometry();
    base.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    this.geo = new InstancedBufferGeometry();
    this.geo.setAttribute('position', base.getAttribute('position'));
    this.geo.setIndex(idx);
    this.aAt = new InstancedBufferAttribute(this.at, 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.aInk = new InstancedBufferAttribute(this.ink, 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.geo.setAttribute('aAt', this.aAt);
    this.geo.setAttribute('aInk', this.aInk);
    this.mesh = new Mesh(this.geo, new ShaderMaterial({
      uniforms: { uHeight: { value: relief.texture } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, side: 2,
      vertexShader: /* glsl */ `
attribute vec4 aAt; attribute vec4 aInk; uniform sampler2D uHeight; varying vec2 vP; varying vec4 vInk; varying float vKind;
void main() {
  vP = position.xz; vInk = aInk; vKind = aAt.w;
  vec2 w = aAt.xy + position.xz * aAt.z;
  float h = texture2D(uHeight, (w * ${GRID}.0 + 0.5) / vec2(${GW}.0, ${GH}.0)).r;
  gl_Position = projectionMatrix * viewMatrix * vec4(w.x, max(h, 0.0) + 0.04, w.y, 1.0);
}`,
      fragmentShader: /* glsl */ `
varying vec2 vP; varying vec4 vInk; varying float vKind;
void main() {
  float r = length(vP);
  if (vKind > 1.5) { float a = smoothstep(1.0, 0.94, r) * vInk.a; gl_FragColor = vec4(vInk.rgb * a, a * 0.5); return; }
  if (vKind > 0.5) { float a = smoothstep(1.0, 0.1, r) * vInk.a; gl_FragColor = vec4(0.0, 0.0, 0.0, a); return; }
  float edge = smoothstep(0.86, 0.95, r) * smoothstep(1.0, 0.97, r);
  float a = (edge + 0.14 * smoothstep(0.2, 1.0, r) * step(r, 0.99)) * vInk.a;
  gl_FragColor = vec4(vInk.rgb * a, a * 0.35);
}`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  begin(): void {
    this.n = 0;
  }
  add(x: number, y: number, r: number, color: number, alpha: number, kind: number = DECAL.RING): void {
    if (this.n >= MAX) return;
    const i = this.n++ * 4;
    this.at[i] = x;
    this.at[i + 1] = y;
    this.at[i + 2] = r;
    this.at[i + 3] = kind;
    this.c.setHex(color);
    this.ink[i] = this.c.r;
    this.ink[i + 1] = this.c.g;
    this.ink[i + 2] = this.c.b;
    this.ink[i + 3] = alpha;
  }
  end(): void {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    this.aAt.needsUpdate = this.aInk.needsUpdate = true;
  }
}
