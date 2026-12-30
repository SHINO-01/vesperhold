/** Sky dome, rain, and the motes that hang in the air. All of it moves on the graphics card. */
import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending,
  Points, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { hash2 } from './Prng.ts';
import { U } from './Materials.ts';

const BOX = 26;

export class Sky {
  readonly dome: Mesh;
  readonly rain: Mesh;
  readonly motes: Points;
  readonly u = {
    uTime: U.time, uZenith: { value: new Color() }, uHorizon: { value: new Color() }, uSun: { value: new Vector3(0.4, 0.5, 0.3) }, uSunColor: { value: new Color() }, uCloud: { value: 0.8 },
  };
  readonly rainU = { uTime: U.time, uEye: { value: new Vector3() }, uRain: { value: 0.7 }, uColor: { value: new Color(0.6, 0.66, 0.72) }, uSlant: { value: 0.16 } };
  readonly moteU = { uTime: U.time, uEye: { value: new Vector3() }, uColor: { value: new Color(0.6, 0.6, 0.5) }, uRise: { value: 0.2 }, uAmount: { value: 0.5 }, uSize: { value: 1 } };

  constructor() {
    this.dome = new Mesh(new SphereGeometry(180, 32, 20), new ShaderMaterial({
      uniforms: this.u, side: BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }',
      fragmentShader: /* glsl */ `
varying vec3 vDir;
uniform float uTime; uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSun; uniform vec3 uSunColor; uniform float uCloud;
float h(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = 0.0, k = 0.5; for (int i = 0; i < 5; i++) { a += n(p) * k; p = p * 2.03 + 17.0; k *= 0.5; } return a; }
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uZenith, pow(up, 0.55));
  float s = max(dot(d, normalize(uSun)), 0.0);
  c += uSunColor * (pow(s, 380.0) * 2.2 + pow(s, 18.0) * 0.22 + pow(s, 4.0) * 0.08);
  vec2 q = d.xz / (up + 0.18);
  float cl = fbm(q * 1.3 + uTime * vec2(0.012, 0.006) + fbm(q * 2.1 - uTime * 0.004) * 0.7);
  float m = smoothstep(0.32, 0.72, cl) * uCloud * smoothstep(0.0, 0.22, up);
  vec3 lit = mix(uZenith * 0.75, uHorizon * 1.15 + uSunColor * 0.12, smoothstep(0.75, 0.4, cl));
  gl_FragColor = vec4(mix(c, lit, m), 1.0);
}`,
    }));
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;

    const count = 2600;
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) seed[i] = hash2(i, 3, 91);
    g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 4));
    g.instanceCount = count;
    this.rain = new Mesh(g, new ShaderMaterial({
      uniforms: this.rainU, transparent: true, depthWrite: false, blending: NormalBlending,
      vertexShader: /* glsl */ `
attribute vec4 aSeed; uniform float uTime; uniform vec3 uEye; uniform float uRain; uniform float uSlant; varying float vA; varying float vY;
void main() {
  float fall = 15.0 + aSeed.w * 5.0;
  vec3 p = aSeed.xyz * ${BOX}.0;
  p.y -= uTime * fall;
  p.x += uTime * fall * uSlant;
  p = mod(p - uEye, ${BOX}.0) - ${BOX / 2}.0 + uEye;
  float len = 0.34 + aSeed.w * 0.28;
  vec3 dir = normalize(vec3(-uSlant, 1.0, 0.0));
  vec3 side = normalize(cross(dir, uEye - p));
  float dist = distance(p, uEye);
  p += dir * len * position.y + side * position.x * (0.0035 + dist * 0.0006);
  vY = position.y;
  vA = step(aSeed.w * 0.999, uRain) * smoothstep(0.9, 2.5, dist) * (1.0 - smoothstep(8.0, 13.0, dist));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
      fragmentShader: 'uniform vec3 uColor; varying float vA; varying float vY; void main() { if (vA < 0.01) discard; gl_FragColor = vec4(uColor, vA * 0.3 * (1.0 - vY * 0.7)); }',
    }));
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 6;

    const nm = 420;
    const pg = new BufferGeometry();
    const ps = new Float32Array(nm * 3);
    for (let i = 0; i < ps.length; i++) ps[i] = hash2(i, 9, 17);
    pg.setAttribute('position', new BufferAttribute(ps, 3).setUsage(DynamicDrawUsage));
    this.motes = new Points(pg, new ShaderMaterial({
      uniforms: this.moteU, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: /* glsl */ `
uniform float uTime; uniform vec3 uEye; uniform float uRise; uniform float uSize; varying float vA;
void main() {
  vec3 p = position * 22.0;
  p.y += uTime * uRise * (0.5 + position.x);
  p.x += uTime * 0.35 + sin(uTime * 0.7 + position.y * 40.0) * 0.5;
  p.z += cos(uTime * 0.5 + position.x * 40.0) * 0.5;
  p = mod(p - uEye, 22.0) - 11.0 + uEye;
  vec4 v = viewMatrix * vec4(p, 1.0);
  float d = -v.z;
  vA = smoothstep(0.6, 2.0, d) * (1.0 - smoothstep(6.0, 11.0, d)) * (0.5 + 0.5 * sin(uTime * 1.3 + position.z * 60.0));
  gl_PointSize = clamp(uSize * (0.5 + position.y) * 26.0 / d, 1.0, 12.0);
  gl_Position = projectionMatrix * v;
}`,
      fragmentShader: 'uniform vec3 uColor; uniform float uAmount; varying float vA; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(uColor, smoothstep(1.0, 0.0, r) * vA * uAmount); }',
    }));
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 6;
  }
}
