/** Shared numeric constants. This file imports nothing so tests, scripts and the engine can all use it. */
export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;
export const HOST_TICK = 0.1;

export const CHUNK = 32;
export const CHUNKS_X = 8;
export const CHUNKS_Y = 6;
export const WORLD_W = CHUNK * CHUNKS_X;
export const WORLD_H = CHUNK * CHUNKS_Y;
export const WORLD_SEED = 0x5e5be211;

export const SPEED_WALK = 3.2;
export const SPEED_SPRINT = 5.0;
export const SPEED_CROUCH = 1.9;
export const SPEED_MULE = 2.2;
export const NOISE_WALK = 3.5;
export const NOISE_SPRINT = 7.0;
export const NOISE_CROUCH = 1.0;

export const PLAYER_RADIUS = 0.28;
export const LOS_RADIUS = 15;

export const TELEGRAPH = 0.35;
export const ACTIVE = 0.1;
export const RECOVERY = 0.35;
export const HITSTOP = 0.035;

export const REVIVE_WINDOW = 15;
export const CONTRABAND_LOSS = 0.3;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (t: number): number => t * t * (3 - 2 * t);
