/** Lens and grade: ambient occlusion, bloom, heat-haze round rifts, tone curve, vignette. */
import {
  DepthTexture, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, type PerspectiveCamera, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget, type WebGLRenderer,
} from 'three';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export const RIFTS = 3;

export class PostProcess {
  private scene: WebGLRenderTarget;
  private readonly ao: WebGLRenderTarget;
  private readonly aoB: WebGLRenderTarget;
  private readonly glowA: WebGLRenderTarget;
  private readonly glowB: WebGLRenderTarget;
  private readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly stage = new Scene();
  private readonly occlude: ShaderMaterial;
  private readonly smooth: ShaderMaterial;
  private readonly bright: ShaderMaterial;
  private readonly blur: ShaderMaterial;
  private readonly final: ShaderMaterial;
  private readonly edge: ShaderMaterial;
  private readonly flat: WebGLRenderTarget;
  low = false;

  readonly u = {
    tScene: { value: null as unknown }, tAo: { value: null as unknown }, tGlow: { value: null as unknown }, uAo: { value: 1 },
    uGrade: { value: new Vector3(1, 1, 1) }, uCalm: { value: 1 }, uHurt: { value: 0 }, uTime: { value: 0 }, uExposure: { value: 1 }, uAspect: { value: 1 },
    uRift: { value: Array.from({ length: RIFTS }, () => new Vector4()) },
  };

  constructor(low: boolean) {
    this.low = low;
    this.scene = this.make(4, 4);
    const half = { type: HalfFloatType, format: RGBAFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter } as const;
    this.ao = new WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.aoB = new WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.glowA = new WebGLRenderTarget(4, 4, half);
    this.glowB = new WebGLRenderTarget(4, 4, half);
    this.flat = new WebGLRenderTarget(4, 4, { depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
    const mat = (fragmentShader: string, uniforms: ShaderMaterial['uniforms']): ShaderMaterial => new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });

    this.occlude = mat(/* glsl */ `
varying vec2 vUv; uniform sampler2D tDepth; uniform vec2 uPx; uniform vec2 uLens; uniform float uNear; uniform float uFar;
float z(vec2 u) { float d = texture2D(tDepth, u).r; return uNear * uFar / (uFar - d * (uFar - uNear)); }
vec3 at(vec2 u) { float d = z(u); return vec3((u * 2.0 - 1.0) * uLens * d, -d); }
void main() {
  vec3 p = at(vUv);
  if (-p.z > 60.0) { gl_FragColor = vec4(1.0); return; }
  vec3 r = at(vUv + vec2(uPx.x, 0.0)) - p, l = p - at(vUv - vec2(uPx.x, 0.0));
  vec3 u = at(vUv + vec2(0.0, uPx.y)) - p, d = p - at(vUv - vec2(0.0, uPx.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float turn = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) * 6.2831;
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    float k = (float(i) + 0.5) / 12.0;
    float a = turn + float(i) * 2.39996;
    float reach = 0.55 * k + 0.04;
    vec3 q = at(vUv + vec2(cos(a), sin(a)) * reach / (uLens * -p.z) * 0.5);
    vec3 v = q - p;
    float dd = dot(v, v);
    sum += max(0.0, dot(v, n) - 0.012 * -p.z * 0.35) / (dd + 0.02) * smoothstep(0.8, 0.2, sqrt(dd));
  }
  float ao = clamp(1.0 - sum * 0.052, 0.0, 1.0);
  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(25.0, 60.0, -p.z)), 0.0, 0.0, 1.0);
}`, { tDepth: { value: null }, uPx: { value: new Vector2() }, uLens: { value: new Vector2() }, uNear: { value: 0.1 }, uFar: { value: 200 } });

    this.smooth = mat(/* glsl */ `
varying vec2 vUv; uniform sampler2D tAo; uniform sampler2D tDepth; uniform vec2 uStep; uniform float uNear; uniform float uFar;
float z(vec2 u) { float d = texture2D(tDepth, u).r; return uNear * uFar / (uFar - d * (uFar - uNear)); }
void main() {
  float c = z(vUv), s = 0.0, w = 0.0;
  for (int i = -4; i <= 4; i++) {
    vec2 u = vUv + uStep * float(i);
    float k = exp(-float(i * i) * 0.09) * exp(-abs(z(u) - c) * 5.0 / max(1.0, c * 0.2));
    s += texture2D(tAo, u).r * k; w += k;
  }
  gl_FragColor = vec4(s / w, 0.0, 0.0, 1.0);
}`, { tAo: { value: null }, tDepth: { value: null }, uStep: { value: new Vector2() }, uNear: { value: 0.1 }, uFar: { value: 200 } });

    this.bright = mat(/* glsl */ `
varying vec2 vUv; uniform sampler2D tScene; uniform vec2 uPx;
vec3 pick(vec2 u) { vec3 c = min(texture2D(tScene, u).rgb, vec3(12.0)); float l = max(c.r, max(c.g, c.b)); return c * max(l - 0.85, 0.0) / max(l, 1e-4); }
void main() { gl_FragColor = vec4((pick(vUv + uPx) + pick(vUv - uPx) + pick(vUv + vec2(uPx.x, -uPx.y)) + pick(vUv + vec2(-uPx.x, uPx.y))) * 0.25, 1.0); }`, { tScene: { value: null }, uPx: { value: new Vector2() } });
    this.blur = mat(/* glsl */ `
varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uStep;
void main() { vec3 s = vec3(0.0); float w = 0.0; for (int i = -9; i <= 9; i++) { float k = exp(-float(i * i) * 0.028); s += texture2D(tIn, vUv + uStep * float(i)).rgb * k; w += k; } gl_FragColor = vec4(s / w, 1.0); }`, { tIn: { value: null }, uStep: { value: new Vector2() } });

    this.final = mat(/* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene; uniform sampler2D tAo; uniform sampler2D tGlow; uniform float uAo;
uniform vec3 uGrade; uniform float uCalm; uniform float uHurt; uniform float uTime; uniform float uExposure; uniform float uAspect;
uniform vec4 uRift[${RIFTS}];
vec3 aces(vec3 x) {
  const mat3 a = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 b = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  x = a * x;
  x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081);
  return clamp(b * x, 0.0, 1.0);
}
void main() {
  vec2 uv = vUv;
  for (int i = 0; i < ${RIFTS}; i++) {
    vec4 r = uRift[i];
    if (r.w <= 0.0) continue;
    vec2 d = (uv - r.xy) * vec2(uAspect, 1.0);
    float l = length(d) / r.z;
    float k = smoothstep(1.0, 0.0, l) * r.w;
    uv += vec2(sin(d.y * 60.0 / r.z * 0.2 + uTime * 3.1), cos(d.x * 60.0 / r.z * 0.2 + uTime * 2.3)) * 0.006 * k - d * 0.06 * k;
  }
  float stress = (1.0 - uCalm) * 0.6 + uHurt * 0.5;
  vec2 off = (vUv - 0.5) * dot(vUv - 0.5, vUv - 0.5);
  vec3 c;
  c.g = texture2D(tScene, uv).g;
  c.r = texture2D(tScene, uv + off * 0.012 * stress).r;
  c.b = texture2D(tScene, uv - off * 0.012 * stress).b;
  c *= mix(1.0, texture2D(tAo, uv).r, uAo);
  c += texture2D(tGlow, uv).rgb * 0.5;
  c = aces(c * uExposure * uGrade * 1.35);
  c = pow(c, vec3(1.0 / 2.2));
  float grey = dot(c, vec3(0.3, 0.59, 0.11));
  c = mix(c, vec3(grey) * vec3(0.94, 0.98, 1.05), (1.0 - uCalm) * 0.55);
  float v = length((vUv - 0.5) * vec2(1.05, 1.0));
  float beat = 0.5 + 0.5 * sin(uTime * (2.0 + (1.0 - uCalm) * 4.0));
  c *= 1.0 - smoothstep(0.42 - 0.2 * (1.0 - uCalm), 0.98, v) * (0.42 + (1.0 - uCalm) * (0.42 + 0.12 * beat));
  c = mix(c, c * vec3(1.0, 0.36, 0.3) + vec3(0.1, 0.0, 0.0), uHurt * smoothstep(0.2, 0.75, v));
  gl_FragColor = vec4(c, 1.0);
}`, this.u);

    // Leaf edges and glints that multisampling misses are smoothed along their direction.
    this.edge = mat(/* glsl */ `
varying vec2 vUv; uniform sampler2D tIn; uniform vec2 uPx; uniform float uTime;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 m = texture2D(tIn, vUv).rgb;
  float lm = lum(m);
  float a = lum(texture2D(tIn, vUv + vec2(-1.0, -1.0) * uPx).rgb), b = lum(texture2D(tIn, vUv + vec2(1.0, -1.0) * uPx).rgb);
  float c = lum(texture2D(tIn, vUv + vec2(-1.0, 1.0) * uPx).rgb), d = lum(texture2D(tIn, vUv + vec2(1.0, 1.0) * uPx).rgb);
  float lo = min(lm, min(min(a, b), min(c, d))), hi = max(lm, max(max(a, b), max(c, d)));
  vec3 o = m;
  if (hi - lo > max(0.02, hi * 0.09)) {
    vec2 dir = vec2(-((a + b) - (c + d)), (a + c) - (b + d));
    float cut = max((a + b + c + d) * 0.03, 1.0 / 128.0);
    dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + cut), -8.0, 8.0) * uPx;
    vec3 near = 0.5 * (texture2D(tIn, vUv - dir / 6.0).rgb + texture2D(tIn, vUv + dir / 6.0).rgb);
    vec3 far = near * 0.5 + 0.25 * (texture2D(tIn, vUv - dir * 0.5).rgb + texture2D(tIn, vUv + dir * 0.5).rgb);
    float lf = lum(far);
    o = lf < lo || lf > hi ? near : far;
  }
  // A trace of film noise hides banding in the fog.
  float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 91.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(o + g * 0.012, 1.0);
}`, { tIn: { value: this.flat.texture }, uPx: { value: new Vector2() }, uTime: this.u.uTime });
  }

  private make(w: number, h: number): WebGLRenderTarget {
    const depth = new DepthTexture(w, h, UnsignedIntType);
    return new WebGLRenderTarget(w, h, { type: HalfFloatType, format: RGBAFormat, samples: this.low ? 2 : 4, depthTexture: depth, minFilter: LinearFilter, magFilter: LinearFilter });
  }

  size(w: number, h: number): void {
    this.scene.depthTexture?.dispose();
    this.scene.dispose();
    this.scene = this.make(w, h);
    const hw = Math.max(1, w >> 1);
    const hh = Math.max(1, h >> 1);
    this.ao.setSize(hw, hh);
    this.aoB.setSize(hw, hh);
    this.glowA.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.glowB.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2));
    this.flat.setSize(w, h);
    (this.edge.uniforms['uPx'] as { value: Vector2 }).value.set(1 / w, 1 / h);
    this.u.uAspect.value = w / h;
  }

  private pass(gl: WebGLRenderer, m: ShaderMaterial, to: WebGLRenderTarget | null): void {
    this.quad.material = m;
    gl.setRenderTarget(to);
    gl.render(this.stage, this.cam);
  }

  render(gl: WebGLRenderer, world: Scene, cam: PerspectiveCamera): void {
    gl.setRenderTarget(this.scene);
    gl.render(world, cam);
    const w = this.scene.width;
    const h = this.scene.height;
    this.u.uAo.value = this.low ? 0 : 1;
    if (!this.low) {
      const tan = Math.tan((cam.fov * Math.PI) / 360);
      const o = this.occlude.uniforms;
      (o['tDepth'] as { value: unknown }).value = this.scene.depthTexture;
      (o['uPx'] as { value: Vector2 }).value.set(1 / w, 1 / h);
      (o['uLens'] as { value: Vector2 }).value.set(tan * cam.aspect, tan);
      (o['uNear'] as { value: number }).value = cam.near;
      (o['uFar'] as { value: number }).value = cam.far;
      this.pass(gl, this.occlude, this.ao);
      const s = this.smooth.uniforms;
      (s['tDepth'] as { value: unknown }).value = this.scene.depthTexture;
      (s['uNear'] as { value: number }).value = cam.near;
      (s['uFar'] as { value: number }).value = cam.far;
      (s['tAo'] as { value: unknown }).value = this.ao.texture;
      (s['uStep'] as { value: Vector2 }).value.set(2 / w, 0);
      this.pass(gl, this.smooth, this.aoB);
      (s['tAo'] as { value: unknown }).value = this.aoB.texture;
      (s['uStep'] as { value: Vector2 }).value.set(0, 2 / h);
      this.pass(gl, this.smooth, this.ao);
    }
    (this.bright.uniforms['tScene'] as { value: unknown }).value = this.scene.texture;
    (this.bright.uniforms['uPx'] as { value: Vector2 }).value.set(1 / w, 1 / h);
    this.pass(gl, this.bright, this.glowA);
    const b = this.blur.uniforms;
    (b['tIn'] as { value: unknown }).value = this.glowA.texture;
    (b['uStep'] as { value: Vector2 }).value.set(5 / w, 0);
    this.pass(gl, this.blur, this.glowB);
    (b['tIn'] as { value: unknown }).value = this.glowB.texture;
    (b['uStep'] as { value: Vector2 }).value.set(0, 5 / h);
    this.pass(gl, this.blur, this.glowA);
    this.u.tScene.value = this.scene.texture;
    this.u.tAo.value = this.ao.texture;
    this.u.tGlow.value = this.glowA.texture;
    this.pass(gl, this.final, this.flat);
    this.pass(gl, this.edge, null);
  }
}
