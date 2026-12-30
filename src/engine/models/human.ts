/** People. Seven and a half heads tall, dressed in layers, sculpted and rigged in code. */
import type { BufferGeometry } from 'three';
import { ACCENTS, type C3, type Face, type Look, MANTLES } from '../../game/content/looks.ts';
import { fbm, hash2 } from '../Prng.ts';
import { L } from '../ProceduralTextures.ts';
import type { BoneDef, Rig } from '../Rig.ts';
import { type Ring, Shape } from '../Shape.ts';

export const H = {
  HIPS: 0, SPINE: 1, CHEST: 2, NECK: 3, HEAD: 4, ARM_L: 5, FORE_L: 6, HAND_L: 7, ARM_R: 8, FORE_R: 9, HAND_R: 10,
  THIGH_L: 11, SHIN_L: 12, FOOT_L: 13, THIGH_R: 14, SHIN_R: 15, FOOT_R: 16, CAPE: 17, CAPE2: 18, LAMP: 19, TOOL: 20,
} as const;

/** The body faces +Z, so its own left hand is on +X. */
export const HUMAN_BONES: readonly BoneDef[] = [
  [-1, 0, 0.97, 0], [0, 0, 1.08, 0], [1, 0, 1.27, 0], [2, 0, 1.49, -0.01], [3, 0, 1.57, 0.005],
  [2, 0.185, 1.43, -0.01], [5, 0.225, 1.155, -0.015], [6, 0.24, 0.905, 0.0],
  [2, -0.185, 1.43, -0.01], [8, -0.225, 1.155, -0.015], [9, -0.24, 0.905, 0.0],
  [0, 0.092, 0.93, 0], [11, 0.1, 0.51, 0.008], [12, 0.105, 0.095, -0.012],
  [0, -0.092, 0.93, 0], [14, -0.1, 0.51, 0.008], [15, -0.105, 0.095, -0.012],
  [2, 0, 1.4, -0.12], [17, 0, 0.92, -0.17], [0, 0.17, 0.985, 0.06], [10, -0.243, 0.83, 0.02],
];

export type Folk = 'living' | 'hollowed' | 'graft' | 'salt';

const LEATHER: C3 = [74, 54, 40];
const DARK: C3 = [46, 36, 29];
const LINEN: C3 = [150, 136, 112];
const IRON: C3 = [132, 134, 134];
const g2 = (x: number, y: number, sx: number, sy: number): number => Math.exp(-((x / sx) ** 2) - (y / sy) ** 2);
const mixC = (a: C3, b: C3, t: number): C3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mulC = (a: C3, k: number): C3 => [a[0] * k, a[1] * k, a[2] * k];

/* ------------------------------------------------------------------ head */

const CHIN = 1.553;
const HEAD_Z = 0.004;
/** Level cuts through a skull, chin to crown: height, front, half width, back. Metres. */
const CUTS: readonly (readonly [number, number, number, number])[] = [
  [-0.012, 0.052, 0.03, 0.036], [-0.004, 0.071, 0.036, 0.044], [0.004, 0.081, 0.041, 0.05], [0.016, 0.0865, 0.0485, 0.056], [0.03, 0.086, 0.0555, 0.062], [0.045, 0.0875, 0.0605, 0.069], [0.06, 0.089, 0.0645, 0.077], [0.075, 0.087, 0.068, 0.085],
  [0.095, 0.085, 0.071, 0.0925], [0.113, 0.084, 0.0725, 0.096], [0.13, 0.0895, 0.0735, 0.0975], [0.15, 0.0895, 0.0745, 0.098], [0.17, 0.084, 0.0742, 0.0955], [0.19, 0.073, 0.0695, 0.088], [0.207, 0.057, 0.059, 0.0745], [0.22, 0.038, 0.042, 0.054], [0.2285, 0.0175, 0.021, 0.028], [0.232, 0.0005, 0.0005, 0.001],
];
const cut: [number, number, number] = [0, 0, 0];
function skull(h: number): void {
  let i = 1;
  while (i < CUTS.length - 1 && h > (CUTS[i] as readonly number[])[0]!) i++;
  const p = CUTS[i - 1] as readonly [number, number, number, number];
  const q = CUTS[i] as readonly [number, number, number, number];
  const o = CUTS[Math.max(0, i - 2)] as readonly [number, number, number, number];
  const n = CUTS[Math.min(CUTS.length - 1, i + 1)] as readonly [number, number, number, number];
  const span = q[0] - p[0];
  const t = Math.min(1, Math.max(0, (h - p[0]) / span));
  for (let k = 1; k <= 3; k++) {
    const a = p[k] as number;
    const b = q[k] as number;
    const m0 = i > 1 ? (((b - (o[k] as number)) / (q[0] - o[0])) * span) : b - a;
    const m1 = i < CUTS.length - 1 ? ((((n[k] as number) - a) / (n[0] - p[0])) * span) : b - a;
    const t2 = t * t;
    const t3 = t2 * t;
    cut[k - 1] = a * (2 * t3 - 3 * t2 + 1) + m0 * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + m1 * (t3 - t2);
  }
}
/** What makes one face differ from the next. */
interface Traits { gaunt: number; nose: number; hook: number; jaw: number; brow: number; lips: number; wide: number }
const ramp = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** How far the flesh stands out from the bare form, looking straight at the face. */
function flesh(x: number, h: number, f: Traits): number {
  const ax = Math.abs(x);
  let z = 0;
  // Nose: a ridge that widens and rises to the tip, then turns under
  const down = ramp(0.126, 0.083, h);
  const under = ramp(0.0715, 0.0795, h);
  const ridge = 0.0045 + down * (0.019 + 0.005 * f.nose) + g2(0, h - 0.108, 1, 0.01) * 0.004 * f.hook;
  const half = 0.0062 + down * 0.0052;
  z += ridge * Math.exp(-((ax / half) ** 2.4)) * under * ramp(0.136, 0.122, h);
  z += 0.0085 * g2(ax - 0.0125, h - 0.0795, 0.0052, 0.0058);
  // Brow and sockets
  z += (0.0042 + 0.003 * f.brow) * g2(ax - 0.027, h - 0.1305, 0.019, 0.0062);
  z -= (0.0095 + 0.005 * f.gaunt) * g2(ax - 0.0305, h - 0.1135, 0.0155, 0.0098);
  z -= 0.004 * g2(ax - 0.0165, h - 0.1145, 0.005, 0.008);
  // Cheekbones, hollows, folds
  z += (0.0042 + 0.002 * f.gaunt) * g2(ax - 0.047, h - 0.0935, 0.015, 0.0095);
  z += 0.0025 * g2(ax - 0.029, h - 0.086, 0.012, 0.01);
  z -= (0.003 + 0.0075 * f.gaunt) * g2(ax - 0.046, h - 0.062, 0.013, 0.017);
  z -= 0.0019 * g2(ax - 0.0215 - (0.075 - h) * 0.35, h - 0.066, 0.0026, 0.014);
  // Mouth
  const plump = 0.7 + 0.5 * f.lips;
  z += 0.0042 * g2(x, h - 0.056, 0.026, 0.017);
  z += 0.0043 * plump * g2(ax - 0.006, h - 0.0572, 0.0135, 0.0034);
  z += 0.0052 * plump * g2(x, h - 0.0472, 0.0155, 0.0042);
  z -= 0.0044 * g2(x, h - 0.0522, 0.0225, 0.0014);
  z -= 0.0018 * g2(ax - 0.0245, h - 0.052, 0.004, 0.004);
  z -= 0.0016 * g2(x, h - 0.066, 0.0032, 0.006);
  z -= 0.0034 * g2(x, h - 0.037, 0.02, 0.0052);
  z += (0.0042 + 0.003 * f.jaw) * g2(x, h - 0.0185, 0.0185, 0.0105);
  return z;
}
/** Point on the head at height `h` and angle `a` round it (a quarter turn is dead ahead), pushed out by `off`. */
function onHead(h: number, a: number, f: Traits, off: number, out: [number, number, number]): void {
  skull(h);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const jaw = 1 + 0.07 * f.jaw * g2(0, h - 0.028, 1, 0.022);
  const w = cut[1] * f.wide * jaw;
  const x = Math.sign(c) * Math.abs(c) ** 0.86 * (w + off);
  let z = s >= 0 ? s ** 0.84 * (cut[0] + off) : -((-s) ** 0.92) * (cut[2] + off);
  if (s > 0) z += flesh(x, h, f) * ramp(0.02, 0.35, s);
  out[0] = x;
  out[1] = CHIN + h;
  out[2] = HEAD_Z + z;
}

function head(s: Shape, seed: number, kind: Folk, hair: C3, show: { hair: boolean; beard: boolean; bun: boolean }, broad: number, soft: boolean): void {
  const r = (k: number): number => hash2(seed, k, 61);
  const skin: C3 = kind === 'hollowed' ? [132, 130, 118] : kind === 'salt' ? [196, 190, 178] : mixC([204, 168, 144], [138, 102, 80], r(1) * 0.8);
  const f: Traits = { gaunt: kind === 'hollowed' ? 1 : r(2) * 0.45, nose: r(3) * 1.6 - 0.6, hook: r(4) * 1.4 - 0.4, jaw: broad > 1 ? 0.6 + r(5) * 0.6 : r(5) * 0.9 - 0.2, brow: r(6), lips: r(7), wide: broad };
  if (soft) {
    f.gaunt *= 0.5;
    f.nose = f.nose * 0.5 - 0.55;
    f.hook = f.hook * 0.5 - 0.3;
    f.jaw = f.jaw * 0.4 - 0.75;
    f.brow = f.brow * 0.4 - 0.7;
    f.lips = 0.75 + f.lips * 0.6;
    f.wide = broad * 0.975;
  }
  const p: [number, number, number] = [0, 0, 0];
  const lip = mixC(skin, kind === 'hollowed' ? [84, 78, 78] : [150, 78, 68], soft ? 0.68 : 0.55);
  const shade = mulC(skin, kind === 'hollowed' ? 0.42 : 0.66);
  const living = kind === 'living';
  s.on(H.HEAD).noShade();

  // Skin, with more points across the face than round the back
  const SEG = 76;
  const ROWS = 66;
  const angle = (u: number): number => {
    const t = u * 2 - 1;
    return Math.PI / 2 - Math.PI * Math.sign(t) * (0.52 * Math.abs(t) + 0.48 * Math.abs(t) ** 2.6);
  };
  const level = (v: number): number => -0.012 + 0.244 * (v < 0.72 ? v * 0.875 : 0.63 + (v - 0.72) * 1.3214);
  s.paint(skin, L.SKIN).sheet(SEG, ROWS, (u, v) => {
    onHead(level(v), angle(u), f, 0, p);
    return p;
  }, 0.5, 0.3, (u, v) => {
    const h = level(v);
    onHead(h, angle(u), f, 0, p);
    if (p[2] < 0) return skin;
    const x = p[0];
    const ax = Math.abs(x);
    const mottle = fbm(x * 90 + 7, h * 90, seed, 3);
    let c = mulC(skin, 0.93 + mottle * 0.14);
    if (living) c = mixC(c, [184, 96, 78], 0.34 * g2(ax - 0.044, h - 0.084, 0.017, 0.013) + 0.36 * g2(x, h - 0.081, 0.014, 0.008) + 0.12 * g2(x, h - 0.02, 0.02, 0.012));
    c = mixC(c, shade, 0.62 * g2(ax - 0.0305, h - 0.1125, 0.0165, 0.0095) + 0.3 * g2(ax - 0.0215 - (0.075 - h) * 0.35, h - 0.066, 0.0022, 0.013));
    c = mixC(c, mulC(shade, 0.45), 0.85 * g2(ax - 0.0075, h - 0.0725, 0.0036, 0.0022));
    if (living && !show.beard && !soft) c = mixC(c, mixC(skin, hair, 0.6), 0.4 * r(8) * Math.min(1, g2(x, h - 0.026, 0.05, 0.022) + g2(x, h - 0.0645, 0.022, 0.0045)));
    c = mixC(c, lip, Math.min(0.95, 1.1 * g2(x, h - 0.0572, 0.0205 - (h - 0.0522) * 0.8, 0.004) + 1.1 * g2(x, h - 0.047, 0.018, 0.0043)));
    return mixC(c, mulC(lip, 0.32), 0.9 * g2(x, h - 0.0522, 0.021, 0.0013));
  });

  /* eyes */
  const R = 0.0128;
  const eh = 0.1132;
  onHead(eh, Math.acos(Math.min(1, (0.0308 / (0.0725 * broad)) ** (1 / 0.86))), f, 0, p);
  const ez = p[2] - 0.0058;
  const iris = ([[92, 70, 46], [86, 102, 104], [74, 82, 56], [58, 42, 30]] as const)[Math.floor(r(9) * 4) & 3] as C3;
  for (const e of [-1, 1]) {
    const ex = e * 0.0308 * broad;
    const white: C3 = kind === 'hollowed' ? [96, 98, 92] : kind === 'salt' ? skin : [176, 166, 154];
    s.paint(white, L.PLAIN).ball(ex, CHIN + eh, ez, R, R, R, 30, 26, undefined, (x, y, z) => {
      if (kind === 'salt' || z < 0) return null;
      const d = Math.hypot(x, y);
      if (kind === 'hollowed') return d < 0.4 ? [150, 156, 142] : null;
      if (d < 0.2) return [10, 8, 8];
      if (d < 0.5) return mulC(iris, d > 0.43 ? 0.45 : 0.75 + d * 0.8);
      return mixC(white, [176, 116, 100], ramp(0.6, 0.95, Math.abs(x)) * 0.6);
    });
    // Lids wrap the ball and run back into the socket
    const deg = Math.PI / 180;
    const on = (lon: number, lat: number, q: number): [number, number, number] => [ex + e * Math.sin(lon) * Math.cos(lat) * q, CHIN + eh + Math.sin(lat) * q, ez + Math.cos(lon) * Math.cos(lat) * q];
    const upper = (u: number): number => (13 * Math.cos((u * 2 - 1) * 1.42) ** 0.8 - 4 + (u > 0.5 ? 1.5 : 0)) * deg;
    const lower = (u: number): number => (-14 * Math.cos((u * 2 - 1) * 1.42) - 3) * deg;
    const lon = (u: number): number => (-68 + u * 140) * deg;
    const lid = mixC(skin, shade, 0.4);
    s.paint(lid, L.SKIN).sheet(16, 6, (u, v) => on(lon(u), upper(u) + v * (62 * deg - upper(u)), R * (1.13 - 0.02 * v + 0.1 * v * v)), 0.03, 0.012);
    s.sheet(16, 6, (u, v) => on(lon(u), lower(u) - v * (58 * deg + lower(u)), R * (1.1 + 0.08 * v * v)), 0.03, 0.012);
    s.paint(kind === 'salt' ? skin : [44, 30, 24], L.PLAIN).sheet(16, 1, (u, v) => on(lon(u), upper(u) + (v * 6 - 2) * deg, R * (1.02 + v * 0.13)), 0.03, 0.002);
    s.paint(mixC(skin, [168, 100, 86], 0.5), L.SKIN).sheet(16, 1, (u, v) => on(lon(u), lower(u) + (1.5 - v * 4) * deg, R * (1.0 + v * 0.105)), 0.03, 0.002);
    // Brow hairs, laid along the ridge
    if (living) {
      s.paint(mulC(hair, 0.72), L.FUR);
      for (let i = 0; i < 30; i++) {
        const t = i / 29;
        const bx = (0.0125 + t * 0.034) * broad;
        const bh = 0.1282 + Math.sin(t * 2.5) * 0.0042 - t * 0.0018 + (hash2(i, 3, seed) - 0.5) * 0.0036 * (1 - t * 0.6);
        onHead(bh, Math.acos(Math.min(1, (bx / (0.0735 * broad)) ** (1 / 0.86))), f, 0.0006, p);
        s.leaf(e * p[0], p[1], p[2] + 0.0003, e * (0.95 + t * 0.4), 0.45 - t * 0.6, soft ? 0.0075 : 0.0095, soft ? 0.0013 : 0.0022, 0.25, 1);
      }
    }
    // Ear: a cupped rim round a shadowed bowl
    if (show.hair && !soft) {
      skull(0.108);
      const w = cut[1] * broad;
      s.push(e * (w + 0.0035), CHIN + 0.102, -0.004, e * 0.42, -0.14, 0);
      s.paint(mixC(skin, [180, 100, 84], living ? 0.18 : 0), L.SKIN).ball(0, 0, 0, 0.0062, 0.031, 0.0185, 22, 18, (x, y, z) => (y < -0.3 ? 1 - 0.32 * Math.abs(z) * -y : 1) * (e * x > 0.1 && Math.hypot(y * 0.95 - 0.1, z) < 0.66 ? 0.42 : 1), (x, y, z) => (e * x > 0.1 && Math.hypot(y * 0.95 - 0.1, z) < 0.6 ? shade : null));
      s.pop();
    }
  }

  /* neck */
  const throat = (broad > 1 ? 1.08 : 1) * (soft ? 0.88 : 1);
  s.paint(mulC(skin, 0.94), L.SKIN).loft([
    { y: 1.44, z: -0.012, a: 0.08 * throat, b: 0.07, bone: H.CHEST }, { y: 1.485, z: -0.013, a: 0.06 * throat, b: 0.058, bone: H.NECK }, { y: 1.52, z: -0.013, a: 0.0535 * throat, b: 0.056, bone: H.NECK },
    { y: 1.555, z: -0.013, a: 0.052 * throat, b: 0.0565, bone: H.NECK, bone2: H.HEAD, w: 0.5 }, { y: 1.59, z: -0.014, a: 0.052 * throat, b: 0.06, bone: H.HEAD }, { y: 1.63, z: -0.016, a: 0.052, b: 0.06, bone: H.HEAD },
  ], { seg: 30, fold: (a, i) => 1 + 0.055 * g2(Math.cos(a), i - 2.4, 0.16, 1.1) * (Math.sin(a) > 0 ? 1 : 0) + 0.045 * g2(Math.abs(Math.cos(a)) - 0.55 + i * 0.05, 0, 0.13, 1) * (Math.sin(a) > 0 ? 1 : 0) });
  s.on(H.HEAD);

  /* hair: a second skin that thickens away from the hairline */
  const locks = (a: number, h: number): number => fbm(a * 7 + 20, h * 14 + Math.sin(a * 3) * 0.6, seed, 3) - 0.5;
  if (show.hair) {
    const long = soft ? 1.15 : broad < 1 ? 0.75 + r(10) * 0.25 : r(10) * 0.75;
    const tall = 0.17 + r(11) * 0.014;
    const line = (a: number): number => {
      const t = Math.abs(a - Math.PI / 2); // 0 ahead, PI behind
      const front = tall - 0.006 * Math.cos(t * 5) - ramp(0.55, 0.95, t) * 0.03;
      const side = ramp(0.95, 1.3, t) * (0.052 + 0.02 * r(12) + (soft ? 0.05 : 0));
      const nape = ramp(1.62, 2.05, t) * (0.055 + 0.045 * long);
      return front - side - nape;
    };
    s.paint(hair, L.FUR).sheet(SEG, 44, (u, v) => {
      const a = angle(u);
      const low = line(a) - 0.004;
      const h = low + (0.2318 - low) * v ** 0.9;
      const up = ramp(0, 0.03, h - low);
      const back = Math.max(0, -Math.sin(a));
      const body = 0.0105 + 0.007 * long * back + 0.0045 * Math.max(0, Math.sin(a)) * ramp(0.16, 0.2, h);
      onHead(Math.max(-0.011, h), a, f, -0.003 + up * (body + 0.003) + up * locks(a, h) * 0.011, p);
      if (h > 0.2) p[1] += up * 0.0085 * ramp(0.2, 0.232, h);
      if (h < -0.011) p[1] = CHIN + h;
      return p;
    }, 0.55, 0.3, (u, v) => mulC(hair, 0.68 + 0.6 * (locks(angle(u), v * 0.2) + 0.5) - 0.2 * (1 - ramp(0, 0.2, v))));
  }
  if (show.bun) {
    const up = r(14) > 0.5;
    s.paint(hair, L.FUR).ball(0, CHIN + (up ? 0.17 : 0.085), HEAD_Z - 0.125, 0.043, 0.039, 0.037, 26, 20, (x, y, z) => 1 + 0.12 * (fbm(x * 5 + y * 3 + 4, z * 6, seed, 3) - 0.5) + 0.05 * Math.sin(Math.atan2(y, x) * 5 + z * 6),
      (x, y, z) => mulC(hair, 0.75 + 0.35 * Math.sin(Math.atan2(y, x) * 5 + z * 6) ** 2));
  }
  if (show.beard) {
    const long = r(13);
    s.paint(hair, L.FUR).sheet(56, 26, (u, v) => {
      const a = Math.PI / 2 + (u * 2 - 1) * 1.62;
      const t = Math.abs(u * 2 - 1);
      const top = 0.047 + ramp(0.32, 0.95, t) * 0.052 + ramp(0.14, 0.28, t) * 0.021;
      const h = -0.0115 + (top + 0.0115) * v;
      const edge = ramp(0, 0.22, 1 - v) * ramp(0, 0.1, 1 - t);
      const drop = (1 - v) ** 2 * (0.012 + 0.04 * long) * (1 - ramp(0.2, 0.75, t));
      onHead(h, a, f, -0.002 + edge * (0.0072 + 0.007 * long * (1 - v)) + edge * locks(a * 1.4, h * 1.5) * 0.009, p);
      p[1] -= drop;
      return p;
    }, 0.3, 0.12, (u, v) => mulC(hair, 0.62 + 0.6 * (locks(u * 5, v * 0.15) + 0.5)));
    // Moustache
    for (const e of [-1, 1]) s.paint(hair, L.FUR).sheet(12, 6, (u, v) => {
      const x = e * u * 0.0275;
      const h = 0.0608 + (v - 0.5) * 0.0105 * (1 - u * 0.55) - u * u * 0.011;
      onHead(h, Math.acos(Math.min(1, Math.max(-1, Math.sign(x) * (Math.abs(x) / (0.0645 * broad)) ** (1 / 0.86)))), f, 0, p);
      p[2] += 0.0042 * Math.sin(v * Math.PI) * (1 - u * 0.7) + 0.0006;
      return p;
    }, 0.05, 0.02, (u, v) => mulC(hair, 0.62 + 0.6 * (locks(u * 3, v * 0.1) + 0.5)));
  }
}

/** Rounded hem with folds that deepen toward the bottom. */
const pleat = (n: number, deep: readonly number[], seed: number) => (a: number, i: number): number => {
  const d = deep[Math.min(i, deep.length - 1)] ?? 0;
  return 1 + d * (Math.sin(a * n + seed) * 0.55 + Math.sin(a * (n * 0.62) + seed * 2.3) * 0.45);
};

function leg(s: Shape, e: 1 | -1, trouser: C3, boot: C3, k: number, seed: number): void {
  const [T, S, F] = e > 0 ? [H.THIGH_L, H.SHIN_L, H.FOOT_L] : [H.THIGH_R, H.SHIN_R, H.FOOT_R];
  const x = e * 0.095;
  s.paint(trouser, L.CLOTH).loft([
    { x: e * 0.085, y: 0.97, a: 0.092 * k, b: 0.1 * k, bone: H.HIPS, bone2: T, w: 0.5 },
    { x, y: 0.86, a: 0.088 * k, b: 0.096 * k, bone: T }, { x: x * 1.02, y: 0.72, a: 0.078 * k, b: 0.085 * k, bone: T },
    { x: x * 1.04, y: 0.6, z: 0.004, a: 0.066 * k, b: 0.071 * k, bone: T }, { x: x * 1.05, y: 0.54, z: 0.01, a: 0.062 * k, b: 0.067 * k, bone: T, bone2: S, w: 0.35 },
    { x: x * 1.05, y: 0.49, z: 0.008, a: 0.06 * k, b: 0.064 * k, bone: S, bone2: T, w: 0.35 }, { x: x * 1.06, y: 0.42, z: -0.004, a: 0.062 * k, b: 0.067 * k, bone: S },
    { x: x * 1.07, y: 0.35, z: -0.008, a: 0.06 * k, b: 0.064 * k, bone: S },
  ], { seg: 22, fold: pleat(7, [0, 0.01, 0.025, 0.03, 0.05, 0.05, 0.04, 0.03], seed + e) });
  s.paint(boot, L.LEATHER);
  s.loft([
    { x: x * 1.07, y: 0.405, z: -0.006, a: 0.064 * k, b: 0.069 * k }, { x: x * 1.07, y: 0.4, z: -0.006, a: 0.073 * k, b: 0.078 * k },
    { x: x * 1.07, y: 0.335, z: -0.007, a: 0.074 * k, b: 0.079 * k }, { x: x * 1.07, y: 0.325, z: -0.007, a: 0.067 * k, b: 0.072 * k },
    { x: x * 1.08, y: 0.26, z: -0.012, a: 0.06 * k, b: 0.065 * k }, { x: x * 1.09, y: 0.18, z: -0.014, a: 0.049 * k, b: 0.055 * k },
    { x: x * 1.1, y: 0.12, z: -0.012, a: 0.046 * k, b: 0.055 * k, bone: S, bone2: F, w: 0.5 }, { x: x * 1.1, y: 0.07, z: -0.004, a: 0.045 * k, b: 0.062 * k, bone: F },
  ].map((r) => ({ bone: S, ...r })), { seg: 20, fold: pleat(5, [0, 0, 0.01, 0.01, 0.03, 0.04, 0.04, 0], seed) });
  // Foot, heel to toe
  s.on(F).loft([
    { x: x * 1.1, y: 0.05, z: -0.075, a: 0.012, b: 0.02 }, { x: x * 1.1, y: 0.05, z: -0.068, a: 0.034, b: 0.045 }, { x: x * 1.1, y: 0.056, z: -0.03, a: 0.04, b: 0.053 },
    { x: x * 1.12, y: 0.054, z: 0.03, a: 0.043, b: 0.052 }, { x: x * 1.16, y: 0.043, z: 0.09, a: 0.049, b: 0.04 }, { x: x * 1.16, y: 0.036, z: 0.135, a: 0.045, b: 0.032 },
    { x: x * 1.14, y: 0.032, z: 0.168, a: 0.028, b: 0.024 }, { x: x * 1.13, y: 0.03, z: 0.178, a: 0.01, b: 0.012 },
  ], { seg: 18, sq: 2.5, capStart: true, capEnd: true });
  s.paint(mulC(boot, 0.45), L.LEATHER).loft([
    { x: x * 1.1, y: 0.006, z: -0.078, a: 0.03, b: 0.009 }, { x: x * 1.12, y: 0.006, z: 0.03, a: 0.043, b: 0.009 }, { x: x * 1.16, y: 0.006, z: 0.11, a: 0.05, b: 0.009 }, { x: x * 1.13, y: 0.008, z: 0.182, a: 0.02, b: 0.008 },
  ], { seg: 14, sq: 4, capStart: true, capEnd: true });
  // Straps round the ankle and shin
  s.paint(mulC(boot, 0.7), L.LEATHER);
  for (const y of [0.15, 0.3]) s.on(S).loft([{ x: x * 1.09, y: y - 0.011, z: -0.012, a: 0.052 * k + (y > 0.2 ? 0.014 : 0), b: 0.058 * k + (y > 0.2 ? 0.014 : 0) }, { x: x * 1.09, y: y + 0.011, z: -0.012, a: 0.053 * k + (y > 0.2 ? 0.015 : 0), b: 0.059 * k + (y > 0.2 ? 0.015 : 0) }], { seg: 20 });
}

function arm(s: Shape, e: 1 | -1, sleeve: C3, glove: C3, cuff: C3, k: number, seed: number, plate: boolean): void {
  const [A, F, W] = e > 0 ? [H.ARM_L, H.FORE_L, H.HAND_L] : [H.ARM_R, H.FORE_R, H.HAND_R];
  s.paint(sleeve, L.CLOTH).loft([
    { x: e * 0.125, y: 1.455, z: -0.012, a: 0.05 * k, b: 0.07 * k, bone: H.CHEST }, { x: e * 0.165, y: 1.45, z: -0.012, a: 0.062 * k, b: 0.074 * k, bone: H.CHEST, bone2: A, w: 0.5 },
    { x: e * 0.195, y: 1.4, z: -0.012, a: 0.061 * k, b: 0.071 * k, bone: A }, { x: e * 0.207, y: 1.32, z: -0.013, a: 0.054 * k, b: 0.062 * k, bone: A },
    { x: e * 0.217, y: 1.23, z: -0.014, a: 0.048 * k, b: 0.054 * k, bone: A }, { x: e * 0.224, y: 1.175, z: -0.015, a: 0.048 * k, b: 0.052 * k, bone: A, bone2: F, w: 0.35 },
    { x: e * 0.226, y: 1.135, z: -0.014, a: 0.047 * k, b: 0.051 * k, bone: F, bone2: A, w: 0.35 }, { x: e * 0.231, y: 1.07, z: -0.01, a: 0.046 * k, b: 0.049 * k, bone: F },
  ], { seg: 20, fold: pleat(5, [0, 0.01, 0.03, 0.03, 0.05, 0.07, 0.07, 0.05], seed * 3 + e) });
  if (plate) {
    s.paint(IRON, L.METAL).on(A).ball(e * 0.196, 1.435, -0.012, 0.078 * k, 0.07, 0.086 * k, 20, 12, (_x, y) => (y < -0.25 ? 0.93 : 1 + 0.03 * Math.sin(y * 22)));
    s.on(F).ball(e * 0.226, 1.15, -0.02, 0.055, 0.05, 0.058, 16, 10);
  }
  // Bracer, laced
  const gear = plate ? IRON : cuff;
  s.paint(gear, plate ? L.METAL : L.LEATHER).on(F).loft([
    { x: e * 0.23, y: 1.085, z: -0.01, a: 0.05, b: 0.053 }, { x: e * 0.23, y: 1.078, z: -0.01, a: 0.052, b: 0.055 }, { x: e * 0.235, y: 1.0, z: -0.005, a: 0.043, b: 0.046 },
    { x: e * 0.239, y: 0.935, z: 0, a: 0.036, b: 0.041 }, { x: e * 0.239, y: 0.928, z: 0, a: 0.032, b: 0.037 },
  ], { seg: 18 });
  if (!plate) for (let i = 0; i < 4; i++) s.paint(mulC(cuff, 0.55), L.LEATHER).rod(e * 0.236 - 0.012, 0.96 + i * 0.03, 0.043 + i * 0.0025, e * 0.236 + 0.012, 0.972 + i * 0.03, 0.043 + i * 0.0025, 0.0028);
  // Hand: palm, curled fingers, thumb
  s.paint(glove, L.LEATHER).on(W).loft([
    { x: e * 0.24, y: 0.94, a: 0.027, b: 0.031 }, { x: e * 0.241, y: 0.9, z: 0.003, a: 0.024, b: 0.034 }, { x: e * 0.243, y: 0.86, z: 0.005, a: 0.022, b: 0.042 }, { x: e * 0.243, y: 0.83, z: 0.005, a: 0.019, b: 0.041 },
  ], { seg: 16, sq: 2.6, capEnd: true });
  for (let i = 0; i < 4; i++) {
    const z = -0.026 + i * 0.0205;
    const l = i === 0 ? 0.8 : i === 3 ? 0.93 : 1;
    s.rod(e * 0.244, 0.836, z, e * 0.24, 0.836 - 0.034 * l, z + 0.002, 0.0098, 0.0092, 8);
    s.rod(e * 0.24, 0.836 - 0.034 * l, z + 0.002, e * 0.217, 0.836 - 0.05 * l, z + 0.003, 0.0092, 0.0084, 8);
    s.rod(e * 0.217, 0.836 - 0.05 * l, z + 0.003, e * 0.203, 0.836 - 0.034 * l, z + 0.003, 0.0084, 0.007, 8);
  }
  s.rod(e * 0.236, 0.892, 0.032, e * 0.222, 0.858, 0.054, 0.0125, 0.0108, 8).rod(e * 0.222, 0.858, 0.054, e * 0.208, 0.832, 0.05, 0.0108, 0.0085, 8);
}

function weapon(s: Shape, kind: Look['weapon'], accent: C3): void {
  s.on(H.TOOL);
  const x = -0.226;
  const y = 0.822;
  const z = 0.008;
  if (kind === 'sword') {
    // Arming sword, laid along +Z from the fist.
    s.paint([58, 40, 30], L.LEATHER).rod(x, y, z - 0.062, x, y, z + 0.058, 0.0125, 0.0135, 10);
    s.paint([150, 142, 120], L.METAL).ball(x, y, z - 0.082, 0.022, 0.022, 0.013, 14, 10);
    s.loft([{ x, y: y - 0.092, z: z + 0.066, a: 0.006, b: 0.007 }, { x, y, z: z + 0.062, a: 0.0085, b: 0.011 }, { x, y: y + 0.092, z: z + 0.066, a: 0.006, b: 0.007 }], { seg: 8, capStart: true, capEnd: true });
    s.paint([176, 180, 184], L.METAL);
    const blade = (d: number, w: number): Ring => ({ x, y, z: z + d, a: 0.0042 * (w / 0.026), b: w });
    s.loft([blade(0.07, 0.026), blade(0.3, 0.0235), blade(0.6, 0.02), blade(0.76, 0.0165), blade(0.84, 0.008), blade(0.868, 0.0008)], { seg: 8, sq: 1.25 });
  } else if (kind === 'sickle') {
    s.paint([84, 62, 44], L.WOOD).rod(x, y, z - 0.07, x, y, z + 0.09, 0.0125, 0.0145, 10);
    s.paint([152, 154, 152], L.METAL);
    const rings: Ring[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * 2.7;
      rings.push({ x, y: y + 0.0 + (1 - Math.cos(a)) * 0.115, z: z + 0.09 + Math.sin(a) * 0.13 + 0.02 * i / 12, a: 0.0035 * (1 - i / 14), b: 0.0175 * (1 - (i / 12.4) ** 2) + 0.001 });
    }
    s.loft(rings, { seg: 8, sq: 1.4 });
  } else if (kind === 'staff' || kind === 'hook') {
    const lean = kind === 'staff' ? 0.0165 : 0.0155;
    s.paint([92, 70, 50], L.BARK, 1.1);
    const pole: Ring[] = [];
    for (let i = 0; i <= 10; i++) pole.push({ x: x + Math.sin(i * 1.3) * 0.004, y: y - 1.0 + i * 0.19, z: z + Math.cos(i * 1.7) * 0.004, a: lean * (1 - i * 0.02), b: lean * (1 - i * 0.02) });
    s.loft(pole, { seg: 10, capStart: true, capEnd: true });
    s.paint([112, 100, 84], L.METAL).rod(x, y - 1.02, z, x, y - 0.94, z, 0.009, 0.0185, 10);
    s.paint([60, 44, 34], L.LEATHER).rod(x, y - 0.09, z, x, y + 0.1, z, 0.0185, 0.0185, 10);
    if (kind === 'staff') {
      s.paint([124, 112, 88], L.METAL);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const c = Math.cos(a);
        const d = Math.sin(a);
        s.rod(x, y + 0.88, z, x + c * 0.04, y + 0.95, z + d * 0.04, 0.006, 0.005).rod(x + c * 0.04, y + 0.95, z + d * 0.04, x + c * 0.018, y + 1.05, z + d * 0.018, 0.005, 0.003);
      }
      s.paint([146, 126, 206], L.PLAIN).lit(1.6).ball(x, y + 0.965, z, 0.02, 0.036, 0.02, 10, 8, (a, b, c) => 1 - 0.12 * Math.abs(Math.sin(a * 5) * Math.cos(c * 5 + b)));
    } else {
      s.paint([128, 126, 122], L.METAL).rod(x, y + 0.84, z, x, y + 0.98, z, 0.02, 0.0135, 10).loft([{ x, y: y + 0.97, z, a: 0.0135, b: 0.0135 }, { x, y: y + 1.04, z, a: 0.0085, b: 0.014 }, { x, y: y + 1.13, z, a: 0.0006, b: 0.001 }], { seg: 8 });
      const hook: Ring[] = [];
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * 3.0;
        hook.push({ x, y: y + 0.92 + Math.sin(a) * 0.055 - i * 0.006, z: z + (1 - Math.cos(a)) * 0.062, a: 0.0085 * (1 - i / 12), b: 0.0095 * (1 - i / 11.5) });
      }
      s.loft(hook, { seg: 8 });
      s.paint(accent, L.CLOTH).rod(x, y + 0.78, z, x, y + 0.83, z, 0.0185, 0.0185, 10);
      for (let i = 0; i < 3; i++) s.leaf(x, y + 0.8, z, i * 2.1, -0.9, 0.17, 0.026, 0.6, 3);
    }
  }
}

export interface HumanSpec extends Look, Face { folk: Folk }

export function humanGeometry(o: HumanSpec): BufferGeometry {
  const s = new Shape();
  const dead = o.folk === 'hollowed';
  const salt = o.folk === 'salt';
  const plate = o.folk === 'graft' || o.weapon === 'sword';
  const wash = (c: C3): C3 => (salt ? mixC(c, [204, 198, 186], 0.85) : dead ? mixC(mulC(c, 0.7), [92, 94, 88], 0.45) : c);
  const mantle = wash(MANTLES[o.mantle]?.c ?? [90, 84, 74]);
  const accent = wash(ACCENTS[o.accent]?.c ?? [118, 46, 40]);
  const seed = o.seed;
  const shirt = wash(mixC(LINEN, mantle, 0.25));
  const tunic = wash(mixC(mulC(mantle, 0.82), [86, 74, 60], 0.35));
  const trouser = wash(mixC([72, 66, 58], mantle, 0.2));
  const leather = wash(LEATHER);
  const dark = wash(DARK);
  const hair = wash(([[58, 42, 30], [34, 27, 23], [104, 78, 50], [122, 116, 106], [92, 52, 32]] as const)[Math.floor(hash2(seed, 2, 9) * 5)] ?? [58, 42, 30]);
  const wide = o.build === 0 ? 0.93 : o.build === 2 ? 1.1 : 1;
  const k = o.build === 0 ? 0.92 : o.build === 2 ? 1.1 : 1;
  const plume = pleat(9, [0, 0.01, 0.015, 0.02, 0.02, 0.02, 0.015, 0.01], seed);

  s.shade(0, 0.5, 0.62);
  leg(s, 1, trouser, dark, k, seed);
  leg(s, -1, trouser, dark, k, seed + 4);
  s.noShade();

  /* torso */
  s.paint(tunic, L.CLOTH).loft([
    { y: 0.95, a: 0.163 * wide, b: 0.122 * k, bone: H.HIPS }, { y: 1.02, a: 0.153 * wide, b: 0.115 * k, bone: H.HIPS, bone2: H.SPINE, w: 0.4 },
    { y: 1.1, a: 0.151 * wide, b: 0.112 * k, bone: H.SPINE }, { y: 1.19, z: 0.004, a: 0.164 * wide, b: 0.12 * k, bone: H.SPINE, bone2: H.CHEST, w: 0.5 },
    { y: 1.29, z: 0.006, a: 0.179 * wide, b: 0.129 * k, bone: H.CHEST }, { y: 1.38, z: 0, a: 0.182 * wide, b: 0.122 * k, bone: H.CHEST },
    { y: 1.44, z: -0.008, a: 0.158 * wide, b: 0.1 * k, bone: H.CHEST }, { y: 1.485, z: -0.012, a: 0.092, b: 0.076, bone: H.CHEST }, { y: 1.515, z: -0.012, a: 0.066, b: 0.067, bone: H.NECK },
  ], { seg: 32, sq: 2.35, fold: plume });
  s.paint(shirt, L.CLOTH).loft([{ y: 1.485, z: -0.01, a: 0.078, b: 0.076, bone: H.CHEST }, { y: 1.525, z: -0.01, a: 0.068, b: 0.07, bone: H.NECK }, { y: 1.535, z: -0.01, a: 0.062, b: 0.064, bone: H.NECK }], { seg: 22 });
  // Skirt of the tunic: it follows each thigh on its own side.
  s.shade(0.5, 0.95, 0.62).paint(tunic, L.CLOTH);
  const ragged = dead ? 0.16 : 0.0;
  s.loft([
    { y: 1.0, a: 0.157 * wide, b: 0.119 * k }, { y: 0.93, a: 0.17 * wide, b: 0.13 * k }, { y: 0.84, a: 0.184 * wide, b: 0.144 * k }, { y: 0.74, a: 0.196 * wide, b: 0.158 * k }, { y: 0.63, a: 0.206 * wide, b: 0.17 * k }, { y: 0.622, a: 0.202 * wide, b: 0.166 * k },
  ], {
    seg: 48, sq: 2.2, fold: (a, i) => pleat(11, [0, 0.015, 0.035, 0.055, 0.075, 0.075], seed)(a, i) - (i >= 4 ? ragged * hash2(Math.round(a * 8), 3, seed) : 0),
    rig: (a, i) => {
      const side = Math.cos(a);
      const w = [0, 0.12, 0.42, 0.62, 0.74, 0.74][i] as number;
      return [H.HIPS, side >= 0 ? H.THIGH_L : H.THIGH_R, w * Math.min(1, Math.abs(side) * 2.4 + 0.12)];
    },
  });
  s.noShade();
  // Accent sash hanging from the belt
  s.paint(accent, L.CLOTH).loft([
    { x: -0.05, y: 1.0, z: 0.125 * k, a: 0.034, b: 0.007, bone: H.HIPS }, { x: -0.052, y: 0.88, z: 0.152 * k, a: 0.037, b: 0.007, bone: H.HIPS, bone2: H.THIGH_R, w: 0.45 },
    { x: -0.055, y: 0.76, z: 0.172 * k, a: 0.041, b: 0.007, bone: H.HIPS, bone2: H.THIGH_R, w: 0.65 }, { x: -0.056, y: 0.665, z: 0.184 * k, a: 0.043, b: 0.006, bone: H.HIPS, bone2: H.THIGH_R, w: 0.75 },
  ], { seg: 12, sq: 3, capEnd: true });
  // Belt, buckle, pouch, knife
  s.on(H.HIPS).paint(leather, L.LEATHER).loft([
    { y: 0.985, a: 0.158 * wide, b: 0.119 * k }, { y: 0.988, a: 0.166 * wide, b: 0.127 * k }, { y: 1.028, a: 0.164 * wide, b: 0.125 * k }, { y: 1.031, a: 0.154 * wide, b: 0.116 * k },
  ], { seg: 32, sq: 2.35 });
  s.paint(wash([150, 128, 84]), L.METAL).box(0.0, 0.986, 0.127 * k, 0.05, 0.046, 0.012);
  s.paint(leather, L.LEATHER, 1.15).push(-0.152 * wide, 0.905, 0.045, -1.05).box(0, 0, 0, 0.1, 0.095, 0.05, 0.92).box(0, 0.05, 0.004, 0.106, 0.05, 0.054, 0.96).pop();
  s.paint(dark, L.LEATHER).rod(-0.11 * wide, 0.985, -0.105, -0.155 * wide, 0.8, -0.13, 0.016, 0.009, 8);
  // Strap across the chest and the satchel it carries
  if (!plate && !dead && !salt) {
    const strap: Ring[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      strap.push({ x: 0.13 - t * 0.275, y: 1.45 - t * 0.42, z: 0.076 + Math.sin(t * Math.PI) * 0.055 * Math.min(1, 0.35 + t * 1.3) + t * 0.002, a: 0.02, b: 0.006, bone: i < 5 ? H.CHEST : H.SPINE });
    }
    s.paint(leather, L.LEATHER).loft(strap, { seg: 8, sq: 3 });
  }
  if (plate) {
    // Mail shirt under a plain breastplate
    s.paint(IRON, L.METAL, dead ? 0.6 : 0.95).loft([
      { y: 1.09, z: 0.004, a: 0.158 * wide, b: 0.122 * k, bone: H.SPINE }, { y: 1.12, z: 0.008, a: 0.163 * wide, b: 0.133 * k, bone: H.SPINE, bone2: H.CHEST, w: 0.5 }, { y: 1.24, z: 0.014, a: 0.18 * wide, b: 0.148 * k, bone: H.CHEST },
      { y: 1.35, z: 0.01, a: 0.188 * wide, b: 0.143 * k, bone: H.CHEST }, { y: 1.42, z: 0, a: 0.166 * wide, b: 0.118 * k, bone: H.CHEST }, { y: 1.47, z: -0.008, a: 0.108, b: 0.088, bone: H.CHEST },
    ], { seg: 32, sq: 2.3, fold: (a) => 1 + 0.035 * Math.max(0, Math.sin(a)) ** 24 });
  }

  arm(s, 1, shirt, leather, leather, k, seed, plate);
  arm(s, -1, shirt, leather, leather, k, seed + 9, plate);

  /* mantle over the shoulders, and the cloak behind */
  const kb = plate ? k * 1.17 : k;
  const hoodUp = o.hood === 0 || o.hood === 1;
  if (!salt || hash2(seed, 8, 1) > 0.4) {
    s.paint(mantle, L.CLOTH).loft([
      { y: 1.545, z: -0.012, a: 0.072, b: 0.074, bone: H.NECK }, { y: 1.515, z: -0.012, a: 0.094, b: 0.09, bone: H.CHEST }, { y: 1.485, z: -0.014, a: 0.17 * wide, b: 0.116 * kb, bone: H.CHEST },
      { y: 1.445, z: -0.014, a: 0.252 * wide, b: 0.142 * kb }, { y: 1.38, z: -0.012, a: 0.281 * wide, b: 0.16 * kb }, { y: 1.29, z: -0.008, a: 0.289 * wide, b: 0.175 * kb }, { y: 1.215, z: -0.006, a: 0.287 * wide, b: 0.184 * kb }, { y: 1.208, z: -0.006, a: 0.281 * wide, b: 0.178 * kb },
    ], {
      seg: 56, sq: 2.1, fold: (a, i) => pleat(8, [0, 0.01, 0.012, 0.016, 0.03, 0.05, 0.065, 0.065], seed)(a, i) - (dead && i > 5 ? 0.13 * hash2(Math.round(a * 9), 5, seed) : 0),
      rig: (a, i) => {
        if (i < 3) return null;
        const c = Math.cos(a);
        return [H.CHEST, c >= 0 ? H.ARM_L : H.ARM_R, ([0.12, 0.3, 0.4, 0.42, 0.42][i - 3] as number) * Math.max(0, Math.abs(c) * 1.5 - 0.5)];
      },
    });
    // Woven border along the hem in the wearer's accent
    s.paint(accent, L.CLOTH, 0.95).loft([{ y: 1.236, z: -0.006, a: 0.2885 * wide, b: 0.185 * kb }, { y: 1.215, z: -0.006, a: 0.2905 * wide, b: 0.1875 * kb }], {
      seg: 56, sq: 2.1, fold: pleat(8, [0.065, 0.065], seed),
      rig: (a) => [H.CHEST, Math.cos(a) >= 0 ? H.ARM_L : H.ARM_R, 0.42 * Math.max(0, Math.abs(Math.cos(a)) * 1.5 - 0.5)],
    });
    // Clasp
    s.on(H.CHEST).paint(wash([168, 142, 86]), L.METAL).ball(0, 1.468, 0.108 * kb, 0.019, 0.019, 0.008, 16, 8);
    const tail = dead ? 0.2 : 0.05;
    s.shade(0.3, 1.1, 0.68).paint(mantle, L.CLOTH, 0.92);
    const rows: readonly (readonly [number, number, number, number, number, number, number])[] = [
      [1.44, -0.02, 0.158, 0.092, H.CHEST, H.CHEST, 0], [1.32, -0.03, 0.192, 0.118, H.CHEST, H.CAPE, 0.12], [1.15, -0.04, 0.23, 0.152, H.CAPE, H.CAPE, 0], [0.98, -0.045, 0.246, 0.162, H.CAPE, H.CAPE2, 0.4],
      [0.78, -0.05, 0.262, 0.17, H.CAPE2, H.CAPE2, 0], [0.58, -0.055, 0.277, 0.178, H.CAPE2, H.CAPE2, 0], [0.4, -0.058, 0.29, 0.186, H.CAPE2, H.CAPE2, 0], [0.392, -0.058, 0.285, 0.182, H.CAPE2, H.CAPE2, 0],
    ];
    s.loft(rows.map(([y, z, a, b, bone, bone2, w]) => ({ y, z, a: a * wide, b: b * k, bone, bone2, w })), {
      seg: 44, from: Math.PI * 0.97, to: Math.PI * 2.03,
      fold: (a, i) => pleat(12, [0, 0.02, 0.04, 0.06, 0.08, 0.095, 0.11, 0.11], seed + 3)(a, i) - (i > 5 ? tail * hash2(Math.round(a * 7), 9, seed) : 0),
    });
    s.noShade();
  }

  /* head and headgear */
  const beard = !o.soft && (o.build === 2 ? hash2(seed, 7, 2) > 0.2 : hash2(seed, 7, 2) > 0.72);
  const wb = o.build === 0 ? 0.95 : o.build === 2 ? 1.05 : 1;
  head(s, seed, o.folk, hair, { hair: o.hood !== 3, beard: beard && !dead && !salt, bun: o.soft && (o.hood === 2 || o.hood === 4) }, wb, o.soft);
  s.on(H.HEAD);
  if (hoodUp) {
    const deep = o.hood === 1 ? 0.045 : 0;
    // A tube of cloth from the brow to the nape, open beneath where it meets the mantle.
    const cloth: Ring[] = [
      { y: 1.672, z: 0.082 + deep, a: 0.098, b: 0.136 }, { y: 1.674, z: 0.09 + deep, a: 0.105, b: 0.144 }, { y: 1.676, z: 0.07 + deep * 0.8, a: 0.112, b: 0.15 }, { y: 1.678, z: 0.02, a: 0.119, b: 0.153 },
      { y: 1.672, z: -0.045, a: 0.12, b: 0.15 }, { y: 1.655, z: -0.1, a: 0.107, b: 0.138 }, { y: 1.628, z: -0.142, a: 0.079, b: 0.112 }, { y: 1.6, z: -0.166, a: 0.04, b: 0.07 }, { y: 1.588, z: -0.174, a: 0.004, b: 0.01 },
    ];
    const f = (a: number, i: number): number => 1 + 0.02 * Math.sin(a * 7 + i * 0.9 + seed) + 0.028 * Math.max(0, Math.sin(a)) ** 10 * (i < 6 ? 1 : 0);
    s.paint(mantle, L.CLOTH, 0.97).loft(cloth, { seg: 40, from: -Math.PI / 2 + 0.42, to: Math.PI * 1.5 - 0.42, fold: f });
    s.paint(accent, L.CLOTH, 0.9).loft([{ y: 1.6735, z: 0.0915 + deep, a: 0.1055, b: 0.1445 }, { y: 1.675, z: 0.077 + deep, a: 0.1115, b: 0.1505 }], { seg: 40, from: -Math.PI / 2 + 0.42, to: Math.PI * 1.5 - 0.42, fold: (a) => f(a, 1.5) + 0.006 });
    // Gathered cloth round the throat
    s.paint(mantle, L.CLOTH, 0.9).loft([
      { y: 1.5, z: 0.0, a: 0.125, b: 0.112, bone: H.CHEST }, { y: 1.535, z: 0.004, a: 0.122, b: 0.112, bone: H.NECK }, { y: 1.565, z: 0.002, a: 0.108, b: 0.104, bone: H.HEAD, bone2: H.NECK, w: 0.5 }, { y: 1.585, z: -0.004, a: 0.09, b: 0.09, bone: H.HEAD },
    ], { seg: 40, fold: pleat(7, [0.03, 0.06, 0.05, 0.03], seed + 5) });
  } else if (o.hood === 2) {
    s.paint(mulC(accent, 0.8), L.CLOTH).ball(0, 1.735, -0.008, 0.096 * wb, 0.075, 0.112, 32, 18, (x, y, z) => (y < -0.2 ? 0.98 : 1 + 0.05 * fbm(x * 4 + 9, z * 4, seed, 2) + 0.06 * g2(x - 0.4, y - 0.7, 0.4, 0.3)));
    s.paint(mulC(accent, 0.62), L.CLOTH).loft([{ y: 1.69, z: -0.004, a: 0.09 * wb, b: 0.108 }, { y: 1.692, z: -0.004, a: 0.1 * wb, b: 0.118 }, { y: 1.725, z: -0.006, a: 0.101 * wb, b: 0.119 }, { y: 1.73, z: -0.006, a: 0.093 * wb, b: 0.11 }], { seg: 32 });
  } else if (o.hood === 3) {
    // Conical helm with a nasal, over a mail coif
    s.paint([104, 106, 108], L.SCALE, 0.9).ball(0, 1.666, 0.0, 0.088, 0.13, 0.108, 32, 22, (x, y, z) => (z > 0.3 && y < 0.35 && Math.abs(x) < 0.62 && y > -0.62 ? 0.84 : 1));
    s.loft([{ y: 1.6, a: 0.076, b: 0.082, bone: H.HEAD }, { y: 1.54, z: -0.006, a: 0.095, b: 0.092, bone: H.NECK }, { y: 1.49, z: -0.01, a: 0.145, b: 0.12, bone: H.CHEST }], { seg: 32 });
    s.on(H.HEAD).paint(IRON, L.METAL).loft([
      { y: 1.705, z: 0.0, a: 0.09, b: 0.11 }, { y: 1.705, z: 0.0, a: 0.097, b: 0.117 }, { y: 1.74, z: 0.0, a: 0.096, b: 0.115 }, { y: 1.785, z: -0.002, a: 0.082, b: 0.098 }, { y: 1.825, z: -0.004, a: 0.057, b: 0.067 }, { y: 1.855, z: -0.006, a: 0.027, b: 0.031 }, { y: 1.868, z: -0.006, a: 0.004, b: 0.004 },
    ], { seg: 32 });
    s.paint(mulC(IRON, 0.82), L.METAL).loft([{ y: 1.7, a: 0.099, b: 0.119 }, { y: 1.726, a: 0.099, b: 0.119 }], { seg: 32 });
    s.box(0, 1.632, 0.127, 0.017, 0.085, 0.007, 1.3).box(0, 1.71, 0.118, 0.03, 0.04, 0.012, 0.7);
  }
  if (o.folk === 'graft') {
    // Someone else's bones, driven in under the plates.
    s.paint([176, 164, 138], L.BONE);
    for (let i = 0; i < 7; i++) {
      const e = i % 2 ? 1 : -1;
      const y = 1.18 + i * 0.045;
      s.on(H.CHEST).rod(e * 0.1, y, -0.1, e * (0.24 + i * 0.012), y + 0.12, -0.2, 0.018, 0.013, 8).rod(e * (0.24 + i * 0.012), y + 0.12, -0.2, e * (0.3 + i * 0.012), y + 0.3, -0.12, 0.013, 0.003, 8);
    }
    s.on(H.FORE_R).loft([{ x: -0.235, y: 1.0, z: 0.02, a: 0.022, b: 0.03 }, { x: -0.235, y: 0.8, z: 0.05, a: 0.017, b: 0.034 }, { x: -0.23, y: 0.55, z: 0.1, a: 0.01, b: 0.028 }, { x: -0.225, y: 0.36, z: 0.17, a: 0.001, b: 0.002 }], { seg: 10, sq: 1.5 });
    s.on(H.HEAD).paint([214, 120, 60], L.PLAIN).lit(3);
    for (const e of [-1, 1]) s.ball(e * 0.031, 1.6665, 0.079, 0.0075, 0.0045, 0.0055, 10, 8);
  }
  if (dead) {
    s.on(H.HEAD).paint([170, 196, 160], L.PLAIN).lit(0.7);
    for (const e of [-1, 1]) s.ball(e * 0.0305, 1.666, 0.0785, 0.0034, 0.0034, 0.0026, 10, 8);
  }
  if (o.folk === 'living') weapon(s, o.weapon, accent);
  if (o.weapon === 'sword' && o.folk === 'living') {
    // Round shield on the left forearm
    s.on(H.FORE_L).push(0.287, 1.03, 0.0, Math.PI / 2, 0, 0);
    s.paint(accent, L.WOOD).loft([{ y: 0, z: -0.012, a: 0.262, b: 0.262 }, { y: 0, z: 0.002, a: 0.264, b: 0.264 }, { y: 0, z: 0.03, a: 0.18, b: 0.18 }, { y: 0, z: 0.042, a: 0.075, b: 0.075 }, { y: 0, z: 0.044, a: 0.001, b: 0.001 }], { seg: 40, capStart: true });
    s.paint(IRON, L.METAL).loft([{ y: 0, z: -0.014, a: 0.252, b: 0.252 }, { y: 0, z: -0.014, a: 0.274, b: 0.274 }, { y: 0, z: 0.008, a: 0.274, b: 0.274 }, { y: 0, z: 0.012, a: 0.25, b: 0.25 }], { seg: 40 });
    s.ball(0, 0, 0.045, 0.066, 0.066, 0.045, 20, 12);
    for (let i = 0; i < 8; i++) s.ball(Math.cos(i * 0.785) * 0.262, Math.sin(i * 0.785) * 0.262, 0.012, 0.009, 0.009, 0.006, 8, 6);
    s.pop();
  }
  return s.build(true);
}

/** Belt lantern, hung on its own bone. Separate so the glass can go dark. */
export function lanternGeometry(hex: number, lit: boolean): BufferGeometry {
  const s = new Shape();
  const glass: C3 = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  s.paint([92, 82, 66], L.METAL).loft([{ y: -0.165, a: 0.006, b: 0.006 }, { y: -0.164, a: 0.04, b: 0.04 }, { y: -0.15, a: 0.04, b: 0.04 }, { y: -0.148, a: 0.03, b: 0.03 }], { seg: 16 });
  s.loft([{ y: -0.066, a: 0.034, b: 0.034 }, { y: -0.064, a: 0.042, b: 0.042 }, { y: -0.05, a: 0.028, b: 0.028 }, { y: -0.036, a: 0.014, b: 0.014 }, { y: -0.03, a: 0.012, b: 0.012 }], { seg: 16, capEnd: true });
  for (let i = 0; i < 4; i++) {
    const a = i * 1.571 + 0.785;
    s.rod(Math.cos(a) * 0.034, -0.15, Math.sin(a) * 0.034, Math.cos(a) * 0.034, -0.063, Math.sin(a) * 0.034, 0.0028);
  }
  const ring: Ring[] = [];
  for (let i = 0; i <= 14; i++) ring.push({ x: Math.cos((i / 14) * 6.283) * 0.018, y: -0.014 + Math.sin((i / 14) * 6.283) * 0.018, a: 0.0025, b: 0.0025 });
  s.loft(ring, { seg: 6 });
  s.paint(lit ? glass : [48, 44, 38], L.PLAIN).lit(lit ? 5 : 0).loft([{ y: -0.149, a: 0.026, b: 0.026 }, { y: -0.11, a: 0.03, b: 0.03 }, { y: -0.066, a: 0.024, b: 0.024 }], { seg: 14 });
  return s.build();
}

/* ------------------------------------------------------------------ movement */

export interface HumanPose {
  speed: number;
  crouch: boolean;
  /** 0..1 through each part of a blow; -1 when idle. */
  wind: number;
  hit: number;
  recover: number;
  cast: boolean;
  down: boolean;
  /** Carries a pole upright. */
  pole: boolean;
  shamble: boolean;
  t: number;
  still: boolean;
}
export const newPose = (): HumanPose => ({ speed: 0, crouch: false, wind: -1, hit: -1, recover: -1, cast: false, down: false, pole: false, shamble: false, t: 0, still: false });

const THIGH = 0.42;
const SHIN = 0.415;

export function poseHuman(r: Rig, p: HumanPose, dt: number): void {
  const v = p.speed;
  const go = Math.min(1, v / 1.1);
  const run = Math.min(1, Math.max(0, (v - 2.2) / 2.6));
  const stride = p.shamble ? 1.15 : p.crouch ? 1.25 : 1.35 + run * 1.35;
  r.phase += ((v * dt) / stride) * Math.PI * 2;
  const s = Math.sin(r.phase);
  const c = Math.cos(r.phase);
  const idle = p.still ? 0 : 1 - go;
  const breath = Math.sin(p.t * 1.55 + r.scratch) * idle;
  const sway = Math.sin(p.t * 0.53 + r.scratch * 2) * idle;
  const amp = go * (p.shamble ? 0.34 : p.crouch ? 0.42 : 0.42 + run * 0.34);
  const knee = go * (p.shamble ? 0.45 : 0.85 + run * 0.95);
  const low = p.crouch ? 1 : 0;

  // Legs
  const tl = -s * amp - low * 0.95 - run * 0.1;
  const tr = s * amp - low * 0.72 - run * 0.1;
  const kl = 0.07 + Math.max(0, c) ** 1.3 * knee + Math.max(0, -s) * run * 0.35 + low * 1.35;
  const kr = 0.07 + Math.max(0, -c) ** 1.3 * knee + Math.max(0, s) * run * 0.35 + low * 1.25;
  const stand = 1 - go;
  r.set(H.THIGH_L, tl - 0.05 * stand, 0.1 * stand, 0.045 * stand);
  r.set(H.THIGH_R, tr + 0.04 * stand, -0.16 * stand, -0.055 * stand);
  r.set(H.SHIN_L, kl);
  r.set(H.SHIN_R, kr);
  const flat = (a: number, lift: number): number => Math.max(-0.5, Math.min(0.75, -a + lift));
  r.set(H.FOOT_L, flat(tl + kl, Math.max(0, c) * 0.45 * go));
  r.set(H.FOOT_R, flat(tr + kr, Math.max(0, -c) * 0.45 * go));
  // Drop the hips until the lower foot meets the ground.
  const reach = Math.max(THIGH * Math.cos(tl) + SHIN * Math.cos(tl + kl), THIGH * Math.cos(tr) + SHIN * Math.cos(tr + kr));
  r.lift.y = reach - (THIGH + SHIN) + run * go * 0.035 * Math.abs(c) + breath * 0.002;
  r.lift.x = sway * 0.012 + go * c * 0.012;
  r.lift.z = 0;

  // Trunk
  const lean = go * (0.05 + run * 0.17) + low * 0.42 + (p.shamble ? 0.34 : 0);
  r.set(H.HIPS, lean * 0.35, s * 0.09 * go, c * 0.03 * go);
  r.set(H.SPINE, lean * 0.4 + breath * 0.008, -s * 0.07 * go, sway * 0.02);
  r.set(H.CHEST, lean * 0.35 + breath * 0.016, -s * 0.12 * go, -c * 0.02 * go);
  r.set(H.NECK, -lean * 0.35 + (p.shamble ? 0.2 : 0), sway * 0.12, p.shamble ? 0.22 + Math.sin(p.t * 1.1 + r.scratch) * 0.1 : 0);
  r.set(H.HEAD, -lean * 0.4 + breath * 0.012, Math.sin(p.t * 0.31 + r.scratch) * 0.28 * idle, 0);

  // Arms counter the legs
  const bend = 0.22 + go * (0.18 + run * 0.95);
  const swing = go * (0.36 + run * 0.4);
  r.set(H.ARM_L, s * swing + 0.03, 0, 0.1 + run * 0.08);
  r.set(H.FORE_L, -bend - Math.max(0, -s) * 0.25 * go);
  r.set(H.HAND_L, 0, 0, 0);
  if (p.pole) {
    r.set(H.ARM_R, -0.34 - s * swing * 0.22, 0, -0.2);
    r.set(H.FORE_R, -1.12);
  } else {
    r.set(H.ARM_R, -s * swing + 0.03, 0, -0.1 - run * 0.08);
    r.set(H.FORE_R, -bend - Math.max(0, s) * 0.25 * go);
  }
  r.set(H.HAND_R, 0);
  // Tools: a pole stays upright, a blade points forward and down.
  let tool = p.pole ? 1.46 - lean * 1.1 : 0.62;
  if (p.shamble) {
    r.set(H.ARM_L, -0.55 + Math.sin(p.t * 1.3 + r.scratch) * 0.12 + s * 0.12 * go, 0, 0.16);
    r.set(H.ARM_R, -0.25 - s * 0.16 * go, 0, -0.12);
    r.set(H.FORE_L, -0.5);
    r.set(H.FORE_R, -0.35);
  }

  if (p.wind >= 0 || p.hit >= 0 || p.recover >= 0) {
    const w = p.wind >= 0 ? 1 - (1 - p.wind) ** 2 : 1;
    if (p.cast) {
      // Lantern hand rises, then thrusts out.
      const out = p.hit >= 0 || p.recover >= 0 ? 1 : 0;
      const k = p.recover >= 0 ? 1 - p.recover : w;
      r.set(H.ARM_L, (-1.0 - 0.75 * (1 - out)) * k, 0, 0.12);
      r.set(H.FORE_L, (-1.5 + out * 1.3) * k);
      r.set(H.HAND_L, -0.4 * k);
      r.add(H.CHEST, (-0.12 + out * 0.24) * k, (0.22 - out * 0.4) * k);
      r.add(H.HEAD, 0, (-0.1 + out * 0.2) * k);
    } else if (p.hit < 0 && p.recover < 0) {
      r.set(H.ARM_R, -2.25 * w, 0.35 * w, -0.45 * w);
      r.set(H.FORE_R, -1.35 * w);
      r.set(H.ARM_L, -0.75 * w, 0, 0.28 * w);
      r.set(H.FORE_L, -1.1 * w);
      r.add(H.CHEST, -0.14 * w, -0.52 * w);
      r.add(H.SPINE, -0.05 * w, -0.2 * w);
      r.add(H.HEAD, 0, 0.5 * w);
      r.add(H.THIGH_L, -0.32 * w);
      r.add(H.SHIN_L, 0.3 * w);
      tool = p.pole ? 0.9 : 0.1;
    } else {
      const k = p.recover >= 0 ? (1 - p.recover) ** 1.5 : 1;
      r.set(H.ARM_R, -0.85 * k + 0.03, -0.5 * k, 0.55 * k - 0.1);
      r.set(H.FORE_R, -0.25 - 0.25 * (1 - k));
      r.set(H.ARM_L, 0.35 * k, 0, 0.35 * k);
      r.set(H.FORE_L, -0.9 * k);
      r.add(H.CHEST, 0.26 * k, 0.62 * k);
      r.add(H.SPINE, 0.1 * k, 0.26 * k);
      r.add(H.HEAD, -0.2 * k, -0.55 * k);
      r.add(H.THIGH_L, -0.42 * k);
      r.add(H.SHIN_L, 0.42 * k);
      r.add(H.THIGH_R, 0.3 * k);
      tool = p.pole ? 1.3 + 1.0 * k : 0.62 + 0.6 * k;
    }
  }
  r.set(H.TOOL, tool);

  // Cloth lags behind the body.
  const gust = p.still ? 0 : Math.sin(p.t * 1.7 + r.scratch) * 0.035 + Math.sin(p.t * 3.9 + r.scratch) * 0.014;
  r.set(H.CAPE, 0.03 + go * 0.12 + run * 0.4 + gust - lean * 0.5 + low * 0.1, 0, sway * 0.02);
  r.set(H.CAPE2, 0.02 + go * 0.1 + run * 0.28 + gust * 1.8 + Math.sin(r.phase * 2) * 0.05 * go, -s * 0.05 * go, 0);
  r.set(H.LAMP, Math.sin(r.phase * 2 + 0.6) * 0.2 * go + gust * 2 - lean * 0.5, 0, s * 0.12 * go);

  if (p.down) {
    r.lift.y = -0.84;
    r.lift.z = 0.1;
    r.set(H.HIPS, -1.5, 0.1, 0.12);
    r.set(H.SPINE, 0.05, 0.1);
    r.set(H.CHEST, 0.05, 0.12 + breath * 0.02);
    r.set(H.HEAD, 0.05, 0.6);
    r.set(H.THIGH_L, -0.1, 0, 0.18);
    r.set(H.THIGH_R, -0.5, 0, -0.1);
    r.set(H.SHIN_L, 0.12);
    r.set(H.SHIN_R, 0.95);
    r.set(H.FOOT_L, 0.4);
    r.set(H.FOOT_R, 0.3);
    r.set(H.ARM_L, -0.1, 0, 0.95);
    r.set(H.ARM_R, -0.3, 0, -0.55);
    r.set(H.FORE_L, -0.6);
    r.set(H.FORE_R, -0.7);
    r.set(H.CAPE, 0.0);
    r.set(H.CAPE2, 0.0);
    r.set(H.TOOL, 0.1);
  }
  const quick = p.hit >= 0 ? 38 : p.wind >= 0 ? 18 : p.down ? 7 : 16;
  r.settle(dt, quick);
}
