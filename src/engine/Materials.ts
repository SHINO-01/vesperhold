/** Shaders shared by everything solid. One material family, painted by vertex colour and the detail texture array. */
import { Color, DoubleSide, MeshDepthMaterial, MeshStandardMaterial, ShaderChunk, Vector2, Vector3, type WebGLProgramParametersWithUniforms } from 'three';
import type { SurfaceBank } from './SurfaceBank.ts';

// A flame has a size. Without this, a lantern on the belt would burn its bearer white.
ShaderChunk.lights_pars_begin = ShaderChunk.lights_pars_begin.replace('max( pow( lightDistance, decayExponent ), 0.01 )', '( pow( lightDistance, decayExponent ) + 0.7 )');

/** One set of values, referenced by every compiled shader. Written once per frame. */
export const U = {
  time: { value: 0 },
  wind: { value: new Vector2(1, 0.6) },
  wet: { value: 0.6 },
  /** Where the followed traveller stands, so scenery in the way can thin out. */
  hero: { value: new Vector3() },
  rimColor: { value: new Color(0.75, 0.82, 0.95) },
  glow: { value: 1 },
};

const VERT_PARS = /* glsl */ `
attribute vec3 aMat;
varying vec3 vMat;
varying vec2 vDuv;
varying vec3 vWorld;
uniform float uTime;
uniform vec2 uWind;
uniform vec3 uHero;
`;
const VERT_BEGIN = /* glsl */ `
#include <begin_vertex>
vMat = aMat;
vDuv = uv;
if (aMat.z > 0.0) {
  #ifdef USE_INSTANCING
    vec3 o = instanceMatrix[3].xyz;
  #else
    vec3 o = modelMatrix[3].xyz;
  #endif
  float ph = o.x * 0.31 + o.z * 0.23 + position.y * 0.5 + position.x * 0.4;
  float gust = 0.6 + 0.4 * sin(uTime * 0.6 + o.x * 0.05 + o.z * 0.07);
  transformed.x += aMat.z * gust * uWind.x * (0.7 + sin(uTime * 1.9 + ph) + 0.35 * sin(uTime * 4.3 + ph * 2.7));
  transformed.z += aMat.z * gust * uWind.y * (0.3 + cos(uTime * 1.5 + ph * 1.3));
}
#ifdef USE_INSTANCING
if (aMat.x > 15.5) {
  // Hanging withies, reeds and grass part around the traveller instead of passing through.
  vec3 p = (instanceMatrix * vec4(transformed, 1.0)).xyz;
  vec2 d = p.xz - uHero.xz;
  float l = length(d);
  float push = max(0.0, 0.78 - l) * smoothstep(1.7, 1.0, p.y - uHero.y);
  if (push > 0.0) {
    vec2 to = l > 0.01 ? d / l : vec2(1.0, 0.0);
    vec3 shift = vec3(to.x, 0.0, to.y) * push;
    mat3 im = mat3(instanceMatrix);
    transformed += (shift * im) / vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2]));
  }
}
#endif
`;
const VERT_WORLD = /* glsl */ `
#include <project_vertex>
{
  vec4 w = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    w = instanceMatrix * w;
  #endif
  vWorld = (modelMatrix * w).xyz;
}
`;
const FRAG_PARS = /* glsl */ `
varying vec3 vMat;
varying vec2 vDuv;
varying vec3 vWorld;
uniform sampler2DArray uDetail;
uniform sampler2DArray uSurface;
uniform float uWet;
uniform float uGlow;
uniform vec3 uHero;
uniform vec3 uFlash;
uniform vec3 uRimColor;
uniform float uRim;
uniform float uFade;
vec3 bend(vec3 n, vec3 p, vec2 st, vec2 t) {
  vec3 q0 = dFdx(p), q1 = dFdy(p);
  vec2 s0 = dFdx(st), s1 = dFdy(st);
  vec3 q1p = cross(q1, n), q0p = cross(n, q0);
  vec3 T = q1p * s0.x + q0p * s1.x;
  vec3 B = q1p * s0.y + q0p * s1.y;
  float d = max(dot(T, T), dot(B, B));
  if (d <= 0.0) return n;
  float s = inversesqrt(d) * (gl_FrontFacing ? 1.0 : -1.0);
  return normalize(n + (T * t.x + B * t.y) * s);
}
`;
/** Scenery fades wherever it would be drawn over the traveller, judged against the whole upright body and not one point of it. */
const FRAG_CLEAR = /* glsl */ `
{
  vec3 ray = vWorld - cameraPosition;
  vec2 to = uHero.xz - cameraPosition.xz;
  float flat2 = max(dot(ray.xz, ray.xz), 1e-4);
  // Where this line of sight comes closest to the body, as a share of the way to the fragment.
  float t = max(dot(to, ray.xz) / flat2, 0.0);
  float side = length(to - ray.xz * t);
  float y = cameraPosition.y + ray.y * t - uHero.y;
  float off = length(vec2(side, max(0.0, abs(y) - 0.85)));
  float front = smoothstep(0.96, 1.06, t);
  keep = mix(1.0, smoothstep(0.42, 1.0, off), front);
  // Leaves right against the lens would fill the view.
  keep *= smoothstep(0.35, 1.3, length(ray));
  if (keep < 0.03) discard;
}
`;
const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
vec4 grain = texture(uDetail, vec3(vDuv, floor(vMat.x + 0.5)));
vec4 relief = texture(uSurface, vec3(vDuv, floor(vMat.x + 0.5)));
diffuseColor.rgb *= grain.rgb * 1.75;
float cover = 1.0;
if (vMat.x > 15.5) {
  // Far leaves shrink below a texel, so the outline is taken further out the smaller they get.
  vec2 tx = fwidth(vDuv) * 512.0;
  float line = max(0.5 - 0.085 * max(log2(max(tx.x, tx.y)), 0.0), 0.14);
  cover = clamp((relief.a - line) / max(fwidth(relief.a), 0.001) + 0.5, 0.0, 1.0);
  if (cover < 0.04) discard;
}
`;
const FRAG_ROUGH = /* glsl */ `
float upward = clamp(dot(normalize(vNormal), (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) * (gl_FrontFacing ? 1.0 : -1.0), 0.0, 1.0);
float damp = uWet * (0.25 + 0.6 * upward) * (vMat.x > 15.5 ? 0.25 : 1.0);
float metal = step(3.5, vMat.x) * step(vMat.x, 4.5);
float roughnessFactor = mix(relief.b, relief.b * 0.5, damp);
diffuseColor.rgb *= 1.0 - damp * 0.2;
`;
const FRAG_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
// Leaves carry the normal of the crown they belong to, whichever face is seen.
if (vMat.x > 15.5 && !gl_FrontFacing) normal = -normal;
normal = bend(normal, -vViewPosition, vDuv, (relief.rg - 0.5) * 2.0);
{
  // A face seen edge-on would glitter; lean its normal toward the eye.
  vec3 eye = normalize(vViewPosition);
  normal = normalize(normal + eye * max(0.0, 0.14 - dot(normal, eye)));
}
`;
const FRAG_EMIT = /* glsl */ `
#include <emissivemap_fragment>
totalEmissiveRadiance += vColor.rgb * vMat.y * uGlow;
`;
const FRAG_OUT = /* glsl */ `
if (uRim > 0.0) {
  float edge = min(pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6), 0.38);
  outgoingLight += uRimColor * edge * uRim * (0.55 + 0.45 * upward);
}
outgoingLight += uFlash;
#include <opaque_fragment>
`;

/** `clear` thins out between the eye and the traveller, `ghost` fades as a whole. */
export interface SolidOpts { clear?: boolean; leafy?: boolean; ghost?: boolean }

export interface ActorMaterial extends MeshStandardMaterial {
  flash: { value: Color };
  rim: { value: number };
  /** 1 is solid. Only bodies made with `ghost` honour less. */
  fade: { value: number };
}

/** Builds one member of the family. Actor materials carry their own flash and rim strength; the compiled program is shared. */
export function solidMaterial(bank: SurfaceBank, o: SolidOpts = {}): ActorMaterial {
  const flash = { value: new Color(0, 0, 0) };
  const rim = { value: 0 };
  const fade = { value: 1 };
  const m = Object.assign(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, metalness: 0, roughness: 1 }), { flash, rim, fade });
  m.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, {
      uTime: U.time, uWind: U.wind, uWet: U.wet, uGlow: U.glow, uHero: U.hero, uRimColor: U.rimColor,
      uDetail: { value: bank.detail.albedo }, uSurface: { value: bank.detail.surface }, uFlash: flash, uRim: rim, uFade: fade,
    });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', VERT_BEGIN).replace('#include <project_vertex>', VERT_WORLD);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nfloat keep = 1.0;\n${o.clear ? FRAG_CLEAR : ''}`)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal * 0.72;')
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <emissivemap_fragment>', FRAG_EMIT)
      .replace('#include <opaque_fragment>', `${FRAG_OUT}\ngl_FragColor.a = ${o.clear ? 'keep * cover' : 'cover * uFade'};`);
  };
  m.alphaToCoverage = o.leafy === true;
  m.transparent = o.ghost === true || o.clear === true;
  // Both faces in one go: drawing them apart would turn the crown normals of leaves inside out.
  m.forceSinglePass = true;
  m.customProgramCacheKey = () => (o.clear ? 'solid-clear' : 'solid');
  return m;
}

/** Shadow pass for leaf sprays, so trees throw the shade of leaves and not of cards. */
export function leafDepth(bank: SurfaceBank): MeshDepthMaterial {
  const m = new MeshDepthMaterial({ side: DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: U.time, uWind: U.wind, uHero: U.hero, uSurface: { value: bank.detail.surface } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <begin_vertex>', VERT_BEGIN);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMat;\nvarying vec2 vDuv;\nuniform sampler2DArray uSurface;')
      .replace('#include <clipping_planes_fragment>', 'if (vMat.x > 15.5 && texture(uSurface, vec3(vDuv, floor(vMat.x + 0.5))).a < 0.44) discard;');
  };
  return m;
}
