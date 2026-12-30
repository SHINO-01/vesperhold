/** Pooled billboards in one draw call: sparks, smoke, splashes, and the soft halo around every flame. */
import { BufferAttribute, BufferGeometry, Color, CustomBlending, DynamicDrawUsage, OneFactor, OneMinusSrcAlphaFactor, Points, ShaderMaterial } from 'three';

const MAX = 1400;
const HALOS = 72;
const N = MAX + HALOS;

export class Particles {
  readonly points: Points;
  readonly scale = { value: 800 };
  private readonly pos = new Float32Array(N * 3);
  private readonly col = new Float32Array(N * 4);
  private readonly size = new Float32Array(N);
  private readonly vx = new Float32Array(MAX);
  private readonly vy = new Float32Array(MAX);
  private readonly vz = new Float32Array(MAX);
  private readonly gravity = new Float32Array(MAX);
  private readonly life = new Float32Array(MAX);
  private readonly max = new Float32Array(MAX);
  private readonly alpha = new Float32Array(MAX);
  private readonly grow = new Float32Array(MAX);
  private readonly glow = new Uint8Array(MAX);
  private next = 0;
  private halos = 0;
  private readonly tint = new Color();
  private readonly aPos: BufferAttribute;
  private readonly aCol: BufferAttribute;
  private readonly aSize: BufferAttribute;

  constructor() {
    const g = new BufferGeometry();
    this.aPos = new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage);
    this.aCol = new BufferAttribute(this.col, 4).setUsage(DynamicDrawUsage);
    this.aSize = new BufferAttribute(this.size, 1).setUsage(DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('aCol', this.aCol);
    g.setAttribute('aSize', this.aSize);
    this.points = new Points(g, new ShaderMaterial({
      uniforms: { uScale: this.scale }, transparent: true, depthWrite: false,
      // Colour arrives premultiplied. Alpha 0 adds light, alpha 1 covers.
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
attribute vec4 aCol; attribute float aSize; uniform float uScale; varying vec4 vCol;
void main() {
  vCol = aCol;
  vec4 v = viewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize <= 0.0 ? 0.0 : min(aSize * uScale / max(0.3, -v.z), 420.0);
  vCol *= smoothstep(0.25, 0.9, -v.z) * exp(v.z * 0.018);
  gl_Position = aSize <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v;
}`,
      fragmentShader: 'varying vec4 vCol; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float k = max(0.0, 1.0 - r); k = k * k * (3.0 - 2.0 * k); gl_FragColor = vCol * k; }',
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** Metres and seconds throughout. `y` is height. */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, gravity: number, life: number, size: number, color: number, alpha: number, glow: boolean, grow = 0): void {
    const i = this.next;
    this.next = (i + 1) % MAX;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.gravity[i] = gravity;
    this.life[i] = this.max[i] = life;
    this.size[i] = size;
    this.alpha[i] = alpha;
    this.glow[i] = glow ? 1 : 0;
    this.grow[i] = grow;
    this.tint.setHex(color);
    this.col[i * 4] = this.tint.r;
    this.col[i * 4 + 1] = this.tint.g;
    this.col[i * 4 + 2] = this.tint.b;
    this.base[i * 3] = this.tint.r;
    this.base[i * 3 + 1] = this.tint.g;
    this.base[i * 3 + 2] = this.tint.b;
  }
  private readonly base = new Float32Array(MAX * 3);

  burst(x: number, y: number, z: number, n: number, speed: number, color: number, life: number, size: number, glow: boolean): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const q = speed * (0.3 + Math.random() * 0.7);
      this.emit(x, y, z, Math.cos(a) * q, speed * (0.3 + Math.random() * 0.9), Math.sin(a) * q, 6, life * (0.6 + Math.random() * 0.6), size * (0.6 + Math.random() * 0.8), color, glow ? 1 : 0.8, glow);
    }
  }

  beginHalos(): void {
    this.halos = 0;
  }
  halo(x: number, y: number, z: number, size: number, r: number, g: number, b: number): void {
    if (this.halos >= HALOS) return;
    const i = MAX + this.halos++;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.size[i] = size;
    this.col[i * 4] = r;
    this.col[i * 4 + 1] = g;
    this.col[i * 4 + 2] = b;
    this.col[i * 4 + 3] = 0;
  }

  update(dt: number): void {
    for (let i = 0; i < MAX; i++) {
      const l = this.life[i] as number;
      if (l <= 0) continue;
      const left = l - dt;
      this.life[i] = left;
      if (left <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.vy[i] = (this.vy[i] as number) - (this.gravity[i] as number) * dt;
      this.pos[i * 3] = (this.pos[i * 3] as number) + (this.vx[i] as number) * dt;
      this.pos[i * 3 + 1] = (this.pos[i * 3 + 1] as number) + (this.vy[i] as number) * dt;
      this.pos[i * 3 + 2] = (this.pos[i * 3 + 2] as number) + (this.vz[i] as number) * dt;
      this.size[i] = (this.size[i] as number) + (this.grow[i] as number) * dt;
      const t = left / (this.max[i] as number);
      const a = (this.alpha[i] as number) * Math.min(1, t * 1.8) * Math.min(1, (1 - t) * 8);
      this.col[i * 4] = (this.base[i * 3] as number) * a;
      this.col[i * 4 + 1] = (this.base[i * 3 + 1] as number) * a;
      this.col[i * 4 + 2] = (this.base[i * 3 + 2] as number) * a;
      this.col[i * 4 + 3] = this.glow[i] ? 0 : a;
    }
    for (let i = MAX + this.halos; i < N; i++) this.size[i] = 0;
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = true;
  }
}
