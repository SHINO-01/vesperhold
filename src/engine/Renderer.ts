/** The picture: streams the world in around the traveller, lights it, and draws it. */
import {
  Color, DataUtils, DirectionalLight, FogExp2, HalfFloatType, HemisphereLight, InstancedMesh, Matrix4, type Mesh, type MeshDepthMaterial, NoToneMapping, type Object3D, PCFShadowMap, PMREMGenerator, PerspectiveCamera, PointLight, Quaternion, Scene, Vector3,
  WebGLRenderTarget, WebGLRenderer, type BufferGeometry,
} from 'three';
import { CHUNK, CHUNKS_X, CHUNKS_Y, WORLD_H, WORLD_W, clamp, lerp } from '../game/constants.ts';
import type { FloraNode, Prop, World } from '../game/World.ts';
import { footprint } from '../game/World.ts';
import { inset } from '../game/roads.ts';
import { B, F, T } from '../game/terrain.ts';
import { ChaseCamera } from './ChaseCamera.ts';
import { Decals } from './Decals.ts';
import { Ground } from './Ground.ts';
import { type ActorMaterial, U, leafDepth, solidMaterial } from './Materials.ts';
import { type Job, MicroBatcher } from './MicroBatcher.ts';
import { type Glow, SOLO, floraGeometry, grassGeometry, sceneryGeometry, sceneryGlow } from './models/scenery.ts';
import { Particles } from './Particles.ts';
import { PostProcess, RIFTS } from './PostProcess.ts';
import { DETAIL_COUNT } from './ProceduralTextures.ts';
import { hash2 } from './Prng.ts';
import { Relief } from './Relief.ts';
import { Sky } from './Sky.ts';
import { SurfaceBank } from './SurfaceBank.ts';

const LOAD = 66;
const DROP = 88;
const GRASS = 40;
const LAMPS = 9;
const LAMPS_LOW = 4;
const ASKS = 96;

interface Lamp extends Glow { wx: number; wy: number; wz: number; seed: number }
interface Plant { node: FloraNode; mesh: InstancedMesh; index: number; shown: boolean; at: Matrix4 }
/** Standing things of one shape, where they are, and how far they reach. */
interface Stand { mesh: InstancedMesh; spots: Float32Array; wide: number }
interface Chunk { ground: Mesh; parts: Object3D[]; stands: Stand[]; lamps: Lamp[]; plants: Plant[]; grass: InstancedMesh[] | null; timber: BufferGeometry | null; ready: boolean }

/** Air over each land: fog colour by day and by night, thickness, and what drifts in it. */
const AIR: Record<number, { day: number; night: number; thick: number; mote: number; rise: number; amount: number; size: number }> = {
  [B.GILDED]: { day: 0xb3ab97, night: 0x2a303a, thick: 0.017, mote: 0xcdb98a, rise: 0.1, amount: 0.3, size: 0.7 },
  [B.SALT]: { day: 0xb6b4ac, night: 0x2f343a, thick: 0.02, mote: 0xd8d4c6, rise: -0.05, amount: 0.35, size: 0.7 },
  [B.BLACKBOUGH]: { day: 0x7f8a7c, night: 0x1c2522, thick: 0.027, mote: 0xa8b484, rise: 0.06, amount: 0.4, size: 0.8 },
  [B.CINDER]: { day: 0x8f7f78, night: 0x2a2224, thick: 0.023, mote: 0xd0a184, rise: -0.45, amount: 0.75, size: 1.1 },
  [B.SUNKEN]: { day: 0x929c98, night: 0x222b2e, thick: 0.025, mote: 0xa9b8a4, rise: 0.05, amount: 0.3, size: 0.7 },
};
const WHITE = new Color(1, 1, 1);

export class Renderer {
  readonly gl: WebGLRenderer;
  readonly scene = new Scene();
  readonly bank: SurfaceBank;
  readonly relief: Relief;
  readonly eye: ChaseCamera;
  readonly particles = new Particles();
  readonly decals: Decals;
  private readonly veil: ActorMaterial;
  private readonly leafy: ActorMaterial;
  private readonly shade: MeshDepthMaterial;
  private readonly world: World;
  private readonly ground: Ground;
  private readonly sky = new Sky();
  private readonly post: PostProcess;
  private readonly stage: HTMLElement;
  private readonly batch = new MicroBatcher();
  private readonly chunks: (Chunk | null)[] = new Array<Chunk | null>(CHUNKS_X * CHUNKS_Y).fill(null);
  private readonly shapes = new Map<string, BufferGeometry>();
  private readonly sun = new DirectionalLight(0xffffff, 1);
  private readonly fill = new HemisphereLight(0xffffff, 0x444444, 1);
  private readonly lamps: PointLight[] = [];
  private readonly fog = new FogExp2(0x808080, 0.02);
  private pmrem: PMREMGenerator;
  private env: WebGLRenderTarget | null = null;
  private envKey = -1;
  private readonly envScene = new Scene();

  /** Requested lights this frame: x, h, y, radius, r, g, b, power. */
  private readonly asks = new Float32Array(ASKS * 8);
  private askN = 0;
  private readonly rank = new Float32Array(ASKS);
  private readonly picked = new Int16Array(LAMPS);
  private riftN = 0;

  /* What the game sets each frame */
  motion = true;
  low = false;
  judging = false;
  rainLevel = 0.7;
  /** Rain actually falling, after easing. */
  rain = 0.7;
  daylight = 0.5;
  dredge = 0.2;
  composure = 1;
  hurt = 0;
  eraTint: readonly [number, number, number] = [1, 1, 1];
  shake = 0;
  time = 0;
  onAutoLow: () => void = () => {};
  onChunk: (i: number, on: boolean) => void = () => {};
  private slow = 0;
  private scale = 1;
  private seenW = 0;
  private seenH = 0;
  private readonly air = { fog: new Color(0x707070), thick: 0.024, mote: new Color(), rise: 0, amount: 0.3, size: 1 };
  private readonly tmp = new Color();
  private readonly tmp2 = new Color();
  private readonly v = new Vector3();
  private first = true;

  constructor(stage: HTMLElement, world: World, low: boolean) {
    this.world = world;
    this.stage = stage;
    this.low = low;
    this.gl = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.gl.toneMapping = NoToneMapping;
    this.gl.shadowMap.enabled = !low;
    this.gl.shadowMap.type = PCFShadowMap;
    this.gl.info.autoReset = false;
    stage.replaceChildren(this.gl.domElement);
    this.bank = new SurfaceBank(low);
    this.relief = new Relief(world);
    this.eye = new ChaseCamera(world, this.relief);
    this.ground = new Ground(world, this.relief, this.bank);
    this.decals = new Decals(this.relief);
    this.leafy = solidMaterial(this.bank, { leafy: true });
    this.veil = solidMaterial(this.bank, { clear: true });
    this.shade = leafDepth(this.bank);
    this.post = new PostProcess(low);
    this.pmrem = new PMREMGenerator(this.gl);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.radius = 2.5;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -24;
    sc.right = sc.top = 24;
    sc.near = 1;
    sc.far = 90;
    this.scene.fog = this.fog;
    this.scene.add(this.sky.dome, this.sky.rain, this.sky.motes, this.ground.water, this.decals.mesh, this.particles.points, this.sun, this.sun.target, this.fill);
    this.setLamps(low ? LAMPS_LOW : LAMPS);
    const dome = this.sky.dome.clone();
    this.envScene.add(dome);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private setLamps(n: number): void {
    while (this.lamps.length > n) this.lamps.pop()?.removeFromParent();
    while (this.lamps.length < n) {
      const l = new PointLight(0xffffff, 0, 8, 1.7);
      this.lamps.push(l);
      this.scene.add(l);
    }
  }
  setLow(low: boolean): void {
    if (low === this.low) return;
    this.low = low;
    this.gl.shadowMap.enabled = !low;
    this.sun.castShadow = !low;
    this.setLamps(low ? LAMPS_LOW : LAMPS);
    this.post.low = low;
    this.scale = 1;
    this.slow = 0;
    this.resize();
  }
  private resize(): void {
    const w = Math.max(1, this.stage.clientWidth);
    const h = Math.max(1, this.stage.clientHeight);
    this.seenW = w;
    this.seenH = h;
    const px = Math.min(window.devicePixelRatio || 1, this.low ? 1 : 1.75) * this.scale;
    this.gl.setPixelRatio(px);
    this.gl.setSize(w, h);
    this.post.size(Math.round(w * px), Math.round(h * px));
    this.eye.cam.aspect = w / h;
    // Hold a comfortable width of view on tall phone screens.
    this.eye.cam.fov = w / h < 0.8 ? 64 : 52;
    // Lift the picture a little so the traveller stands clear of the belt at the bottom.
    this.eye.cam.setViewOffset(w, h, 0, h * 0.075, w, h);
    this.eye.cam.updateProjectionMatrix();
    this.particles.scale.value = (h * px) / (2 * Math.tan((this.eye.cam.fov * Math.PI) / 360));
  }

  /* ---------------------------------------------------------------- streaming */

  private shape(key: string, make: () => BufferGeometry): BufferGeometry {
    let g = this.shapes.get(key);
    if (!g) {
      g = make();
      this.shapes.set(key, g);
    }
    return g;
  }
  private gap(i: number, x: number, y: number): number {
    const x0 = (i % CHUNKS_X) * CHUNK;
    const y0 = ((i / CHUNKS_X) | 0) * CHUNK;
    return Math.hypot(Math.max(x0 - x, 0, x - x0 - CHUNK), Math.max(y0 - y, 0, y - y0 - CHUNK));
  }
  private stream(x: number, y: number): void {
    for (let i = 0; i < this.chunks.length; i++) {
      const d = this.gap(i, x, y);
      const c = this.chunks[i];
      if (!c && d < LOAD) this.open(i, d);
      else if (c && d > DROP) this.close(i);
      if (!c?.ready) continue;
      const near = d < (this.low ? 16 : GRASS);
      if (near && !c.grass) {
        c.grass = [];
        void this.batch.add(this.plantGrass(i, c), -d);
      }
      if (c.grass) for (const g of c.grass) g.visible = near;
    }
  }
  private open(i: number, d: number): Promise<void> {
    const cx = i % CHUNKS_X;
    const cy = (i / CHUNKS_X) | 0;
    for (const id of new Set(this.tiles(cx, cy))) void this.bank.want(0, id);
    const c: Chunk = { ground: this.ground.chunk(cx, cy), parts: [], stands: [], lamps: [], plants: [], grass: null, timber: null, ready: false };
    this.chunks[i] = c;
    this.scene.add(c.ground);
    return this.batch.add(this.furnish(i, c), -d);
  }
  private *tiles(cx: number, cy: number): Generator<number> {
    for (let y = cy * CHUNK; y < (cy + 1) * CHUNK; y++) for (let x = cx * CHUNK; x < (cx + 1) * CHUNK; x++) yield this.relief.paint[y * WORLD_W + x] as number;
  }

  private *furnish(i: number, c: Chunk): Job {
    const groups = new Map<string, { geo: BufferGeometry; at: Matrix4[] }>();
    const put = (key: string, geo: BufferGeometry, m: Matrix4): number => {
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { geo, at: [] }));
      return g.at.push(m) - 1;
    };
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    let work = 0;
    for (const p of this.world.props[i] ?? []) {
      const { key, m } = this.stand(p, q, up);
      const had = this.shapes.has(key);
      put(key, this.shape(key, () => sceneryGeometry(p.kind, p.variant, p.biome)), m);
      const glow = sceneryGlow(p.kind, p.variant);
      if (glow) {
        this.v.set(glow.x, glow.h, glow.y).applyMatrix4(m);
        c.lamps.push({ ...glow, wx: this.v.x, wy: this.v.y, wz: this.v.z, seed: hash2(p.x * 9, p.y * 9, 5) * 9 });
      }
      if (!had || ++work % 24 === 0) yield;
    }
    const nodes: { node: FloraNode; key: string; index: number; at: Matrix4 }[] = [];
    for (const node of this.world.flora[i] ?? []) {
      const key = `flora:${node.kind}:${node.id % 3}`;
      const s = 0.9 + hash2(node.id, 4, 2) * 0.35;
      const at = new Matrix4().compose(new Vector3(node.x, Math.max(-0.12, this.foot(node.x, node.y)), node.y), q.setFromAxisAngle(up, hash2(node.id, 1, 2) * 6.28).clone(), new Vector3(s, s, s));
      const had = this.shapes.has(key);
      nodes.push({ node, key, index: put(key, this.shape(key, () => floraGeometry(node.kind, node.id % 3)), at), at });
      if (!had) yield;
    }
    const timber = this.relief.walks.geometry(i);
    if (timber) {
      c.timber = timber;
      put(`walk:${i}`, timber, new Matrix4());
      yield;
    }
    const made = new Map<string, InstancedMesh>();
    for (const [key, g] of groups) {
      const mesh = new InstancedMesh(g.geo, this.leafy, g.at.length);
      g.at.forEach((m, k) => mesh.setMatrixAt(k, m));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.customDepthMaterial = this.shade;
      mesh.computeBoundingSphere();
      g.geo.computeBoundingSphere();
      const spots = new Float32Array(g.at.length * 2);
      g.at.forEach((m, k) => spots.set([m.elements[12] as number, m.elements[14] as number], k * 2));
      c.stands.push({ mesh, spots, wide: Math.min(6, (g.geo.boundingSphere?.radius ?? 1) * 1.2) });
      made.set(key, mesh);
      c.parts.push(mesh);
      if (this.chunks[i] === c) this.scene.add(mesh);
      yield;
    }
    for (const n of nodes) c.plants.push({ node: n.node, mesh: made.get(n.key) as InstancedMesh, index: n.index, shown: true, at: n.at });
    if (this.chunks[i] !== c) {
      for (const m of c.parts) (m as InstancedMesh).dispose();
      timber?.dispose();
      return;
    }
    c.ready = true;
    this.onChunk(i, true);
  }

  /** Things built on a walk stand on its boards; what grows beside it is rooted in the mud. */
  private foot(x: number, y: number): number {
    return this.world.terrainAt(x, y) === T.PLANK ? this.relief.at(x, y) : this.relief.ground(x, y);
  }
  /** Where and which way a prop stands. Built things keep to the grid; living things face anywhere. */
  private stand(p: Prop, q: Quaternion, up: Vector3): { key: string; m: Matrix4 } {
    const f = footprint(p.kind, p.x, p.y);
    const wild = SOLO.has(p.kind);
    const r = hash2(Math.floor(p.x * 13), Math.floor(p.y * 13), 71);
    const yaw = wild ? r * Math.PI * 2 : p.flip ? Math.PI * 0.04 : 0;
    const s = wild ? 0.84 + hash2(Math.floor(p.x * 7), Math.floor(p.y * 7), 19) * 0.42 : 1;
    const x = f.w > 0 ? f.x : p.x;
    const y = f.w > 0 ? f.y : p.y;
    const m = new Matrix4().compose(new Vector3(x, this.foot(x, y), y), q.setFromAxisAngle(up, yaw), new Vector3(s, s * (wild ? 0.92 + r * 0.2 : 1), s));
    return { key: `${p.kind}:${p.variant}:${p.biome}`, m };
  }

  /** Blades by the thousand on ground that would grow them. */
  private *plantGrass(i: number, c: Chunk): Job {
    const cx = (i % CHUNKS_X) * CHUNK;
    const cy = ((i / CHUNKS_X) | 0) * CHUNK;
    const kinds: Matrix4[][] = [[], [], []];
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    // Boards laid here. Nothing grows through them.
    const boards = this.world.decks.flat().filter((b) => b.corners.some((p) => p.x > cx - 8 && p.x < cx + CHUNK + 8 && p.y > cy - 8 && p.y < cy + CHUNK + 8));
    for (let y = cy; y < cy + CHUNK; y++) {
      for (let x = cx; x < cx + CHUNK; x++) {
        const f = this.world.flagsAt(x, y);
        const t = this.world.terrainAt(x, y);
        const b = this.world.biomeAt(x, y);
        let n = t === T.OCHRE ? 9 : t === T.MOSS ? 6 : t === T.PEAT ? 2.4 : t === T.MUD ? 1.8 : t === T.ROAD ? 0.7 : t === T.COBBLE || t === T.LIMESTONE ? 0.4 : 0;
        if (b === B.CINDER) n = 0;
        if (f & F.PROP) n *= 0.5;
        const kind = t === T.OCHRE ? 0 : b === B.BLACKBOUGH ? 2 : 1;
        for (let k = 0; k < n; k++) {
          if (n - k < 1 && hash2(x, y, 300 + k) > n - k) break;
          const px = x + hash2(x, y, 310 + k);
          const py = y + hash2(x, y, 330 + k);
          const h = this.relief.ground(px, py);
          if (h < 0.05 || boards.some((d) => inset(d, px, py) > -0.12)) continue;
          const s = 0.6 + hash2(x, y, 350 + k) * 0.7;
          (kinds[kind] as Matrix4[]).push(new Matrix4().compose(new Vector3(px, h - 0.05, py), q.setFromAxisAngle(up, hash2(x, y, 370 + k) * 6.28), new Vector3(s, s * (0.75 + hash2(x, y, 390 + k) * 0.6), s)));
        }
      }
      if ((y & 3) === 3) yield;
    }
    for (let k = 0; k < 3; k++) {
      const at = kinds[k] as Matrix4[];
      if (at.length === 0) continue;
      const mesh = new InstancedMesh(this.shape(`grass:${k}`, () => grassGeometry(k)), this.leafy, at.length);
      for (let j = 0; j < at.length; j++) mesh.setMatrixAt(j, at[j] as Matrix4);
      mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      yield;
      if (this.chunks[i] !== c) return;
      c.grass?.push(mesh);
      c.parts.push(mesh);
      this.scene.add(mesh);
    }
  }

  private close(i: number): void {
    const c = this.chunks[i];
    if (!c) return;
    this.onChunk(i, false);
    c.ground.removeFromParent();
    c.ground.geometry.dispose();
    c.timber?.dispose();
    for (const p of c.parts) {
      p.removeFromParent();
      (p as InstancedMesh).dispose();
    }
    this.chunks[i] = null;
  }
  isLoaded(i: number): boolean {
    return this.chunks[i]?.ready === true;
  }
  /** Only scenery that may stand between the eye and the traveller is drawn see-through. */
  private part(): void {
    const e = this.eye.cam.position;
    const hx = U.hero.value.x;
    const hz = U.hero.value.z;
    const dx = hx - e.x;
    const dz = hz - e.z;
    const len = Math.max(dx * dx + dz * dz, 1e-4);
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      if (!c?.ready) continue;
      const near = this.gap(i, hx, hz) < 16;
      for (const s of c.stands) {
        let hit = false;
        if (near) {
          for (let k = 0; k < s.spots.length && !hit; k += 2) {
            const px = (s.spots[k] as number) - e.x;
            const pz = (s.spots[k + 1] as number) - e.z;
            const t = Math.min(1, Math.max(0, (px * dx + pz * dz) / len));
            hit = Math.hypot(px - dx * t, pz - dz * t) < s.wide + 1.1;
          }
        }
        s.mesh.material = hit ? this.veil : this.leafy;
      }
    }
  }
  /** Hides plants that have been cut and shows those that grew back. */
  tendPlants(gone: (id: number) => boolean): void {
    for (const c of this.chunks) {
      if (!c) continue;
      for (const p of c.plants) {
        const show = !gone(p.node.id);
        if (show === p.shown) continue;
        p.shown = show;
        if (show) p.mesh.setMatrixAt(p.index, p.at);
        else p.mesh.setMatrixAt(p.index, NOWHERE);
        p.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
  eachPlant(run: (n: FloraNode) => void): void {
    for (const c of this.chunks) if (c) for (const p of c.plants) if (p.shown) run(p.node);
  }

  async preload(x: number, y: number, onProgress: (k: number) => void): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (let id = 0; id < DETAIL_COUNT; id++) jobs.push(this.bank.want(1, id));
    for (let i = 0; i < this.chunks.length; i++) {
      const d = this.gap(i, x, y);
      if (d > (this.low ? 34 : LOAD) || this.chunks[i]) continue;
      const cx = i % CHUNKS_X;
      const cy = (i / CHUNKS_X) | 0;
      if (d < 40) for (const id of new Set(this.tiles(cx, cy))) jobs.push(this.bank.want(0, id));
      jobs.push(this.open(i, d));
    }
    let done = 0;
    for (const j of jobs) void j.then(() => onProgress(++done / (jobs.length + 1)));
    let open = true;
    const all = Promise.all(jobs).then(() => (open = false));
    while (open) {
      this.batch.pump(14);
      await new Promise((r) => setTimeout(r, 0));
    }
    await all;
    this.stream(x, y);
    while (this.batch.pending > 0) {
      this.batch.pump(14);
      await new Promise((r) => setTimeout(r, 0));
    }
    this.eye.snap();
    this.grade(1, x, y);
    this.eye.update(0, x, this.relief.at(x, y), y, 0, 0);
    await this.gl.compileAsync(this.scene, this.eye.cam);
    const one = this.chunks.find((c) => c && c.stands.length > 0)?.stands[0];
    if (one) {
      one.mesh.material = this.veil;
      await this.gl.compileAsync(this.scene, this.eye.cam);
    }
    onProgress(1);
  }

  /* ---------------------------------------------------------------- queries */

  /** Where a screen point meets the ground. Points on the sky land far out in that direction. */
  toWorld(px: number, py: number, out: { x: number; y: number }): void {
    const c = this.eye.cam;
    this.v.set((px / this.seenW) * 2 - 1, 1 - (py / this.seenH) * 2, 0.5).unproject(c).sub(c.position).normalize();
    for (let d = 0.5; d < 70; d += 0.2 + d * 0.012) {
      out.x = c.position.x + this.v.x * d;
      out.y = c.position.z + this.v.z * d;
      if (c.position.y + this.v.y * d <= Math.max(0, this.relief.at(out.x, out.y))) return;
    }
  }
  /** Projects to page pixels. False when behind the camera or off the screen. */
  project(x: number, h: number, y: number, out: { x: number; y: number; d: number }): boolean {
    const c = this.eye.cam;
    this.v.set(x, h, y);
    out.d = this.v.distanceTo(c.position);
    this.v.applyMatrix4(c.matrixWorldInverse);
    if (this.v.z > -0.2) return false;
    this.v.applyMatrix4(c.projectionMatrix);
    out.x = (this.v.x * 0.5 + 0.5) * this.seenW;
    out.y = (0.5 - this.v.y * 0.5) * this.seenH;
    return Math.abs(this.v.x) < 1.15 && Math.abs(this.v.y) < 1.15;
  }
  onScreen(x: number, y: number, pad = 2): boolean {
    const c = this.eye.cam;
    const dx = x - c.position.x;
    const dy = y - c.position.z;
    const l = Math.hypot(dx, dy);
    if (l > 58) return false;
    const e = c.matrixWorld.elements;
    return l < pad + 2 || (dx * -(e[8] as number) + dy * -(e[10] as number)) / l > 0.25 - pad / l;
  }

  /* ---------------------------------------------------------------- light */

  beginLights(): void {
    this.askN = 0;
    this.riftN = 0;
    this.particles.beginHalos();
    this.decals.begin();
  }
  /** `h` is height above sea level. `halo` is the size of the soft glow in the air. */
  addLight(x: number, y: number, h: number, radius: number, color: number, power: number, halo = 0): void {
    this.tmp.setHex(color);
    if (halo > 0) this.particles.halo(x, h, y, halo, this.tmp.r * power * 0.34, this.tmp.g * power * 0.34, this.tmp.b * power * 0.34);
    if (this.askN >= ASKS) return;
    const i = this.askN++ * 8;
    const a = this.asks;
    a[i] = x;
    a[i + 1] = h;
    a[i + 2] = y;
    a[i + 3] = radius;
    a[i + 4] = this.tmp.r;
    a[i + 5] = this.tmp.g;
    a[i + 6] = this.tmp.b;
    a[i + 7] = power;
  }
  addRift(x: number, y: number, h: number, size: number, strength: number): void {
    if (this.riftN >= RIFTS || !this.motion) return;
    const e = this.eye.cam;
    this.v.set(x, h, y).applyMatrix4(e.matrixWorldInverse);
    const z = -this.v.z;
    if (z < 1 || z > 45) return;
    this.v.applyMatrix4(e.projectionMatrix);
    this.post.u.uRift.value[this.riftN++]?.set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5, (size / z) * 0.9, strength);
  }
  private assign(px: number, py: number): void {
    for (const c of this.chunks) {
      if (!c) continue;
      for (const l of c.lamps) {
        const d = Math.hypot(l.wx - px, l.wz - py);
        if (d > 48) continue;
        const f = this.motion ? 1 + l.flicker * (Math.sin(this.time * 11 + l.seed) * 0.5 + Math.sin(this.time * 23.7 + l.seed * 3) * 0.3 + Math.sin(this.time * 5.1 + l.seed) * 0.4) : 1;
        this.addLight(l.wx, l.wz, l.wy, l.r, l.color, l.power * f, l.halo);
        if (l.fire > 0 && this.motion && d < 34 && Math.random() < 0.5) {
          const s = l.fire;
          this.particles.emit(l.wx + (Math.random() - 0.5) * 0.3 * s, l.wy - 0.12 * s, l.wz + (Math.random() - 0.5) * 0.3 * s, (Math.random() - 0.5) * 0.12, (0.8 + Math.random() * 0.7) * s, (Math.random() - 0.5) * 0.12, -0.4, 0.38 + Math.random() * 0.3, 0.34 * s, Math.random() < 0.5 ? 0xff8a34 : 0xffb050, 0.55, true, -0.4 * s);
          if (Math.random() < 0.16) this.particles.emit(l.wx, l.wy + 0.1, l.wz, (Math.random() - 0.5) * 0.7, 1.4 + Math.random(), (Math.random() - 0.5) * 0.7, 0.4, 1.3, 0.03, 0xffb468, 1, true);
          if (Math.random() < 0.1) this.particles.emit(l.wx, l.wy + 0.5 * s, l.wz, 0.2, 0.7, 0.1, -0.05, 2.6, 0.4 * s, 0x3a3733, 0.16, false, 0.5);
        }
      }
    }
    const a = this.asks;
    for (let i = 0; i < this.askN; i++) {
      const d = Math.hypot((a[i * 8] as number) - px, (a[i * 8 + 2] as number) - py);
      this.rank[i] = ((a[i * 8 + 7] as number) * (a[i * 8 + 3] as number)) / (3 + d);
    }
    for (let k = 0; k < this.lamps.length; k++) {
      let best = -1;
      let top = 0;
      for (let i = 0; i < this.askN; i++) {
        if ((this.rank[i] as number) > top) {
          top = this.rank[i] as number;
          best = i;
        }
      }
      this.picked[k] = best;
      const l = this.lamps[k] as PointLight;
      if (best < 0) {
        l.intensity = 0;
        continue;
      }
      this.rank[best] = -1;
      const i = best * 8;
      l.position.set(a[i] as number, a[i + 1] as number, a[i + 2] as number);
      l.color.setRGB(a[i + 4] as number, a[i + 5] as number, a[i + 6] as number);
      const r = a[i + 3] as number;
      const d = Math.hypot((a[i] as number) - px, (a[i + 2] as number) - py);
      l.distance = r * 2.1;
      l.intensity = (a[i + 7] as number) * r * 1.9 * clamp((46 - d) / 14, 0, 1);
    }
  }

  /** Eases sky, fog and key light toward the land, the hour and the state of the Dredge. */
  private grade(k: number, x: number, y: number): void {
    const air = AIR[this.world.biomeAt(x, y)] ?? (AIR[B.SUNKEN] as (typeof AIR)[number]);
    const day = this.daylight;
    const g = this.air;
    this.tmp.setHex(air.night).lerp(this.tmp2.setHex(air.day), day ** 1.25);
    this.tmp.lerp(this.tmp2.setHex(0x3a3448), this.dredge * 0.45);
    g.fog.lerp(this.tmp, k);
    g.thick = lerp(g.thick, air.thick * (0.72 + this.rain * 0.3) + this.dredge * 0.034, k);
    g.mote.lerp(this.tmp.setHex(air.mote), k);
    g.rise = air.rise;
    g.amount = lerp(g.amount, air.amount, k);
    g.size = lerp(g.size, air.size, k);
    this.fog.color.copy(g.fog);
    this.fog.density = g.thick;
    const s = this.sky.u;
    s.uHorizon.value.copy(g.fog);
    s.uZenith.value.setHex(0x121a26).lerp(this.tmp.setHex(0x6d7b8a), day).lerp(this.tmp2.copy(g.fog), 0.35 + this.dredge * 0.3);
    s.uSunColor.value.setHex(0x7f93b4).lerp(this.tmp.setHex(0xffe2b8), day).multiplyScalar(0.35 + day * 0.7);
    s.uSun.value.set(0.55, lerp(0.75, 0.62, day), 0.42);
    this.sun.color.setHex(0x9db4d6).lerp(this.tmp.setHex(0xffe6c4), day);
    this.sun.intensity = lerp(1.15, 2.7, day) * (1 - this.dredge * 0.35) * (1 - this.rain * 0.22);
    this.fill.color.setHex(0x7d90aa).lerp(this.tmp.setHex(0xd2d8dc), day);
    this.fill.groundColor.setHex(0x2c2a28).lerp(this.tmp.setHex(0x6b6256), day);
    this.fill.intensity = lerp(0.62, 0.8, day);
    this.ground.sky.value.copy(s.uZenith.value).lerp(g.fog, 0.55);
    U.rimColor.value.copy(this.sun.color).lerp(WHITE, 0.25);
    this.scene.environmentIntensity = lerp(1.15, 0.85, day);
    const key = Math.round(day * 14) * 100 + this.world.biomeAt(x, y) * 10 + Math.round(this.dredge * 4);
    if (key !== this.envKey) {
      this.envKey = key;
      const old = this.env;
      this.env = this.pmrem.fromScene(this.envScene, 0.03, 1, 400);
      this.scene.environment = this.env.texture;
      old?.dispose();
    }
  }

  /* ---------------------------------------------------------------- frame */

  /** Draws one frame with the camera trailing the ground point (x, y). Lights must already be asked for. */
  render(dt: number, x: number, y: number, head = 1.52): void {
    if (this.stage.clientWidth !== this.seenW || this.stage.clientHeight !== this.seenH) this.resize();
    this.time += dt;
    this.judge(dt);
    this.stream(x, y);
    this.batch.pump(this.batch.pending > 0 ? 6 : 0);
    this.rain += (this.rainLevel - this.rain) * Math.min(1, dt * 0.4);
    this.shake = Math.max(0, this.shake - dt * 2.6);
    this.grade(this.first ? 1 : Math.min(1, dt * 0.9), x, y);
    this.first = false;
    this.assign(x, y);
    this.particles.update(dt);
    this.decals.end();

    U.time.value = this.motion ? this.time : 0;
    U.wind.value.set(this.motion ? 1 : 0, this.motion ? 0.6 : 0);
    U.wet.value = this.rain;
    const h = Math.max(0, this.relief.at(x, y));
    this.eye.update(dt, x, h, y, this.motion ? this.shake : 0, this.time, head);
    U.hero.value.set(x, h + 1.05, y);
    this.part();
    const cam = this.eye.cam;
    this.sky.rainU.uEye.value.copy(cam.position);
    this.sky.moteU.uEye.value.copy(cam.position);
    this.sky.rainU.uRain.value = this.motion ? this.rain : 0;
    this.sky.rainU.uColor.value.copy(this.air.fog).lerp(WHITE, 0.28);
    this.sky.rain.visible = this.motion && this.rain > 0.02;
    this.sky.motes.visible = this.motion;
    this.sky.moteU.uColor.value.copy(this.air.mote);
    this.sky.moteU.uRise.value = this.air.rise;
    this.sky.moteU.uAmount.value = this.air.amount * (0.35 + this.daylight * 0.5);
    this.sky.moteU.uSize.value = this.air.size;
    this.ground.rain.value = this.motion ? this.rain : 0;
    this.ground.water.position.set(x, 0, y);

    // Keep the shadow map on whole texels so edges do not crawl while walking.
    const step = 48 / 2048;
    const sx = Math.round(x / step) * step;
    const sy = Math.round(y / step) * step;
    this.sun.target.position.set(sx, h, sy);
    this.v.copy(this.sky.u.uSun.value).normalize().multiplyScalar(45);
    this.sun.position.set(sx + this.v.x, h + this.v.y, sy + this.v.z);

    const p = this.post.u;
    p.uTime.value = this.motion ? this.time : 0;
    p.uCalm.value = clamp(this.composure * 1.25, 0, 1);
    p.uHurt.value = this.hurt;
    p.uGrade.value.set(this.eraTint[0], this.eraTint[1], this.eraTint[2]);
    p.uExposure.value = lerp(1.32, 1.0, this.daylight);
    for (let i = this.riftN; i < RIFTS; i++) p.uRift.value[i]?.set(0, 0, 1, 0);
    this.gl.info.reset();
    this.post.render(this.gl, this.scene, cam);
  }

  /** Watches the frame rate. First softens resolution a little, then asks for simpler lighting. */
  private judge(dt: number): void {
    if (!this.judging || this.time < 6) return;
    this.slow = clamp(this.slow + (dt > 0.03 ? dt : -dt * 0.7), 0, 5);
    if (this.slow < 4) return;
    this.slow = 0;
    if (this.scale > 0.8) {
      this.scale = Math.max(0.75, this.scale - 0.13);
      this.resize();
    } else if (!this.low) this.onAutoLow();
  }

  /* ---------------------------------------------------------------- portraits */

  private booth: { scene: Scene; cam: PerspectiveCamera; rt: WebGLRenderTarget; px: Uint16Array } | null = null;

  /** Photographs one body on a plain ground and copies it to a page canvas. */
  portrait(body: Object3D, canvas: HTMLCanvasElement, w: number, h: number, look: { y: number; height: number; turn: number }): void {
    if (!this.booth || this.booth.rt.width !== w || this.booth.rt.height !== h) {
      this.booth?.rt.dispose();
      const scene = this.booth?.scene ?? new Scene();
      if (scene.children.length === 0) {
        const key = new DirectionalLight(0xffe0b8, 3.4);
        key.position.set(-1.6, 2.2, 2.4);
        const rim = new DirectionalLight(0x9db6d8, 3);
        rim.position.set(2, 1.8, -2);
        scene.add(key, rim, new HemisphereLight(0xb9c2cc, 0x4a4036, 1.5));
      }
      this.booth = { scene, cam: new PerspectiveCamera(24, w / h, 0.1, 30), rt: new WebGLRenderTarget(w, h, { samples: 4, type: HalfFloatType }), px: new Uint16Array(w * h * 4) };
    }
    const b = this.booth;
    b.scene.environment = this.scene.environment;
    b.cam.aspect = w / h;
    const d = look.height / (2 * Math.tan((24 * Math.PI) / 360));
    b.cam.position.set(Math.sin(look.turn) * d, look.y + 0.12, Math.cos(look.turn) * d);
    b.cam.lookAt(0, look.y, 0);
    b.cam.updateProjectionMatrix();
    b.scene.add(body);
    body.updateMatrixWorld(true);
    const wet = U.wet.value;
    U.wet.value = 0;
    this.gl.setRenderTarget(b.rt);
    this.gl.setClearColor(0x000000, 0);
    this.gl.clear();
    this.gl.render(b.scene, b.cam);
    this.gl.readRenderTargetPixels(b.rt, 0, 0, w, h, b.px);
    this.gl.setRenderTarget(null);
    U.wet.value = wet;
    b.scene.remove(body);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const g = canvas.getContext('2d');
    if (!g) return;
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = ((h - 1 - y) * w + x) * 4;
        const t = (y * w + x) * 4;
        const a = Math.min(1, DataUtils.fromHalfFloat(b.px[s + 3] as number));
        for (let k = 0; k < 3; k++) {
          // Linear light to display values along a filmic curve.
          const v = a > 0 ? (DataUtils.fromHalfFloat(b.px[s + k] as number) / a) * 0.8 : 0;
          img.data[t + k] = Math.pow(Math.min(1, (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14)), 1 / 2.2) * 255;
        }
        img.data[t + 3] = a * 255;
      }
    }
    g.putImageData(img, 0, 0);
  }

  get bounds(): { w: number; h: number } {
    return { w: WORLD_W, h: WORLD_H };
  }
}
const NOWHERE = new Matrix4().makeScale(0, 0, 0);
