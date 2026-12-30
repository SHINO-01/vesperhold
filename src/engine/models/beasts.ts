/** Creatures. Four-legged ones share a skeleton and a gait; fliers, swimmers and crawlers have their own. */
import type { BufferGeometry } from 'three';
import type { C3 } from '../../game/content/looks.ts';
import type { MobId } from '../../game/content/creatures.ts';
import { hash2 } from '../Prng.ts';
import { L } from '../ProceduralTextures.ts';
import type { BoneDef, Rig } from '../Rig.ts';
import { type Ring, Shape } from '../Shape.ts';

const Q = { HIP: 0, CHEST: 1, NECK: 2, HEAD: 3, JAW: 4, TAIL: 5, TAIL2: 6, FL: 7, FR: 10, BL: 13, BR: 16, WL: 19, WR: 20 } as const;
const mul = (c: C3, k: number): C3 => [c[0] * k, c[1] * k, c[2] * k];

interface Beast {
  /** Height at the withers and length from chest to rump. */
  h: number;
  l: number;
  coat: C3;
  under: C3;
  layer: number;
  /** Trunk from rump to chest: position 0..1, rise, half width, half height, in shares of h. */
  trunk: readonly (readonly [number, number, number, number])[];
  /** Neck: length, lift angle, root radius, tip radius. */
  neck: readonly [number, number, number, number];
  /** Skull: length, half width, half height, muzzle share. */
  skull: readonly [number, number, number, number];
  /** Leg radius at the top and at the cannon. */
  leg: readonly [number, number];
  foot: 'hoof' | 'paw' | 'claw';
  /** Tail length and root radius. */
  tail: readonly [number, number];
  eye: C3;
  eyeGlow: number;
}

const BEASTS: Partial<Record<MobId, Beast>> = {
  ashStag: { h: 1.28, l: 1.25, coat: [116, 104, 92], under: [156, 146, 130], layer: L.FUR, trunk: [[0, 0, 0.03, 0.05], [0.04, 0, 0.13, 0.17], [0.2, 0.01, 0.17, 0.2], [0.45, -0.02, 0.165, 0.195], [0.7, -0.02, 0.18, 0.225], [0.9, -0.01, 0.15, 0.22], [1, 0.02, 0.09, 0.14]], neck: [0.5, 0.86, 0.19, 0.105], skull: [0.4, 0.084, 0.1, 0.5], leg: [0.1, 0.027], foot: 'hoof', tail: [0.16, 0.035], eye: [24, 18, 14], eyeGlow: 0 },
  dredgeHound: { h: 0.88, l: 1.0, coat: [66, 62, 64], under: [92, 84, 82], layer: L.FUR, trunk: [[0, 0, 0.03, 0.04], [0.04, 0, 0.1, 0.13], [0.2, 0.02, 0.13, 0.17], [0.42, 0.05, 0.12, 0.15], [0.68, 0, 0.18, 0.26], [0.88, 0, 0.17, 0.25], [1, 0.03, 0.1, 0.16]], neck: [0.29, 0.42, 0.185, 0.125], skull: [0.36, 0.105, 0.105, 0.5], leg: [0.095, 0.034], foot: 'paw', tail: [0.62, 0.045], eye: [178, 142, 244], eyeGlow: 2.6 },
  hollowBoar: { h: 0.98, l: 1.25, coat: [82, 66, 54], under: [104, 88, 74], layer: L.FUR, trunk: [[0, -0.02, 0.04, 0.05], [0.05, 0, 0.17, 0.22], [0.25, 0, 0.23, 0.28], [0.5, 0.02, 0.25, 0.31], [0.75, 0.07, 0.25, 0.35], [0.92, 0.04, 0.2, 0.3], [1, 0, 0.13, 0.2]], neck: [0.26, 0.05, 0.27, 0.2], skull: [0.56, 0.155, 0.17, 0.55], leg: [0.12, 0.042], foot: 'hoof', tail: [0.28, 0.024], eye: [34, 22, 18], eyeGlow: 0 },
  boneMule: { h: 1.32, l: 1.35, coat: [146, 138, 124], under: [174, 166, 150], layer: L.FUR, trunk: [[0, 0, 0.03, 0.05], [0.04, 0, 0.14, 0.18], [0.2, 0.01, 0.185, 0.21], [0.48, -0.03, 0.2, 0.23], [0.72, -0.01, 0.185, 0.23], [0.92, 0.01, 0.15, 0.22], [1, 0.02, 0.09, 0.15]], neck: [0.6, 0.72, 0.205, 0.115], skull: [0.52, 0.09, 0.115, 0.55], leg: [0.115, 0.036], foot: 'hoof', tail: [0.55, 0.035], eye: [28, 22, 18], eyeGlow: 0 },
  cinderDrake: { h: 0.86, l: 1.35, coat: [98, 74, 62], under: [146, 112, 84], layer: L.SCALE, trunk: [[0, -0.02, 0.09, 0.1], [0.08, 0, 0.18, 0.2], [0.28, 0.02, 0.24, 0.26], [0.52, 0, 0.27, 0.28], [0.76, 0.02, 0.26, 0.28], [0.93, 0.03, 0.19, 0.22], [1, 0.05, 0.12, 0.15]], neck: [0.46, 0.46, 0.2, 0.125], skull: [0.5, 0.12, 0.11, 0.5], leg: [0.135, 0.062], foot: 'claw', tail: [1.35, 0.13], eye: [255, 146, 60], eyeGlow: 2.4 },
  unbound: { h: 1.24, l: 1.45, coat: [150, 142, 130], under: [120, 108, 116], layer: L.BONE, trunk: [[0, 0, 0.05, 0.06], [0.06, 0, 0.12, 0.13], [0.22, 0.02, 0.09, 0.11], [0.45, 0.04, 0.1, 0.12], [0.7, 0, 0.19, 0.25], [0.9, 0.02, 0.16, 0.22], [1, 0.05, 0.09, 0.12]], neck: [0.78, 0.72, 0.1, 0.065], skull: [0.56, 0.1, 0.1, 0.55], leg: [0.095, 0.044], foot: 'claw', tail: [1.35, 0.07], eye: [186, 146, 255], eyeGlow: 4 },
};

const quadBones = (b: Beast): BoneDef[] => {
  const zB = -b.l * 0.4;
  const zF = b.l * 0.36;
  const nz = Math.cos(b.neck[1]);
  const ny = Math.sin(b.neck[1]);
  const top = b.h * 0.87;
  const x = b.h * (b.trunk[4]?.[2] ?? 0.18) * 0.62;
  const nx = b.l * 0.42 + b.neck[0] * nz;
  const nyy = top + b.h * 0.06 + b.neck[0] * ny;
  const legs = (e: number, z: number, hind: boolean): BoneDef[] => {
    const at = hind ? (e > 0 ? Q.BL : Q.BR) : e > 0 ? Q.FL : Q.FR;
    return hind
      ? [[Q.HIP, e * x, b.h * 0.76, z], [at, e * x, b.h * 0.36, z - b.h * 0.1], [at + 1, e * x, b.h * 0.08, z - b.h * 0.04]]
      : [[Q.CHEST, e * x, b.h * 0.7, z], [at, e * x, b.h * 0.38, z - b.h * 0.02], [at + 1, e * x, b.h * 0.08, z]];
  };
  return [
    [-1, 0, top, zB], [0, 0, top, b.l * 0.12], [1, 0, top + b.h * 0.04, b.l * 0.42], [2, 0, nyy, nx], [3, 0, nyy - b.skull[2] * 0.4, nx + b.skull[0] * 0.1],
    [0, 0, top + b.h * 0.05, -b.l * 0.5], [5, 0, top - b.tail[0] * 0.1, -b.l * 0.5 - b.tail[0] * 0.45],
    ...legs(1, zF, false), ...legs(-1, zF, false), ...legs(1, zB, true), ...legs(-1, zB, true),
    [1, x * 0.8, b.h * 1.02, b.l * 0.22], [1, -x * 0.8, b.h * 1.02, b.l * 0.22],
  ];
};

function quadruped(id: MobId, b: Beast, laden: boolean): BufferGeometry {
  const s = new Shape();
  const bones = quadBones(b);
  const top = b.h * 0.87;
  const grain = (a: number, i: number): number => 1 + (b.layer === L.FUR ? 0.018 * Math.sin(a * 13 + i * 2.1) + 0.012 * Math.sin(a * 29 + i) : 0);
  /* trunk */
  s.shade(b.h * 0.35, b.h * 0.95, 0.6).paint(b.coat, b.layer);
  const trunk: Ring[] = [];
  const pts = b.trunk;
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i] as readonly [number, number, number, number];
    const q = pts[i + 1] as readonly [number, number, number, number];
    for (let k = 0; k < 3; k++) {
      const t = k / 3;
      const e = t * t * (3 - 2 * t);
      const at = p[0] + (q[0] - p[0]) * t;
      const w = Math.min(1, Math.max(0, (at - 0.3) / 0.4));
      trunk.push({ y: top - b.h * 0.12 + (p[1] + (q[1] - p[1]) * e) * b.h, z: (at - 0.5) * b.l, a: (p[2] + (q[2] - p[2]) * e) * b.h, b: (p[3] + (q[3] - p[3]) * e) * b.h, bone: Q.HIP, bone2: Q.CHEST, w });
    }
  }
  const end = pts[pts.length - 1] as readonly [number, number, number, number];
  trunk.push({ y: top - b.h * 0.12 + end[1] * b.h, z: b.l * 0.5, a: end[2] * b.h, b: end[3] * b.h, bone: Q.CHEST });
  s.loft(trunk, { seg: 26, capStart: true, capEnd: true, fold: grain });
  s.noShade();

  /* neck and skull */
  const n0 = bones[Q.NECK] as BoneDef;
  const h0 = bones[Q.HEAD] as BoneDef;
  const neck: Ring[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const r = b.neck[2] + (b.neck[3] - b.neck[2]) * t ** 0.75;
    neck.push({
      y: n0[2] - b.h * 0.15 * (1 - t) ** 1.4 + (h0[2] - n0[2]) * t, z: n0[3] - b.h * 0.14 * (1 - t) + (h0[3] - n0[3]) * t + Math.sin(t * Math.PI) * 0.025, a: r * (0.8 + 0.1 * (1 - t)), b: r * (1.12 + 0.14 * (1 - t)),
      bone: t < 0.2 ? Q.CHEST : Q.NECK, bone2: t < 0.2 ? Q.NECK : Q.HEAD, w: t < 0.2 ? 0.5 : t > 0.75 ? 0.5 : 0,
    });
  }
  s.paint(b.coat, b.layer).loft(neck, { seg: 20, fold: grain });
  const [sl, sw, sh, muzzle] = b.skull;
  const droop = id === 'hollowBoar' ? 0.35 : id === 'cinderDrake' || id === 'unbound' ? 0.12 : id === 'dredgeHound' ? 0.14 : 0.62;
  s.push(0, h0[2], h0[3], 0, droop).on(Q.HEAD);
  const dark = mul(b.coat, 0.55);
  const wide = id === 'hollowBoar' ? 0.62 : id === 'dredgeHound' ? 0.55 : id === 'boneMule' ? 0.72 : 0.58;
  s.loft([
    { y: 0.0, z: -sh * 0.95, a: sw * 0.35, b: sh * 0.4 }, { y: 0.005, z: -sh * 0.55, a: sw * 0.88, b: sh * 0.9 }, { y: 0.01, z: 0, a: sw * 1.05, b: sh * 1.05 }, { y: 0.005, z: sl * 0.18, a: sw, b: sh * 0.98 },
    { y: -sh * 0.02, z: sl * (1 - muzzle) * 0.85, a: sw * 0.82, b: sh * 0.78 }, { y: -sh * 0.08, z: sl * 0.62, a: sw * wide * 0.98, b: sh * 0.6 }, { y: -sh * 0.12, z: sl * 0.85, a: sw * wide * 0.92, b: sh * 0.52, c: mul(b.coat, 0.8) },
    { y: -sh * 0.14, z: sl * 0.96, a: sw * wide * 0.8, b: sh * 0.44, c: dark }, { y: -sh * 0.15, z: sl, a: sw * wide * 0.35, b: sh * 0.2, c: dark },
  ], { seg: 22, capStart: true, capEnd: true, fold: (a, i) => 1 + (i > 1 && i < 5 ? 0.1 * Math.max(0, Math.sin(a)) ** 6 * Math.max(0, Math.abs(Math.cos(a)) * 2) : 0) });
  // Cheek, brow, nostrils
  for (const e of [-1, 1]) {
    s.paint(b.coat, b.layer).ball(e * sw * 0.62, -sh * 0.25, sl * 0.08, sw * 0.5, sh * 0.62, sl * 0.2, 12, 8).ball(e * sw * 0.66, sh * 0.5, sl * 0.2, sw * 0.36, sh * 0.24, sl * 0.12, 10, 6);
    s.paint([18, 14, 13], L.PLAIN).ball(e * sw * wide * 0.5, -sh * 0.02, sl * 0.955, sw * 0.12, sh * 0.09, sl * 0.022, 8, 6);
    s.paint(b.eye, L.PLAIN).lit(b.eyeGlow).ball(e * sw * 0.87, sh * 0.3, sl * 0.23, sw * 0.17, sw * 0.17, sw * 0.2, 12, 8);
  }
  /* jaw */
  s.on(Q.JAW).paint(mul(b.under, 0.85), b.layer).loft([
    { y: -sh * 0.55, z: sl * 0.05, a: sw * 0.7, b: sh * 0.32 }, { y: -sh * 0.62, z: sl * 0.4, a: sw * 0.56, b: sh * 0.24 }, { y: -sh * 0.6, z: sl * 0.72, a: sw * wide * 0.72, b: sh * 0.18 }, { y: -sh * 0.56, z: sl * 0.9, a: sw * wide * 0.42, b: sh * 0.12 },
  ], { seg: 14, capStart: true, capEnd: true });
  const toothy = id === 'dredgeHound' || id === 'cinderDrake' || id === 'unbound';
  if (toothy) {
    s.paint([204, 194, 168], L.BONE);
    for (const e of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        const z = sl * (0.45 + k * 0.085);
        const len = sh * (k === 4 ? 0.62 : 0.3);
        s.on(Q.HEAD).rod(e * sw * wide * (0.86 - k * 0.05), -sh * 0.45, z, e * sw * wide * (0.86 - k * 0.05), -sh * 0.45 - len, z + 0.005, sw * 0.085, 0.001, 5);
        if (k < 5) s.on(Q.JAW).rod(e * sw * wide * (0.66 - k * 0.05), -sh * 0.5, z + 0.012, e * sw * wide * (0.66 - k * 0.05), -sh * 0.5 + len * 0.7, z + 0.014, sw * 0.07, 0.001, 5);
      }
    }
  }
  s.on(Q.HEAD);
  /* ears, horns, antlers */
  if (id === 'ashStag' || id === 'boneMule' || id === 'dredgeHound' || id === 'hollowBoar') {
    const [len, w, out] = id === 'boneMule' ? [0.3, 0.05, 0.25] : id === 'ashStag' ? [0.18, 0.05, 1.0] : id === 'hollowBoar' ? [0.15, 0.06, 0.6] : [0.14, 0.05, 0.45];
    for (const e of [-1, 1]) {
      const ex = e * sw * 0.62;
      const top0 = sh * 0.75;
      const r: Ring[] = [];
      for (let k = 0; k <= 5; k++) {
        const t = k / 5;
        r.push({ x: ex + e * Math.sin(out) * len * t, y: top0 + Math.cos(out) * len * t, z: -sh * 0.25 - t * len * (id === 'boneMule' ? 0.12 : 0.3), a: w * (0.55 + Math.sin(t * 2.6) * 0.5) * (1 - t * 0.55), b: 0.012 * (1 - t * 0.6) + 0.002 });
      }
      s.paint(mul(b.coat, 0.86), b.layer).loft(r, { seg: 10, capEnd: true });
    }
  }
  if (id === 'ashStag') {
    s.paint([172, 158, 130], L.BONE);
    for (const e of [-1, 1]) {
      const beamAt = (t: number): readonly [number, number, number] => [e * (0.04 + Math.sin(t * 2.0) * 0.36), sh * 0.8 + t * 0.78, -0.05 - Math.sin(t * 2.7) * 0.3];
      const r: Ring[] = [];
      for (let k = 0; k <= 9; k++) {
        const p = beamAt(k / 9);
        r.push({ x: p[0], y: p[1], z: p[2], a: 0.023 * (1 - k / 13), b: 0.023 * (1 - k / 13) });
      }
      s.loft(r, { seg: 8, capEnd: true });
      for (const [t, l, f] of [[0.1, 0.24, 1], [0.3, 0.26, 0.9], [0.52, 0.28, 0.6], [0.74, 0.22, 0.2], [0.9, 0.16, -0.3]] as const) {
        const p = beamAt(t);
        s.loft([{ x: p[0], y: p[1], z: p[2], a: 0.016, b: 0.016 }, { x: p[0] + e * l * 0.18, y: p[1] + l * 0.4, z: p[2] + l * 0.5 * f, a: 0.012, b: 0.012 }, { x: p[0] + e * l * 0.16, y: p[1] + l * 0.95, z: p[2] + l * 0.7 * f, a: 0.002, b: 0.002 }], { seg: 7 });
      }
    }
  }
  if (id === 'cinderDrake' || id === 'unbound') {
    s.paint([92, 78, 66], L.BONE);
    for (const e of [-1, 1]) for (const [oy, len, spread] of [[0.6, 0.34, 0.1], [0.2, 0.2, 0.16]] as const) {
      const r: Ring[] = [];
      for (let k = 0; k <= 6; k++) r.push({ x: e * (sw * 0.6 + (k / 6) * spread), y: sh * oy + Math.sin((k / 6) * 1.8) * len * 0.32, z: -sh * 0.4 - (k / 6) * len, a: sw * 0.24 * (1 - k / 6.3), b: sw * 0.24 * (1 - k / 6.3) });
      s.loft(r, { seg: 8 });
    }
  }
  if (id === 'hollowBoar') {
    s.paint([208, 196, 166], L.BONE);
    for (const e of [-1, 1]) s.loft([{ x: e * sw * 0.5, y: -sh * 0.45, z: sl * 0.76, a: 0.021, b: 0.021 }, { x: e * sw * 0.86, y: -sh * 0.2, z: sl * 0.86, a: 0.018, b: 0.018 }, { x: e * sw * 0.96, y: sh * 0.25, z: sl * 0.83, a: 0.011, b: 0.011 }, { x: e * sw * 0.86, y: sh * 0.55, z: sl * 0.76, a: 0.001, b: 0.001 }], { seg: 8 });
  }
  s.pop();

  /* legs */
  const [r0, r1] = b.leg;
  const lizard = b.foot === 'claw' ? 1.25 : 1;
  for (const [at, hind] of [[Q.FL, false], [Q.FR, false], [Q.BL, true], [Q.BR, true]] as const) {
    const A = bones[at] as BoneDef;
    const K = bones[at + 1] as BoneDef;
    const F = bones[at + 2] as BoneDef;
    const x = A[1];
    const e = Math.sign(x);
    const out = lizard > 1 ? e * b.h * 0.05 : 0;
    s.shade(0, b.h * 0.6, 0.66).paint(b.coat, b.layer);
    const fat = hind ? 1.25 : 1;
    s.loft([
      { x: x * 0.72, y: A[2] + b.h * 0.06, z: A[3], a: r0 * 0.55, b: r0 * 1.0 * fat, bone: hind ? Q.HIP : Q.CHEST, bone2: at, w: 0.4 }, { x: x * 0.92, y: A[2] - b.h * 0.04, z: A[3] + (hind ? b.h * 0.03 : 0), a: r0 * 0.82, b: r0 * 1.25 * fat, bone: at },
      { x: x * 1.0 + out * 0.6, y: (A[2] * 0.55 + K[2] * 0.45), z: A[3] + (hind ? b.h * 0.035 : -b.h * 0.005), a: r0 * 0.6, b: r0 * 0.82 * fat, bone: at }, { x: x + out, y: K[2] + b.h * 0.05, z: K[3] + (hind ? b.h * 0.025 : 0), a: r1 * 1.4, b: r1 * 1.75, bone: at, bone2: at + 1, w: 0.35 },
      { x: x + out, y: K[2], z: K[3], a: r1 * 1.35, b: r1 * 1.6, bone: at + 1, bone2: at, w: 0.35 }, { x: x + out, y: (K[2] + F[2]) / 2, z: (K[3] + F[3]) / 2, a: r1, b: r1 * 1.12, bone: at + 1 },
      { x: x + out, y: F[2] + b.h * 0.02, z: F[3], a: r1 * 1.08, b: r1 * 1.25, bone: at + 1, bone2: at + 2, w: 0.4 }, { x: x + out, y: F[2] - b.h * 0.02, z: F[3] + 0.01, a: r1 * 1.1, b: r1 * 1.3, bone: at + 2 },
    ], { seg: 14, fold: grain });
    s.on(at + 2);
    if (b.foot === 'hoof') {
      s.paint([46, 40, 36], L.BONE).loft([{ x: x + out, y: F[2] - b.h * 0.015, z: F[3] + 0.012, a: r1 * 1.05, b: r1 * 1.25 }, { x: x + out, y: 0.0, z: F[3] + 0.03, a: r1 * 1.4, b: r1 * 1.7 }], { seg: 12, capStart: true, capEnd: true });
    } else {
      s.paint(mul(b.coat, 0.8), b.layer).ball(x + out, 0.045, F[3] + 0.045, r1 * 1.5, 0.05, r1 * 2.2, 14, 8);
      for (let k = -1; k <= 1; k++) {
        s.paint(mul(b.coat, 0.78), b.layer).ball(x + out + k * r1 * 0.95, 0.035, F[3] + 0.045 + r1 * 1.6, r1 * 0.55, 0.036, r1 * 0.95, 10, 6);
        s.paint([44, 38, 34], L.BONE).rod(x + out + k * r1 * 1.0, 0.035, F[3] + 0.05 + r1 * 2.3, x + out + k * r1 * 1.15, 0.006, F[3] + 0.05 + r1 * 3.2 * lizard, r1 * 0.24, 0.001, 5);
      }
    }
  }
  s.noShade();

  /* tail */
  const t0 = bones[Q.TAIL] as BoneDef;
  const [tl, tr] = b.tail;
  const tail: Ring[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const heavy = lizard > 1;
    tail.push({ y: t0[2] - (heavy ? b.h * 0.12 + Math.sin(t * 1.5) * b.h * 0.42 : t * tl * 0.75), z: t0[3] + 0.06 - t * tl * (heavy ? 0.95 : 0.55), a: tr * (1 - t * 0.93), b: tr * (1 - t * 0.93), bone: t < 0.45 ? Q.TAIL : Q.TAIL2, bone2: Q.TAIL, w: t >= 0.45 && t < 0.6 ? 0.5 : 0 });
  }
  s.paint(b.coat, b.layer).loft(tail, { seg: 12, capEnd: true });
  if (id === 'boneMule') {
    s.paint([62, 54, 48], L.FUR).on(Q.TAIL2);
    for (let i = 0; i < 40; i++) s.leaf((hash2(i, 1, 4) - 0.5) * 0.03, t0[2] - tl * (0.45 + 0.3 * hash2(i, 2, 4)), t0[3] + 0.06 - tl * (0.33 + 0.22 * hash2(i, 2, 4)), Math.PI + (hash2(i, 3, 4) - 0.5) * 2, -1.1 - hash2(i, 4, 4) * 0.35, 0.22 + hash2(i, 5, 4) * 0.12, 0.024, 0.2, 2);
  }

  /* what makes each one itself */
  if (id === 'dredgeHound') {
    // Ribs through thin hide, ash hackles, fog leaking from the seams
    s.paint([98, 92, 90], L.FUR);
    for (let i = 0; i < 110; i++) {
      const t = i / 109;
      s.on(t > 0.72 ? Q.NECK : Q.CHEST).leaf((hash2(i, 1, 6) - 0.5) * 0.09, top + b.h * 0.075 + (t > 0.72 ? (t - 0.72) * 0.3 : 0), -b.l * 0.2 + t * b.l * 0.78, Math.PI + (hash2(i, 2, 6) - 0.5) * 0.9, 0.42 + hash2(i, 3, 6) * 0.3, 0.09 + hash2(i, 4, 6) * 0.07, 0.03, 0.5, 2);
    }
    s.paint([146, 108, 232], L.PLAIN).lit(1.1);
    for (const e of [-1, 1]) for (let i = 0; i < 4; i++) s.on(Q.CHEST).loft([0, 1, 2, 3, 4].map((k) => ({ x: e * b.h * (0.178 - Math.abs(k - 2) * 0.012), y: top - b.h * 0.02 - k * 0.045, z: b.l * (0.02 + i * 0.075) - k * 0.012, a: 0.004, b: 0.0045 })), { seg: 5 });
  }
  if (id === 'hollowBoar') {
    s.paint([58, 46, 38], L.FUR);
    for (let i = 0; i < 150; i++) {
      const t = i / 149;
      s.on(t > 0.5 ? Q.CHEST : Q.HIP).leaf((hash2(i, 1, 8) - 0.5) * 0.15, top + b.h * (0.11 + Math.sin(t * 2.6) * 0.07), -b.l * 0.34 + t * b.l * 0.8, Math.PI + (hash2(i, 2, 8) - 0.5) * 1.1, 0.5 + hash2(i, 6, 8) * 0.35, 0.08 + hash2(i, 7, 8) * 0.07, 0.024, 0.4, 2);
    }
    // Bracket fungus along one flank
    for (let i = 0; i < 15; i++) {
      const y = top - 0.02 - hash2(i, 3, 8) * 0.3;
      const z = -b.l * 0.28 + hash2(i, 4, 8) * b.l * 0.55;
      const k = 0.03 + hash2(i, 5, 8) * 0.045;
      const e = i % 3 ? 1 : -1;
      s.on(z > 0 ? Q.CHEST : Q.HIP).paint([184, 170, 128], L.SKIN).ball(e * (b.h * 0.235), y, z, k, k * 0.3, k * 1.1, 12, 6).paint([142, 116, 80], L.SKIN).ball(e * (b.h * 0.235), y + k * 0.14, z, k * 0.8, k * 0.28, k * 0.9, 12, 6);
    }
  }
  if (id === 'boneMule') {
    // Upright mane
    s.paint([74, 66, 58], L.FUR);
    for (let i = 0; i < 120; i++) {
      const t = i / 119;
      s.on(Q.NECK).leaf((hash2(i, 1, 3) - 0.5) * 0.035, n0[2] + (h0[2] - n0[2]) * t + 0.055 + (1 - t) * 0.055, n0[3] + (h0[3] - n0[3]) * t - 0.075, Math.PI + (hash2(i, 2, 3) - 0.5) * 1.5, 0.75 + hash2(i, 3, 3) * 0.4, 0.08 + hash2(i, 4, 3) * 0.05, 0.034, 0.5, 2);
    }
    if (laden) {
      s.on(Q.CHEST).paint([108, 78, 56], L.CLOTH).sheet(14, 6, (u, v) => {
        const a = (u - 0.5) * 3.0;
        return [Math.sin(a) * b.h * 0.222, top - b.h * 0.12 + Math.cos(a) * b.h * 0.25, -b.l * 0.26 + v * b.l * 0.5];
      }, 1, 0.7);
      s.paint([118, 92, 62], L.WOOD);
      for (const e of [-1, 1]) {
        s.push(e * (b.h * 0.22 + 0.17), top - 0.24, 0, 0, 0, e * -0.06).box(0, 0, 0, 0.3, 0.32, 0.54).paint([84, 64, 44], L.WOOD);
        for (const y of [0, 0.27]) s.box(0, y, 0.275, 0.33, 0.05, 0.02).box(0, y, -0.275, 0.33, 0.05, 0.02).box(e * 0.155, y, 0, 0.02, 0.05, 0.56);
        s.paint([118, 92, 62], L.WOOD).pop();
      }
      s.paint([136, 124, 98], L.CLOTH).push(0, top + b.h * 0.1, 0, 0, 0, Math.PI / 2).loft([{ y: -0.36, a: 0.03, b: 0.03 }, { y: -0.34, a: 0.1, b: 0.1 }, { y: 0.34, a: 0.1, b: 0.1 }, { y: 0.36, a: 0.03, b: 0.03 }], { seg: 16, capStart: true, capEnd: true, fold: (a, i) => 1 + 0.04 * Math.sin(a * 5 + i) }).pop();
    }
  }
  if (id === 'cinderDrake' || id === 'unbound') {
    s.paint(id === 'unbound' ? [168, 158, 142] : [68, 52, 46], L.BONE);
    for (let i = 0; i < 17; i++) {
      const t = i / 16;
      const k = 0.05 + Math.sin(t * Math.PI) * (id === 'unbound' ? 0.16 : 0.11);
      const z = -b.l * 0.45 + t * b.l * 0.92;
      s.on(t > 0.5 ? Q.CHEST : Q.HIP).rod(0, top + b.h * 0.05, z, 0, top + b.h * 0.12 + k, z - 0.06, 0.03, 0.001, 6);
    }
  }
  if (id === 'cinderDrake') {
    s.paint([255, 118, 44], L.PLAIN).lit(0.9);
    for (let i = 0; i < 16; i++) s.on(Q.CHEST).ball((hash2(i, 1, 5) - 0.5) * 0.18, top - b.h * 0.385 + hash2(i, 2, 5) * 0.03, -0.05 + hash2(i, 3, 5) * b.l * 0.45, 0.016, 0.01, 0.03, 7, 5);
  }
  if (id === 'unbound') {
    // A slaughtered dragon standing in its own bones: open ribs, light where the heart was, rags of wing.
    s.paint([176, 166, 148], L.BONE);
    for (let i = 0; i < 7; i++) for (const e of [-1, 1]) {
      const r: Ring[] = [];
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * 2.5;
        r.push({ x: e * Math.sin(a) * b.h * (0.24 - Math.abs(i - 4) * 0.012), y: top + 0.02 - (1 - Math.cos(a)) * b.h * 0.2, z: -b.l * 0.08 + i * b.l * 0.072 + k * 0.006, a: 0.018 * (1 - k / 9), b: 0.022 * (1 - k / 9) });
      }
      s.on(Q.CHEST).loft(r, { seg: 7, capEnd: true });
    }
    s.paint([156, 112, 250], L.PLAIN).lit(3).on(Q.CHEST).ball(0, top - b.h * 0.16, b.l * 0.16, 0.1, 0.14, 0.19, 14, 10, (x, y, z) => 1 + 0.2 * Math.sin(x * 9 + z * 5) * Math.sin(y * 8));
    for (const [bone, e] of [[Q.WL, 1], [Q.WR, -1]] as const) {
      const w0 = bones[bone] as BoneDef;
      const at = (x: number, y: number, z: number): [number, number, number] => [w0[1] + e * x, w0[2] + y, w0[3] + z];
      const elbow = at(0.45, 0.62, -0.12);
      s.on(bone).paint([168, 156, 138], L.BONE).rod(...at(0, 0, 0), ...elbow, 0.045, 0.034, 9);
      const tips = [at(1.45, 1.0, -0.35), at(1.4, 0.4, -0.85), at(1.0, 0.0, -1.1), at(0.45, -0.1, -1.0)];
      for (const t of tips) s.rod(...elbow, ...t, 0.026, 0.005, 7);
      s.paint([84, 62, 78], L.LEATHER);
      for (let i = 0; i < 3; i++) {
        const p = tips[i] as [number, number, number];
        const q = tips[i + 1] as [number, number, number];
        s.sheet(7, 5, (u, v) => {
          const torn = 1 - 0.34 * hash2(Math.round(u * 7), i, e + 4) * v;
          const k = v * torn;
          const sag = Math.sin(u * Math.PI) * 0.16 * k;
          return [elbow[0] + (p[0] + (q[0] - p[0]) * u - elbow[0]) * k, elbow[1] + (p[1] + (q[1] - p[1]) * u - elbow[1]) * k - sag, elbow[2] + (p[2] + (q[2] - p[2]) * u - elbow[2]) * k];
        }, 0.8, 1);
      }
    }
  }
  return s.build(true);
}

/* ------------------------------------------------------------------ fliers */

const W = { BODY: 0, HEAD: 1, L1: 2, L2: 3, R1: 4, R2: 5, TAIL: 6 } as const;
const flyBones = (k: number): BoneDef[] => [
  [-1, 0, 0, 0], [0, 0, 0.05 * k, 0.1 * k], [0, 0.04 * k, 0.03 * k, 0.03 * k], [2, 0.24 * k, 0.03 * k, 0.03 * k], [0, -0.04 * k, 0.03 * k, 0.03 * k], [4, -0.24 * k, 0.03 * k, 0.03 * k], [0, 0, 0, -0.12 * k],
];
function wing(s: Shape, e: number, outline: readonly (readonly [number, number, number])[], split: number, y: number, z0: number): void {
  // Outline rows run root to tip: span, leading z, trailing z.
  const A = e > 0 ? W.L1 : W.R1;
  const B = e > 0 ? W.L2 : W.R2;
  for (let i = 0; i < outline.length - 1; i++) {
    const p = outline[i] as readonly [number, number, number];
    const q = outline[i + 1] as readonly [number, number, number];
    s.on(p[0] >= split - 1e-6 ? B : A);
    s.sheet(2, 4, (u, v) => {
      const x = p[0] + (q[0] - p[0]) * u;
      const lead = p[1] + (q[1] - p[1]) * u;
      const trail = p[2] + (q[2] - p[2]) * u;
      return [e * x, y + Math.sin(v * Math.PI * 0.8) * 0.012, z0 + lead + (trail - lead) * v];
    }, q[0] - p[0], 0.3);
  }
}

function crow(): BufferGeometry {
  const s = new Shape();
  const c: C3 = [44, 44, 50];
  s.on(W.BODY).paint(c, L.FUR).loft([{ y: 0.0, z: -0.15, a: 0.015, b: 0.015 }, { y: 0.0, z: -0.09, a: 0.05, b: 0.045 }, { y: 0.0, z: 0, a: 0.066, b: 0.066 }, { y: 0.015, z: 0.075, a: 0.055, b: 0.06 }, { y: 0.045, z: 0.12, a: 0.036, b: 0.042 }], { seg: 16, capStart: true, capEnd: true });
  s.on(W.HEAD).ball(0, 0.075, 0.145, 0.037, 0.038, 0.045, 16, 12);
  s.paint([206, 198, 178], L.BONE).loft([{ y: 0.072, z: 0.175, a: 0.017, b: 0.017 }, { y: 0.066, z: 0.21, a: 0.012, b: 0.013 }, { y: 0.054, z: 0.245, a: 0.002, b: 0.003 }], { seg: 8, capEnd: true });
  for (const e of [-1, 1]) {
    s.paint([214, 196, 142], L.PLAIN).lit(0.4).ball(e * 0.029, 0.085, 0.16, 0.007, 0.007, 0.007, 8, 6);
    s.paint(c, L.FUR);
    wing(s, e, [[0.04, 0.03, -0.11], [0.14, 0.055, -0.13], [0.24, 0.05, -0.14], [0.36, 0.02, -0.15], [0.46, -0.04, -0.16], [0.5, -0.1, -0.15]], 0.24, 0.035, 0.03);
    s.paint([30, 30, 35], L.FUR).on(e > 0 ? W.L2 : W.R2);
    for (let i = 0; i < 6; i++) s.leaf(e * (0.29 + i * 0.038), 0.034, -0.09 + i * 0.006, Math.PI - e * (0.1 + i * 0.16), 0, 0.13, 0.032, 0.1, 2);
    s.on(W.BODY).paint([70, 62, 56], L.BONE).rod(e * 0.026, -0.05, 0.0, e * 0.028, -0.135, 0.01, 0.006, 0.0045, 5);
    for (let k = -1; k <= 1; k++) s.rod(e * 0.028, -0.135, 0.01, e * 0.028 + k * 0.014, -0.142, 0.045, 0.004, 0.0015, 4);
  }
  s.on(W.TAIL).paint([32, 32, 37], L.FUR);
  for (let i = -2; i <= 2; i++) s.leaf(i * 0.008, 0.002, -0.11, Math.PI + i * 0.16, -0.05, 0.16, 0.034, 0.05, 2);
  return s.build(true);
}
function bat(): BufferGeometry {
  const s = new Shape();
  s.on(W.BODY).paint([74, 58, 52], L.FUR).loft([{ y: 0, z: -0.12, a: 0.015, b: 0.015 }, { y: 0, z: -0.06, a: 0.05, b: 0.045 }, { y: 0.01, z: 0.03, a: 0.065, b: 0.062 }, { y: 0.03, z: 0.09, a: 0.045, b: 0.045 }], { seg: 14, capStart: true, capEnd: true });
  s.on(W.HEAD).ball(0, 0.055, 0.125, 0.045, 0.045, 0.05, 14, 10).loft([{ y: 0.045, z: 0.16, a: 0.024, b: 0.021 }, { y: 0.043, z: 0.185, a: 0.015, b: 0.013 }], { seg: 8, capEnd: true });
  for (const e of [-1, 1]) {
    s.paint([98, 70, 62], L.LEATHER).loft([{ x: e * 0.025, y: 0.08, z: 0.11, a: 0.022, b: 0.006 }, { x: e * 0.045, y: 0.13, z: 0.105, a: 0.027, b: 0.005 }, { x: e * 0.06, y: 0.185, z: 0.095, a: 0.002, b: 0.002 }], { seg: 8 });
    s.paint([220, 96, 60], L.PLAIN).lit(1.4).ball(e * 0.024, 0.068, 0.162, 0.007, 0.007, 0.006, 8, 6);
    s.paint([92, 64, 58], L.LEATHER);
    wing(s, e, [[0.04, 0.03, -0.16], [0.14, 0.08, -0.13], [0.24, 0.12, -0.17], [0.38, 0.09, -0.12], [0.52, 0.0, -0.17], [0.64, -0.12, -0.13]], 0.24, 0.03, 0.02);
    s.paint([66, 48, 44], L.BONE).on(e > 0 ? W.L1 : W.R1).rod(e * 0.04, 0.036, 0.04, e * 0.24, 0.036, 0.14, 0.011, 0.008, 6);
    s.on(e > 0 ? W.L2 : W.R2).rod(e * 0.24, 0.036, 0.14, e * 0.64, 0.036, -0.1, 0.008, 0.002, 6).rod(e * 0.24, 0.036, 0.14, e * 0.5, 0.036, -0.15, 0.005, 0.0015, 5).rod(e * 0.24, 0.036, 0.14, e * 0.34, 0.036, -0.13, 0.005, 0.0015, 5);
  }
  return s.build(true);
}
function moth(): BufferGeometry {
  const s = new Shape();
  s.on(W.BODY).paint([206, 178, 128], L.FUR).loft([{ y: 0, z: -0.1, a: 0.006, b: 0.006 }, { y: 0, z: -0.05, a: 0.021, b: 0.021 }, { y: 0.005, z: 0.01, a: 0.026, b: 0.026 }, { y: 0.01, z: 0.05, a: 0.021, b: 0.021 }], { seg: 12, capStart: true, capEnd: true });
  s.paint([255, 210, 130], L.PLAIN).lit(3.2).ball(0, -0.006, -0.055, 0.017, 0.016, 0.034, 10, 8);
  s.on(W.HEAD).paint([190, 160, 116], L.FUR).ball(0, 0.014, 0.068, 0.018, 0.017, 0.018, 10, 8);
  for (const e of [-1, 1]) {
    s.paint([110, 86, 60], L.PLAIN).leaf(e * 0.008, 0.026, 0.08, e * 0.6, 0.7, 0.085, 0.017, 0.7, 3);
    s.paint([214, 184, 126], L.FUR).lit(0.35);
    wing(s, e, [[0.015, 0.045, -0.05], [0.09, 0.075, -0.075], [0.16, 0.085, -0.085], [0.21, 0.06, -0.03]], 0.09, 0.016, 0.0);
    s.paint([150, 108, 68], L.FUR).lit(0.2).on(e > 0 ? W.L2 : W.R2).ball(e * 0.14, 0.024, 0.015, 0.018, 0.003, 0.018, 10, 6);
  }
  return s.build(true);
}

/* ------------------------------------------------------------------ carp and beetle */

const carpBones: BoneDef[] = [[-1, 0, 0, 0], [0, 0, 0, -0.1], [1, 0, 0, -0.27]];
function carp(): BufferGeometry {
  const s = new Shape();
  const ring = (z: number, a: number, b: number, bone: number, y = 0): Ring => ({ y, z, a, b, bone });
  s.paint([98, 92, 70], L.SCALE).loft([ring(0.4, 0.02, 0.03, 0, -0.03), ring(0.35, 0.065, 0.075, 0, -0.02), ring(0.24, 0.1, 0.13, 0), ring(0.08, 0.115, 0.165, 0, 0.01), ring(-0.08, 0.1, 0.15, 0, 0.01), ring(-0.2, 0.07, 0.105, 1), ring(-0.32, 0.038, 0.062, 2), ring(-0.38, 0.018, 0.055, 2)], { seg: 20, capStart: true, capEnd: true });
  s.paint([126, 116, 88], L.BONE);
  for (let i = 0; i < 6; i++) s.on(i < 4 ? 0 : 1).ball(0, 0.135 - Math.abs(i - 2) * 0.014, 0.24 - i * 0.085, 0.045, 0.028, 0.05, 10, 6);
  s.paint([84, 72, 54], L.LEATHER).on(2).sheet(3, 5, (u, v) => [0, (v - 0.5) * (0.12 + u * 0.24), -0.36 - u * (0.13 + 0.1 * Math.abs(v - 0.5) * 2)], 0.2, 0.3);
  s.on(0).sheet(6, 3, (u, v) => [0, 0.14 + v * (0.1 - u * 0.05), 0.1 - u * 0.26 - v * 0.05], 0.3, 0.1);
  for (const e of [-1, 1]) {
    s.leaf(e * 0.09, -0.05, 0.19, e * 2.2, -0.2, 0.17, 0.08, 0.3, 3);
    s.paint([198, 176, 96], L.PLAIN).ball(e * 0.074, 0.025, 0.3, 0.014, 0.017, 0.017, 10, 8).paint([20, 16, 14], L.PLAIN).ball(e * 0.084, 0.025, 0.303, 0.007, 0.009, 0.009, 8, 6).paint([84, 72, 54], L.LEATHER);
    s.rod(e * 0.03, -0.05, 0.39, e * 0.06, -0.12, 0.41, 0.006, 0.001, 5);
  }
  return s.build(true);
}
const beetleBones: BoneDef[] = [[-1, 0, 0, 0]];
function beetle(): BufferGeometry {
  const s = new Shape();
  s.paint([42, 44, 58], L.METAL);
  for (const e of [-1, 1]) s.ball(e * 0.045, 0.1, -0.04, 0.085, 0.085, 0.15, 18, 12, (x, y) => (e * x < -0.45 ? 0.8 : 1) * (y < -0.35 ? 0.75 : 1));
  s.paint([66, 58, 84], L.METAL).ball(0, 0.095, 0.115, 0.08, 0.058, 0.055, 16, 10).ball(0, 0.08, 0.175, 0.045, 0.036, 0.04, 14, 10);
  s.paint([30, 28, 36], L.PLAIN);
  for (const e of [-1, 1]) {
    s.loft([{ x: e * 0.025, y: 0.075, z: 0.2, a: 0.009, b: 0.009 }, { x: e * 0.05, y: 0.075, z: 0.24, a: 0.008, b: 0.008 }, { x: e * 0.018, y: 0.075, z: 0.275, a: 0.001, b: 0.001 }], { seg: 6 });
    for (let i = 0; i < 3; i++) {
      const z = 0.09 - i * 0.09;
      const f = (1 - i) * 0.05;
      s.rod(e * 0.07, 0.07, z, e * 0.17, 0.12, z + f, 0.0115, 0.009, 6).rod(e * 0.17, 0.12, z + f, e * 0.215, 0.0, z + f * 1.8, 0.009, 0.003, 6);
    }
  }
  return s.build(true);
}

/* ------------------------------------------------------------------ public */

export interface BeastModel { geo: BufferGeometry; bones: readonly BoneDef[]; plan: 'quad' | 'fly' | 'swim' | 'crawl' }

export function beastModel(id: MobId, laden = false): BeastModel | null {
  const b = BEASTS[id];
  if (b) return { geo: quadruped(id, b, laden), bones: quadBones(b), plan: 'quad' };
  switch (id) {
    case 'cairnCrow': return { geo: crow(), bones: flyBones(1), plan: 'fly' };
    case 'vesperBat': return { geo: bat(), bones: flyBones(1), plan: 'fly' };
    case 'lanternMoth': return { geo: moth(), bones: flyBones(0.38), plan: 'fly' };
    case 'mireCarp': return { geo: carp(), bones: carpBones, plan: 'swim' };
    case 'glassBeetle': return { geo: beetle(), bones: beetleBones, plan: 'crawl' };
    default: return null;
  }
}

export interface BeastPose { speed: number; wind: number; strike: number; lurk: boolean; fly: boolean; t: number; still: boolean; heavy: boolean }
export const newBeastPose = (): BeastPose => ({ speed: 0, wind: -1, strike: -1, lurk: false, fly: false, t: 0, still: false, heavy: false });

export function poseBeast(r: Rig, plan: BeastModel['plan'], id: MobId, p: BeastPose, dt: number): void {
  if (plan === 'quad') {
    const h = (BEASTS[id] as Beast).h;
    const go = Math.min(1, p.speed / 0.8);
    const run = Math.min(1, Math.max(0, (p.speed - 2.6) / 2));
    const stride = h * (1.35 + run * 1.35);
    r.phase += ((p.speed * dt) / stride) * Math.PI * 2;
    const f = r.phase;
    const amp = go * (0.36 + run * 0.28);
    const lift = go * (0.6 + run * 0.5);
    const idle = p.still ? 0 : 1 - go;
    const breath = Math.sin(p.t * 1.7 + r.scratch) * idle;
    // Diagonal pairs at a walk, front and back pairs at a run
    const legs: readonly (readonly [number, number, number])[] = LEGS;
    for (const [at, walk, gallop] of legs) {
      const ph = f + walk * (1 - run) + gallop * run;
      const s = Math.sin(ph);
      const c = Math.max(0, Math.cos(ph));
      const hind = at >= Q.BL;
      r.set(at, -s * amp + (p.lurk ? (hind ? -0.35 : 0.3) : 0));
      r.set(at + 1, c * lift * (hind ? 0.75 : 1.05) + (p.lurk ? (hind ? 0.7 : -0.75) : 0));
      r.set(at + 2, s * amp * 0.4 + c * lift * 0.5 + (p.lurk ? (hind ? -0.35 : 0.45) : 0));
    }
    r.lift.y = (Math.abs(Math.sin(f)) - 0.5) * h * 0.035 * go + run * go * Math.sin(f) * h * 0.05 + breath * 0.006 - (p.lurk ? h * 0.16 : 0);
    r.lift.z = 0;
    r.set(Q.HIP, run * go * Math.sin(f + 0.6) * 0.13, Math.sin(f) * 0.04 * go);
    r.set(Q.CHEST, -run * go * Math.sin(f + 0.3) * 0.12 + breath * 0.01, -Math.sin(f) * 0.05 * go);
    const graze = !p.still && idle > 0.9 && (id === 'ashStag' || id === 'boneMule' || id === 'hollowBoar') && Math.sin(p.t * 0.21 + r.scratch) > 0.35 ? 1 : 0;
    r.set(Q.NECK, graze * (id === 'hollowBoar' ? 0.35 : 1.15) + run * go * 0.25 - run * go * Math.sin(f) * 0.1 + breath * 0.02 + (p.lurk ? 0.35 : 0), Math.sin(p.t * 0.37 + r.scratch) * 0.35 * idle * (1 - graze));
    r.set(Q.HEAD, graze * 0.35 - run * go * 0.2 - (p.lurk ? 0.25 : 0), Math.sin(p.t * 0.61 + r.scratch) * 0.2 * idle, 0);
    r.set(Q.JAW, graze ? 0.08 + 0.08 * Math.sin(p.t * 7) : 0.02);
    const wag = Math.sin(p.t * 1.9 + r.scratch) * 0.22 + Math.sin(f) * 0.12 * go;
    r.set(Q.TAIL, -run * go * 0.45, wag);
    r.set(Q.TAIL2, -run * go * 0.2, wag * 1.2);
    const flap = Math.sin(p.t * 1.3 + r.scratch) * 0.12;
    r.set(Q.WL, 0, 0, 0.1 + flap + (p.wind >= 0 ? 0.55 : 0));
    r.set(Q.WR, 0, 0, -0.1 - flap - (p.wind >= 0 ? 0.55 : 0));
    if (p.wind >= 0) {
      // Weight back, head low: the tell before the lunge
      r.lift.z = -h * 0.16 * p.wind;
      r.lift.y = -h * 0.12 * p.wind;
      r.add(Q.NECK, (id === 'hollowBoar' ? 0.35 : -0.35) * p.wind);
      r.add(Q.HEAD, 0.2 * p.wind);
      r.add(Q.JAW, 0.35 * p.wind);
      for (const at of [Q.FL, Q.FR]) r.add(at, -0.35 * p.wind);
      for (const at of [Q.BL, Q.BR]) {
        r.add(at, -0.3 * p.wind);
        r.add(at + 1, 0.6 * p.wind);
      }
    } else if (p.strike >= 0) {
      const k = 1 - p.strike;
      r.lift.z = h * 0.42 * k;
      r.lift.y = h * 0.08 * k;
      r.add(Q.CHEST, -0.2 * k);
      r.add(Q.NECK, (id === 'hollowBoar' ? -0.45 : 0.4) * k);
      r.add(Q.HEAD, -0.25 * k);
      r.add(Q.JAW, 0.7 * k);
      for (const at of [Q.FL, Q.FR]) r.add(at, -0.6 * k);
    }
    r.settle(dt, p.strike >= 0 ? 30 : 15);
    return;
  }
  if (plan === 'fly') {
    const beat = id === 'lanternMoth' ? 26 : id === 'vesperBat' ? 17 : 15;
    const a = p.fly ? Math.sin(p.t * beat + r.scratch) : 0;
    const b = p.fly ? Math.sin(p.t * beat + r.scratch - 0.9) : 0;
    const wide = id === 'lanternMoth' ? 1.0 : 0.72;
    // Feathers slide over each other when the wing closes.
    const span = p.fly ? 1 : 0.55;
    r.bones[W.L1]?.scale.set(span, 1, 1);
    r.bones[W.R1]?.scale.set(span, 1, 1);
    if (p.fly) {
      r.set(W.L1, 0, 0, 0.12 + a * wide);
      r.set(W.R1, 0, 0, -0.12 - a * wide);
      r.set(W.L2, 0, 0, b * wide * 0.6);
      r.set(W.R2, 0, 0, -b * wide * 0.6);
      r.set(W.BODY, id === 'cairnCrow' ? -0.12 : -0.25);
      r.set(W.HEAD, 0.2);
      r.lift.y = -a * 0.02;
    } else {
      // Folded along the back
      r.set(W.L1, 0, 1.42, 0.12);
      r.set(W.R1, 0, -1.42, -0.12);
      r.set(W.L2, 0, 0.12, 0);
      r.set(W.R2, 0, -0.12, 0);
      const peck = !p.still && Math.sin(p.t * 0.9 + r.scratch) > 0.55 ? Math.max(0, Math.sin(p.t * 9)) : 0;
      r.set(W.BODY, -0.35 + peck * 0.75 + (p.speed > 0.2 ? Math.sin(p.t * 14) * 0.1 : 0));
      r.set(W.HEAD, 0.25, Math.round(Math.sin(p.t * 1.7 + r.scratch) * 1.6) * 0.4);
      r.lift.y = 0;
    }
    if (p.wind >= 0) r.add(W.BODY, -0.7 * p.wind);
    if (p.strike >= 0) r.lift.z = 0.4 * (1 - p.strike);
    else r.lift.z = 0;
    r.settle(dt, p.fly ? 60 : 14);
    return;
  }
  if (plan === 'swim') {
    const s = Math.sin(p.t * (3 + p.speed * 4) + r.scratch);
    r.set(0, 0, s * 0.08);
    r.set(1, 0, -s * 0.28);
    r.set(2, 0, -s * 0.45);
    r.settle(dt, 18);
    return;
  }
  r.lift.y = p.speed > 0.1 ? Math.abs(Math.sin(p.t * 22)) * 0.008 : 0;
  r.set(0, 0, p.speed > 0.1 ? Math.sin(p.t * 22) * 0.06 : 0);
  r.settle(dt, 30);
}
const LEGS: readonly (readonly [number, number, number])[] = [[Q.FL, 0, 0], [Q.FR, Math.PI, 0.7], [Q.BL, Math.PI, Math.PI], [Q.BR, 0, Math.PI + 0.7]];
