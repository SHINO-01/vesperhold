/** The ground, chunk by chunk, blended from sixteen painted materials, and the water that lies on it. */
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, LinearFilter, Mesh, MeshStandardMaterial, NearestFilter, PlaneGeometry, RGBAFormat, RedFormat, UnsignedByteType,
} from 'three';
import { CHUNK, WORLD_H, WORLD_W, clamp } from '../game/constants.ts';
import { B } from '../game/terrain.ts';
import type { World } from '../game/World.ts';
import { U } from './Materials.ts';
import { BLEND_BIAS } from './ProceduralTextures.ts';
import { GH, GRID, GW, type Relief, WATER_Y } from './Relief.ts';
import type { SurfaceBank } from './SurfaceBank.ts';

const N = CHUNK * GRID;

const NOISE = /* glsl */ `
float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
`;

export class Ground {
  readonly material: MeshStandardMaterial;
  readonly water: Mesh;
  readonly rain = { value: 0 };
  readonly sky = { value: new Color() };
  private readonly relief: Relief;
  private readonly index: BufferAttribute;

  constructor(world: World, relief: Relief, bank: SurfaceBank) {
    this.relief = relief;
    const tiles = new DataTexture(relief.paint, WORLD_W, WORLD_H, RedFormat, UnsignedByteType);
    tiles.minFilter = tiles.magFilter = NearestFilter;
    tiles.needsUpdate = true;
    const size = 1 / 6;

    this.material = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
    this.material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uTiles: { value: tiles }, uAlbedo: { value: bank.ground.albedo }, uSurf: { value: bank.ground.surface }, uBias: { value: BLEND_BIAS }, uWet: U.wet,
      });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWorld;
uniform sampler2D uTiles;
uniform sampler2DArray uAlbedo;
uniform sampler2DArray uSurf;
uniform float uBias[16];
uniform float uWet;
${NOISE}
int tileAt(ivec2 p) { return int(texelFetch(uTiles, clamp(p, ivec2(0), ivec2(${WORLD_W - 1}, ${WORLD_H - 1})), 0).r * 255.0 + 0.5); }`)
        .replace('#include <color_fragment>', /* glsl */ `
vec2 st = vWorld.xz * ${size.toFixed(6)};
vec2 dx = dFdx(st), dy = dFdy(st);
vec2 warp = vec2(vn(vWorld.xz * 1.7), vn(vWorld.xz * 1.7 + 31.7)) + 0.4 * vec2(vn(vWorld.xz * 5.1), vn(vWorld.xz * 5.1 + 11.0));
vec2 p = vWorld.xz - 0.5 + (warp - 0.7) * 0.8;
ivec2 ip = ivec2(floor(p));
vec2 f = smoothstep(0.1, 0.9, fract(p));
ivec4 id = ivec4(tileAt(ip), tileAt(ip + ivec2(1, 0)), tileAt(ip + ivec2(0, 1)), tileAt(ip + ivec2(1, 1)));
vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
vec4 alb; vec4 srf;
if (id.x == id.y && id.x == id.z && id.x == id.w) {
  alb = textureGrad(uAlbedo, vec3(st, float(id.x)), dx, dy);
  srf = textureGrad(uSurf, vec3(st, float(id.x)), dx, dy);
} else {
  vec4 a0 = textureGrad(uAlbedo, vec3(st, float(id.x)), dx, dy);
  vec4 a1 = textureGrad(uAlbedo, vec3(st, float(id.y)), dx, dy);
  vec4 a2 = textureGrad(uAlbedo, vec3(st, float(id.z)), dx, dy);
  vec4 a3 = textureGrad(uAlbedo, vec3(st, float(id.w)), dx, dy);
  // Corners that share a material pool their weight, so the taller surface wins cleanly.
  vec4 sum = vec4(
    w.x + (id.y == id.x ? w.y : 0.0) + (id.z == id.x ? w.z : 0.0) + (id.w == id.x ? w.w : 0.0),
    w.y + (id.x == id.y ? w.x : 0.0) + (id.z == id.y ? w.z : 0.0) + (id.w == id.y ? w.w : 0.0),
    w.z + (id.x == id.z ? w.x : 0.0) + (id.y == id.z ? w.y : 0.0) + (id.w == id.z ? w.w : 0.0),
    w.w + (id.x == id.w ? w.x : 0.0) + (id.y == id.w ? w.y : 0.0) + (id.z == id.w ? w.z : 0.0));
  vec4 hh = sum * 1.6 + vec4(a0.a + uBias[id.x], a1.a + uBias[id.y], a2.a + uBias[id.z], a3.a + uBias[id.w]) * 0.7;
  float top = max(max(hh.x, hh.y), max(hh.z, hh.w)) - 0.22;
  vec4 k = max(hh - top, 0.0) * step(0.0001, w);
  k /= max(k.x + k.y + k.z + k.w, 1e-4);
  alb = a0 * k.x + a1 * k.y + a2 * k.z + a3 * k.w;
  srf = textureGrad(uSurf, vec3(st, float(id.x)), dx, dy) * k.x + textureGrad(uSurf, vec3(st, float(id.y)), dx, dy) * k.y
      + textureGrad(uSurf, vec3(st, float(id.z)), dx, dy) * k.z + textureGrad(uSurf, vec3(st, float(id.w)), dx, dy) * k.w;
}
float broad = vn(vWorld.xz * 0.16) * 0.6 + vn(vWorld.xz * 0.47 + 9.0) * 0.4;
float shore = 1.0 - smoothstep(-0.05, 0.3, vWorld.y);
float puddle = smoothstep(0.62, 0.8, vn(vWorld.xz * 0.55 + 4.0)) * uWet * smoothstep(0.75, 0.3, alb.a);
diffuseColor.rgb = alb.rgb * (0.82 + broad * 0.42) * (1.0 - shore * 0.38) * (1.0 - puddle * 0.35);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(srf.b, 0.12, max(puddle, shore * 0.55)) * (1.0 - uWet * 0.18);')
        .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + mat3(viewMatrix) * vec3(srf.r - 0.5, 0.0, srf.g - 0.5) * 2.0 * (1.0 - puddle));')
        .replace('#include <emissivemap_fragment>', 'if (id.x == 15) totalEmissiveRadiance += vec3(0.42, 0.24, 0.9) * smoothstep(0.02, 0.12, alb.b - alb.g) * 0.8;');
    };

    const tint = new Uint8Array(WORLD_W * WORLD_H * 4);
    const hue: Record<number, readonly [number, number, number]> = {
      [B.GILDED]: [46, 62, 62], [B.SALT]: [44, 40, 38], [B.BLACKBOUGH]: [34, 40, 28], [B.CINDER]: [26, 20, 22], [B.SUNKEN]: [38, 52, 48],
    };
    for (let i = 0; i < WORLD_W * WORLD_H; i++) tint.set([...(hue[world.biome[i] as number] ?? [40, 50, 48]), 255], i * 4);
    const tints = new DataTexture(tint, WORLD_W, WORLD_H, RGBAFormat);
    tints.minFilter = tints.magFilter = LinearFilter;
    tints.needsUpdate = true;

    const wm = new MeshStandardMaterial({ transparent: true, roughness: 0.08, metalness: 0, depthWrite: false });
    wm.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uHeight: { value: relief.bedTexture }, uTint: { value: tints }, uSurf: { value: bank.ground.surface }, uTime: U.time, uRain: this.rain, uSky: this.sky });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorld = (modelMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWorld;
uniform sampler2D uHeight;
uniform sampler2D uTint;
uniform sampler2DArray uSurf;
uniform float uTime;
uniform float uRain;
uniform vec3 uSky;
${NOISE}
/** Rings left by raindrops: one drop per cell, reborn at a new spot each cycle. */
vec2 drops(vec2 p, float t) {
  vec2 c = floor(p);
  float r0 = h21(c);
  float age = fract(t + r0);
  float seed = floor(t + r0);
  vec2 at = vec2(h21(c + seed * 7.1), h21(c + seed * 3.7 + 5.0)) * 0.6 + 0.2;
  vec2 d = fract(p) - at;
  float l = length(d);
  float ring = sin((l - age * 0.42) * 60.0) * smoothstep(0.07, 0.0, abs(l - age * 0.42)) * (1.0 - age);
  return d / max(l, 0.001) * ring;
}`)
        .replace('#include <color_fragment>', /* glsl */ `
vec2 huv = (vWorld.xz * ${GRID.toFixed(1)} + 0.5) / vec2(${GW}.0, ${GH}.0);
float bed = texture2D(uHeight, huv).r;
vec2 ob = step(vec2(0.0), vWorld.xz) * step(vWorld.xz, vec2(${WORLD_W}.0, ${WORLD_H}.0));
float depth = mix(2.0, ${WATER_Y.toFixed(1)} - bed, ob.x * ob.y);
if (depth <= 0.0) discard;
vec3 tone = texture2D(uTint, vWorld.xz / vec2(${WORLD_W}.0, ${WORLD_H}.0)).rgb;
tone *= tone;
float lap = 1.0 - smoothstep(0.0, 0.1, depth + (vn(vWorld.xz * 3.0 + uTime * 0.3) - 0.5) * 0.06);
diffuseColor.rgb = tone + lap * 0.06;
diffuseColor.a = clamp(smoothstep(0.0, 0.7, depth) * 0.6 + 0.34, 0.0, 0.95) * smoothstep(0.0, 0.03, depth);`)
        .replace('#include <normal_fragment_maps>', /* glsl */ `
vec2 n1 = texture(uSurf, vec3(vWorld.xz * 0.21 + uTime * vec2(0.011, 0.017), 0.0)).rg - 0.5;
vec2 n2 = texture(uSurf, vec3(vWorld.zx * 0.13 - uTime * vec2(0.013, 0.008), 0.0)).rg - 0.5;
vec2 rip = n1 * 0.9 + n2 * 0.9;
float near = 1.0 - smoothstep(10.0, 30.0, length(vViewPosition));
if (uRain > 0.05 && near > 0.0) rip += (drops(vWorld.xz * 1.6, uTime * 0.9) + drops(vWorld.xz * 2.3 + 17.0, uTime * 1.1)) * 0.35 * uRain * near;
normal = normalize(mat3(viewMatrix) * vec3(rip.x, 1.0, rip.y));`)
        .replace('#include <opaque_fragment>', /* glsl */ `
float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 4.0);
outgoingLight = mix(outgoingLight, uSky, fres * 0.75);
diffuseColor.a = clamp(diffuseColor.a + fres * 0.3 * smoothstep(0.0, 0.08, depth), 0.0, 1.0);
#include <opaque_fragment>`);
    };
    const plane = new PlaneGeometry(420, 420);
    plane.rotateX(-Math.PI / 2);
    this.water = new Mesh(plane, wm);
    this.water.position.y = WATER_Y;
    this.water.frustumCulled = false;
    this.water.renderOrder = 1;

    const idx = new Uint16Array(N * N * 6);
    let k = 0;
    const v = N + 1;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = j * v + i;
        idx[k++] = a;
        idx[k++] = a + v;
        idx[k++] = a + 1;
        idx[k++] = a + 1;
        idx[k++] = a + v;
        idx[k++] = a + v + 1;
      }
    }
    this.index = new BufferAttribute(idx, 1);
  }

  /** Mesh for one chunk. Edge vertices are shared by value with the neighbours, so there are no seams. */
  chunk(cx: number, cy: number): Mesh {
    const h = this.relief.bed;
    const v = N + 1;
    const pos = new Float32Array(v * v * 3);
    const nor = new Float32Array(v * v * 3);
    const at = (i: number, j: number): number => h[clamp(j, 0, GH - 1) * GW + clamp(i, 0, GW - 1)] as number;
    let k = 0;
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const gi = cx * N + i;
        const gj = cy * N + j;
        pos[k] = gi / GRID;
        pos[k + 1] = at(gi, gj);
        pos[k + 2] = gj / GRID;
        const nx = at(gi - 1, gj) - at(gi + 1, gj);
        const nz = at(gi, gj - 1) - at(gi, gj + 1);
        const l = 1 / Math.sqrt(nx * nx + nz * nz + 1);
        nor[k] = nx * l;
        nor[k + 1] = l;
        nor[k + 2] = nz * l;
        k += 3;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    const m = new Mesh(g, this.material);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    return m;
  }
}
