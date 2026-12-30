/**
 * All sound, synthesised. No files are loaded. Plucked strings are Karplus-Strong buffers,
 * the drone is detuned saws through vowel formants, bells are FM, and wind, rain, footsteps
 * and the room itself start as filtered noise.
 */
import { clamp } from '../game/constants.ts';
import type { AudioHooks, Cue } from '../game/hooks.ts';
import { mulberry32 } from '../engine/Prng.ts';
import type { BiomeKey } from '../game/terrain.ts';

export interface Volumes { master: number; music: number; sfx: number }
const STORE = 'vesperhold:audio';
export function loadVolumes(): Volumes {
  const d: Volumes = { master: 0.7, music: 0.55, sfx: 0.8 };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Record<keyof Volumes, unknown>>;
    for (const k of ['master', 'music', 'sfx'] as const) if (typeof raw[k] === 'number') d[k] = clamp(raw[k], 0, 1);
  } catch { /* unreadable settings fall back to defaults */ }
  return d;
}

/** What the score listens to. The game writes these each second or so. */
export interface Mood {
  biome: BiomeKey;
  dredge: number;
  composure: number;
  tension: number;
  rain: number;
  indoors: boolean;
  wyrm: number;
  night: number;
}

/** Scale degrees in semitones and the tonic for each region. Dorian, Phrygian and friends. */
const MODES: Record<BiomeKey, { root: number; scale: readonly number[]; pace: number; wind: number }> = {
  gilded: { root: 50, scale: [0, 2, 3, 5, 7, 9, 10], pace: 0.52, wind: 0.12 },
  salt: { root: 45, scale: [0, 1, 3, 5, 7, 8, 10], pace: 0.78, wind: 0.34 },
  blackbough: { root: 47, scale: [0, 2, 3, 5, 7, 8, 10], pace: 0.68, wind: 0.22 },
  cinder: { root: 43, scale: [0, 1, 4, 5, 7, 8, 11], pace: 0.84, wind: 0.3 },
  sunken: { root: 45, scale: [0, 2, 3, 5, 7, 8, 10], pace: 0.7, wind: 0.2 },
};
const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const JAM_SCALE = [0, 3, 5, 7, 10, 12, 15, 17] as const;
/** Jam notes snap to this grid of the wall clock, so players land on the same beat. */
export const JAM_STEP_MS = 60_000 / 92 / 4;

export class AudioEngine implements AudioHooks {
  volumes = loadVolumes();
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private sfx!: GainNode;
  private wet!: GainNode;
  private white!: AudioBuffer;
  private pink!: AudioBuffer;
  private brown!: AudioBuffer;
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private rainBed!: GainNode;
  private drone!: { gain: GainNode; oscs: OscillatorNode[]; formants: BiquadFilterNode[] };
  private horn!: { gain: GainNode; a: OscillatorNode; b: OscillatorNode };
  private readonly plucks = new Map<number, AudioBuffer>();
  private readonly rng = mulberry32(0x10de);
  private readonly mood: Mood = { biome: 'sunken', dredge: 0.3, composure: 1, tension: 0, rain: 0.5, indoors: false, wyrm: 0, night: 0 };
  private nextNote = 0;
  private motif: number[] = [];
  private motifI = 0;
  private lx = 0;
  private ly = 0;
  private yaw = Math.PI;
  private voices = 0;
  private timer = 0;

  /** Browsers only allow sound after a gesture. Safe to call on every one. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    this.build(this.ctx);
    void this.ctx.resume();
    this.timer = window.setInterval(() => this.compose(), 120);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.ctx?.suspend();
      else void this.ctx?.resume();
    });
  }
  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  setVolumes(v: Partial<Volumes>): void {
    Object.assign(this.volumes, v);
    try {
      localStorage.setItem(STORE, JSON.stringify(this.volumes));
    } catch { /* storage is blocked; the setting lasts for this visit */ }
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master, t, 0.05);
    this.music.gain.setTargetAtTime(this.volumes.music, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
  }

  /* ---------------------------------------------------------------- graph */

  private build(c: AudioContext): void {
    this.white = this.noise(c, 2, 'white');
    this.pink = this.noise(c, 4, 'pink');
    this.brown = this.noise(c, 4, 'brown');
    const gain = (v: number, to: AudioNode): GainNode => {
      const g = c.createGain();
      g.gain.value = v;
      g.connect(to);
      return g;
    };
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 5;
    limiter.connect(c.destination);
    this.master = gain(this.volumes.master, limiter);
    this.music = gain(this.volumes.music, this.master);
    this.sfx = gain(this.volumes.sfx, this.master);
    const hall = c.createConvolver();
    hall.buffer = this.room(c, 2.8);
    hall.connect(this.master);
    this.wet = gain(0.32, hall);

    const loop = (buffer: AudioBuffer, to: AudioNode): void => {
      const s = c.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      s.connect(to);
      s.start();
    };
    const windFilter = c.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 0.8;
    const windGain = gain(0, this.sfx);
    windFilter.connect(windGain);
    loop(this.brown, windFilter);
    this.wind = { gain: windGain, filter: windFilter };

    this.rainBed = gain(0, this.sfx);
    const high = c.createBiquadFilter();
    high.type = 'highpass';
    high.frequency.value = 900;
    const low = c.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 7200;
    high.connect(low).connect(this.rainBed);
    loop(this.pink, high);

    // Hurdy-gurdy: tonic, fifth and a buzzing string, shaped by two vowel formants.
    const droneGain = gain(0, this.music);
    droneGain.connect(this.wet);
    const formants = [420, 980].map((f) => {
      const b = c.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.value = f;
      b.Q.value = 3.2;
      b.connect(droneGain);
      return b;
    });
    const oscs = [0, 7, 12, 0.07].map((semi, i) => {
      const o = c.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sawtooth';
      o.frequency.value = hz(MODES.sunken.root - 12 + semi);
      const g = c.createGain();
      g.gain.value = i === 2 ? 0.25 : 0.16;
      o.connect(g);
      for (const f of formants) g.connect(f);
      o.start();
      return o;
    });
    this.drone = { gain: droneGain, oscs, formants };

    const hornGain = gain(0, this.music);
    hornGain.connect(this.wet);
    const hornLow = c.createBiquadFilter();
    hornLow.type = 'lowpass';
    hornLow.frequency.value = 190;
    hornLow.connect(hornGain);
    const mk = (f: number): OscillatorNode => {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(hornLow);
      o.start();
      return o;
    };
    this.horn = { gain: hornGain, a: mk(36.7), b: mk(37.1) };
    this.nextNote = c.currentTime + 1.5;
  }

  private noise(c: AudioContext, seconds: number, kind: 'white' | 'pink' | 'brown'): AudioBuffer {
    const n = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const d = buf.getChannelData(0);
    let a = 0;
    let b = 0;
    let e = 0;
    for (let i = 0; i < n; i++) {
      const w = this.rng() * 2 - 1;
      if (kind === 'white') d[i] = w;
      else if (kind === 'brown') {
        a = (a + 0.02 * w) / 1.02;
        d[i] = a * 3.4;
      } else {
        a = 0.99765 * a + w * 0.099046;
        b = 0.963 * b + w * 0.2965164;
        e = 0.57 * e + w * 1.0526913;
        d[i] = (a + b + e + w * 0.1848) * 0.16;
      }
    }
    // Fold the tail into the head so the loop has no click.
    const x = Math.min(2048, n >> 2);
    for (let i = 0; i < x; i++) d[i] = (d[i] as number) * (i / x) + (d[n - x + i] as number) * (1 - i / x);
    return buf;
  }
  private room(c: AudioContext, seconds: number): AudioBuffer {
    const n = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const w = (this.rng() * 2 - 1) * (1 - t) ** 3.2;
        // Stone swallows the top end first.
        lp += (w - lp) * (0.7 - 0.6 * t);
        d[i] = lp;
      }
    }
    return buf;
  }

  /** Karplus-Strong: a burst of noise run round a damped delay line, rendered once per pitch. */
  private pluck(midi: number): AudioBuffer {
    const found = this.plucks.get(midi);
    if (found) return found;
    const c = this.ctx as AudioContext;
    const rate = c.sampleRate;
    const n = Math.floor(rate * 2.2);
    const buf = c.createBuffer(1, n, rate);
    const d = buf.getChannelData(0);
    const period = rate / hz(midi);
    const size = Math.max(2, Math.floor(period));
    const line = new Float32Array(size);
    let prev = 0;
    for (let i = 0; i < size; i++) {
      // Softening the pick keeps it nearer gut than steel.
      prev = prev * 0.45 + (this.rng() * 2 - 1) * 0.55;
      line[i] = prev;
    }
    const damp = 0.996 - Math.max(0, midi - 50) * 0.00012;
    for (let i = 0; i < n; i++) {
      const j = i % size;
      const v = line[j] as number;
      d[i] = v * Math.min(1, (n - i) / 2000);
      line[j] = (v + (line[(j + 1) % size] as number)) * 0.5 * damp;
    }
    this.plucks.set(midi, buf);
    return buf;
  }

  /* ---------------------------------------------------------------- score */

  update(m: Mood, x: number, y: number, yaw = Math.PI): void {
    Object.assign(this.mood, m);
    this.lx = x;
    this.yaw = yaw;
    this.ly = y;
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;
    const mode = MODES[m.biome];
    // Below 70 Composure the strings start to slip.
    const sour = clamp((70 - m.composure) / 70, 0, 1);
    this.drone.oscs.forEach((o, i) => {
      const semi = [0, 7, 12, 0.07][i] as number;
      o.frequency.setTargetAtTime(hz(mode.root - 12 + semi), t, 2.5);
      o.detune.setTargetAtTime((i % 2 === 0 ? 1 : -1) * sour * (18 + i * 14), t, 1.2);
    });
    const [f0, f1] = this.drone.formants;
    f0?.frequency.setTargetAtTime(360 + m.tension * 260, t, 1);
    f1?.frequency.setTargetAtTime(900 + m.dredge * 500 + m.tension * 500, t, 1);
    this.drone.gain.gain.setTargetAtTime(m.indoors ? 0.05 : 0.1 + m.dredge * 0.16 + m.tension * 0.2, t, 2);
    this.wind.gain.gain.setTargetAtTime((m.indoors ? 0.25 : 1) * (mode.wind + m.dredge * 0.22 + m.night * 0.06), t, 1.5);
    this.wind.filter.frequency.setTargetAtTime(260 + 170 * Math.sin(t * 0.31) + m.dredge * 220, t, 1.2);
    this.rainBed.gain.setTargetAtTime(m.rain * (m.indoors ? 0.07 : 0.26), t, 1.4);
    this.wet.gain.setTargetAtTime(m.indoors ? 0.16 : 0.26 + m.dredge * 0.26, t, 1.5);
    this.horn.gain.gain.setTargetAtTime(m.wyrm * 0.5, t, 3);
    this.horn.b.detune.setTargetAtTime(12 + Math.sin(t * 0.2) * 14, t, 1);
  }

  /** Lays down short lute phrases ahead of time. Sparse by design: rests are part of the tune. */
  private compose(): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    if (this.nextNote < c.currentTime) this.nextNote = c.currentTime + 0.05;
    while (this.nextNote < c.currentTime + 0.35) {
      const m = this.mood;
      const mode = MODES[m.biome];
      if (this.motifI >= this.motif.length) {
        // A phrase is a short walk along the scale that comes home, or nearly.
        const len = 4 + Math.floor(this.rng() * 5);
        this.motif = [];
        let deg = Math.floor(this.rng() * 5);
        for (let i = 0; i < len; i++) {
          this.motif.push(deg);
          deg = clamp(deg + Math.round((this.rng() - 0.5) * 4), -2, 9);
        }
        this.motif.push(this.rng() < 0.7 ? 0 : 4);
        this.motifI = 0;
        this.nextNote += (m.indoors ? 1.2 : 3 + this.rng() * 5) * (1 - m.tension * 0.6);
        continue;
      }
      const deg = this.motif[this.motifI++] as number;
      const oct = Math.floor(deg / 7);
      const semi = mode.scale[((deg % 7) + 7) % 7] as number;
      const sour = clamp((70 - m.composure) / 70, 0, 1);
      const pace = mode.pace * (m.indoors ? 0.55 : 1) * (1 - m.tension * 0.45);
      this.string(mode.root + 12 + oct * 12 + semi, this.nextNote, (m.indoors ? 0.3 : 0.2) * (1 - m.dredge * 0.35), sour * (this.rng() - 0.5) * 90, 0);
      if (this.motifI === 1 || this.rng() < 0.18) this.string(mode.root + semi, this.nextNote + 0.012, 0.16, 0, 0);
      this.nextNote += pace * (this.rng() < 0.25 ? 2 : 1);
    }
  }
  private string(midi: number, at: number, level: number, cents: number, pan: number, out: AudioNode = this.music): void {
    const c = this.ctx as AudioContext;
    const s = c.createBufferSource();
    s.buffer = this.pluck(clamp(Math.round(midi), 28, 88));
    s.detune.value = cents;
    const g = c.createGain();
    g.gain.value = level;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    s.connect(g).connect(p).connect(out);
    p.connect(this.wet);
    s.start(at);
  }

  /* ---------------------------------------------------------------- effects */

  /** FM bell. Inharmonic ratios give the strike; an extra beating partial makes a bell sound wrong. */
  private bell(f: number, level: number, decay: number, wrong: number, pan: number, at = 0): void {
    const c = this.ctx as AudioContext;
    const t = c.currentTime + at;
    const out = this.out(level, pan, 1);
    for (const [ratio, amp, k] of [[1, 1, 1], [2.76, 0.5, 0.6], [5.4, 0.22, 0.32], [0.5, 0.45, 1.3]] as const) {
      const o = c.createOscillator();
      const mod = c.createOscillator();
      const mg = c.createGain();
      const g = c.createGain();
      o.frequency.value = f * ratio * (1 + wrong * 0.021 * ratio);
      mod.frequency.value = f * ratio * 1.41;
      mg.gain.setValueAtTime(f * 1.6, t);
      mg.gain.exponentialRampToValueAtTime(f * 0.02, t + decay * 0.4);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp * 0.4, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0004, t + decay * k);
      if (wrong > 0) o.detune.linearRampToValueAtTime(-70 * wrong, t + decay);
      mod.connect(mg).connect(o.frequency);
      o.connect(g).connect(out);
      o.start(t);
      mod.start(t);
      o.stop(t + decay * k + 0.05);
      mod.stop(t + decay * k + 0.05);
    }
  }
  private out(level: number, pan: number, wet: number): AudioNode {
    const c = this.ctx as AudioContext;
    const g = c.createGain();
    g.gain.value = level;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(this.sfx);
    if (wet > 0) {
      const w = c.createGain();
      w.gain.value = wet;
      p.connect(w).connect(this.wet);
    }
    return g;
  }
  /** One shaped grain of noise. Most physical sounds are one to three of these. */
  private hiss(buf: AudioBuffer, type: BiquadFilterType, from: number, to: number, q: number, attack: number, decay: number, level: number, pan: number, wet = 0.2, at = 0): void {
    const c = this.ctx as AudioContext;
    const t = c.currentTime + at;
    const s = c.createBufferSource();
    s.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + attack + decay);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0006, t + attack + decay);
    s.connect(f).connect(g).connect(this.out(level, pan, wet));
    s.start(t, this.rng() * 1.2);
    s.stop(t + attack + decay + 0.05);
  }
  private tone(type: OscillatorType, from: number, to: number, attack: number, decay: number, level: number, pan: number, wet = 0.3, at = 0): void {
    const c = this.ctx as AudioContext;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + attack + decay);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0006, t + attack + decay);
    o.connect(g).connect(this.out(level, pan, wet));
    o.start(t);
    o.stop(t + attack + decay + 0.05);
  }

  cue(id: Cue, x: number, y: number, gain = 1): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || this.voices > 28) return;
    const dx = x - this.lx;
    const d = Math.hypot(dx, y - this.ly);
    const far = id === 'bell' || id === 'falseBell' || id === 'thunder' ? 34 : 17;
    const v = gain * clamp(1 - d / far, 0, 1) ** 1.4;
    if (v < 0.01) return;
    this.voices++;
    window.setTimeout(() => this.voices--, 400);
    // Left and right are the listener's, which turn with the camera.
    const pan = clamp((-Math.cos(this.yaw) * dx + Math.sin(this.yaw) * (y - this.ly)) / 11, -0.85, 0.85);
    const r = this.rng;
    switch (id) {
      case 'stone':
        this.hiss(this.white, 'bandpass', 1500 + r() * 500, 700, 1.6, 0.002, 0.05, 0.22 * v, pan);
        this.tone('sine', 120, 60, 0.002, 0.06, 0.2 * v, pan, 0);
        break;
      case 'mud':
        this.hiss(this.brown, 'lowpass', 700 + r() * 200, 180, 0.7, 0.012, 0.13, 0.75 * v, pan, 0.05);
        break;
      case 'water':
        this.hiss(this.pink, 'bandpass', 600, 1700 + r() * 600, 1.4, 0.02, 0.2, 0.75 * v, pan);
        break;
      case 'swing':
        this.hiss(this.white, 'bandpass', 500, 2600, 1.1, 0.05, 0.12, 0.34 * v, pan);
        break;
      case 'hit':
        this.hiss(this.brown, 'lowpass', 1400, 160, 0.8, 0.001, 0.12, 1.1 * v, pan);
        this.tone('triangle', 170, 55, 0.001, 0.1, 0.5 * v, pan, 0.1);
        break;
      case 'hurt':
        this.tone('sawtooth', 150, 70, 0.004, 0.2, 0.26 * v, pan, 0.1);
        this.hiss(this.brown, 'lowpass', 900, 120, 0.8, 0.002, 0.18, 1.1 * v, pan);
        break;
      case 'slain':
        this.hiss(this.pink, 'lowpass', 1800, 120, 0.7, 0.01, 0.7, 0.7 * v, pan, 0.6);
        this.tone('sine', 110, 34, 0.01, 0.6, 0.45 * v, pan, 0.5);
        break;
      case 'harvest':
        this.hiss(this.white, 'highpass', 2600, 1500, 0.8, 0.004, 0.09, 0.24 * v, pan);
        this.hiss(this.white, 'highpass', 3000, 1800, 0.8, 0.004, 0.08, 0.2 * v, pan, 0.2, 0.09);
        break;
      case 'brew':
        for (let i = 0; i < 6; i++) this.tone('sine', 220 + r() * 260, 420 + r() * 400, 0.01, 0.07, 0.2 * v, pan, 0.3, i * 0.09 + r() * 0.03);
        break;
      case 'coin':
        this.bell(2300, 0.09 * v, 0.35, 0, pan);
        this.bell(2900, 0.08 * v, 0.4, 0, pan, 0.07);
        break;
      case 'paper':
        this.hiss(this.white, 'bandpass', 3200, 1800, 0.9, 0.05, 0.16, 0.2 * v, pan);
        break;
      case 'bell':
        this.bell(196, 0.5 * v, 5.5, 0, pan);
        break;
      case 'falseBell':
        this.bell(207, 0.55 * v, 6, 1, pan);
        break;
      case 'chime':
        this.bell(1240, 0.12 * v, 1.4, 0, pan);
        this.bell(1660, 0.1 * v, 1.6, 0, pan, 0.13);
        this.bell(1390, 0.08 * v, 1.6, 0, pan, 0.29);
        break;
      case 'rift':
        this.tone('sawtooth', 60, 220, 0.5, 1.2, 0.18 * v, pan, 1);
        this.hiss(this.brown, 'bandpass', 200, 900, 2, 0.5, 1.2, 0.8 * v, pan, 1);
        break;
      case 'cast':
        this.tone('triangle', 330, 190, 0.03, 0.4, 0.2 * v, pan, 0.8);
        this.hiss(this.pink, 'bandpass', 900, 300, 1.6, 0.03, 0.4, 0.35 * v, pan, 0.6);
        break;
      case 'flare':
        this.hiss(this.pink, 'lowpass', 400, 2400, 0.7, 0.03, 0.5, 0.95 * v, pan, 0.3);
        break;
      case 'whistle':
        this.tone('sine', 1500, 2300, 0.03, 0.16, 0.2 * v, pan, 0.7);
        this.tone('sine', 2300, 1700, 0.03, 0.26, 0.2 * v, pan, 0.7, 0.2);
        break;
      case 'seal':
        this.tone('sine', 96, 48, 0.004, 0.5, 0.75 * v, pan, 0.5);
        this.bell(392, 0.14 * v, 2, 0, pan, 0.05);
        break;
      case 'growl':
      case 'mule':
        this.tone('sawtooth', id === 'mule' ? 210 : 86, id === 'mule' ? 130 : 58, 0.06, 0.45, 0.2 * v, pan, 0.3);
        break;
      case 'screech':
        this.tone('sawtooth', 3200, 1400, 0.01, 0.4, 0.17 * v, pan, 0.6);
        break;
      case 'voice': {
        // Two swept formants over a low buzz read as a human voice with the words worn off.
        const n = 2 + Math.floor(r() * 3);
        for (let i = 0; i < n; i++) {
          this.hiss(this.pink, 'bandpass', 480 + r() * 260, 620, 7, 0.05, 0.16, 0.7 * v, pan, 0.8, i * 0.19);
          this.tone('sawtooth', 128 + r() * 24, 108, 0.04, 0.15, 0.06 * v, pan, 0.8, i * 0.19);
        }
        break;
      }
      case 'down':
        this.tone('sine', 140, 32, 0.02, 1.8, 0.8 * v, 0, 0.8);
        break;
      case 'thunder':
        this.hiss(this.brown, 'lowpass', 500, 60, 0.6, 0.08, 3.2, 2.4 * v, pan, 0.8);
        break;
      case 'era':
        for (const [i, m] of [38, 45, 50, 53, 57].entries()) this.bell(hz(m), 0.3 * v, 7, 0, (i - 2) * 0.2, i * 0.4);
        break;
      case 'lantern':
        this.hiss(this.white, 'highpass', 4200, 2600, 0.7, 0.002, 0.05, 0.18 * v, pan);
        break;
      case 'error':
        this.tone('triangle', 160, 120, 0.004, 0.16, 0.3 * v, pan, 0.1);
        break;
    }
  }

  /** Plays a jam note on the next sixteenth of the shared clock. */
  jam(instrument: number, note: number, x: number, y: number): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const wait = (JAM_STEP_MS - (Date.now() % JAM_STEP_MS)) / 1000;
    const at = c.currentTime + wait;
    const d = Math.hypot(x - this.lx, y - this.ly);
    const v = clamp(1 - d / 22, 0, 1);
    const pan = clamp((x - this.lx) / 11, -0.8, 0.8);
    const midi = 50 + (JAM_SCALE[note] ?? 0);
    if (instrument === 0) this.string(midi, at, 0.55 * v, 0, pan, this.sfx);
    else if (instrument === 1) {
      const f = hz(midi);
      this.tone('sawtooth', f, f, 0.05, 0.75, 0.13 * v, pan, 0.4, wait);
      this.tone('sawtooth', f * 1.006, f * 1.006, 0.05, 0.75, 0.1 * v, pan, 0.4, wait);
      this.tone('triangle', f / 2, f / 2, 0.05, 0.8, 0.16 * v, pan, 0.3, wait);
    } else this.bell(hz(midi + 12), 0.24 * v, 2.2, 0, pan, wait);
  }

  close(): void {
    window.clearInterval(this.timer);
    void this.ctx?.close();
    this.ctx = null;
  }
}
