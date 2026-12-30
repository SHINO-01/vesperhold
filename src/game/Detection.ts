/** Stealth. One formula decides whether a creature notices you. */
export const LIGHT_ON = 1.6;
export const LIGHT_OFF = 1;
export const VEIL_HOLLOWED = 0.25;
export const VEIL_UNBOUND = 1.8;
/** Noise radius of a normal walk. Gait noise is measured against it. */
const NOISE_BASE = 3.5;

export function noiseMultiplier(noise: number): number {
  return Math.min(2, 0.35 + (noise / NOISE_BASE) * 0.65);
}
export function veilMultiplier(kind: string, veiled: boolean): number {
  if (!veiled) return 1;
  return kind === 'hollowed' ? VEIL_HOLLOWED : kind === 'unbound' ? VEIL_UNBOUND : 1;
}
/** `dist <= detectRadius * noiseMult * lightMult * veilMult` */
export function detected(dist: number, detectRadius: number, noise: number, lantern: boolean, kind: string, veiled: boolean): boolean {
  return dist <= detectRadius * noiseMultiplier(noise) * (lantern ? LIGHT_ON : LIGHT_OFF) * veilMultiplier(kind, veiled);
}
