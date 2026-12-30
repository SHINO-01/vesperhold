/** Room-host side of a fight: checks a claimed action, then decides what it hit. */
import type { ActMsg } from '../net/BackendAdapter.ts';
import type { Allegiance } from './content/factions.ts';
import { SKILLS, SKILLSET, type SkillDef } from './content/skills.ts';
import { SKILL_LEVEL, power } from './Progress.ts';
import { MS, type MobSim } from './MobSim.ts';

export interface Caster { uid: string; x: number; y: number; allegiance: Allegiance; level: number }

export class Referee {
  private readonly last = new Map<string, number>();

  /** Null when the action is legal, otherwise the reason it is ignored. */
  check(act: ActMsg, c: Caster, chunk: number, now: number): string | null {
    const def = SKILLS[act.a];
    if (!def) return 'unknown skill';
    const slot = SKILLSET[c.allegiance].indexOf(act.a);
    if (act.a !== 0 && slot < 0) return 'not their skill';
    if (slot >= 0 && c.level < (SKILL_LEVEL[slot] ?? 1)) return 'not learned yet';
    // A sprinting player covers half a tile between poses; allow for that and some latency.
    if (Math.hypot(act.x - c.x, act.y - c.y) > 2.5) return 'too far from known position';
    const l = Math.hypot(act.dx, act.dy);
    if (l < 0.5 || l > 1.5) return 'bad aim';
    const key = `${c.uid}:${chunk}:${act.a}`;
    if (now - (this.last.get(key) ?? -1e12) < def.cooldown * 850) return 'cooling down';
    if (this.last.size > 4000) this.last.clear();
    this.last.set(key, now);
    return null;
  }
}

const reachOf = (d: SkillDef): number => (d.shape.kind === 'zone' ? d.shape.range : 0);
export const centreX = (d: SkillDef, a: ActMsg): number => a.x + a.dx * Math.min(Math.max(0, a.q), reachOf(d));
export const centreY = (d: SkillDef, a: ActMsg): number => a.y + a.dy * Math.min(Math.max(0, a.q), reachOf(d));

export function hits(mobs: MobSim, i: number, d: SkillDef, a: ActMsg): boolean {
  const r = mobs.def(i).radius;
  const mx = (mobs.x[i] as number) - a.x;
  const my = (mobs.y[i] as number) - a.y;
  switch (d.shape.kind) {
    case 'arc': {
      const l = Math.hypot(mx, my);
      if (l > d.shape.range + r) return false;
      if (l < 0.8) return true;
      return Math.acos(Math.min(1, Math.max(-1, (mx * a.dx + my * a.dy) / l))) <= d.shape.width / 2;
    }
    case 'zone':
      return Math.hypot((mobs.x[i] as number) - centreX(d, a), (mobs.y[i] as number) - centreY(d, a)) <= d.shape.radius + r;
    case 'self':
      return (d.stun !== undefined || d.taunt === true) && Math.hypot(mx, my) <= d.shape.radius;
  }
}

/** Applies one legal action to every creature of a chunk. */
export function resolve(mobs: MobSim, chunk: number, d: SkillDef, a: ActMsg, level: number, onHit: (mob: number, damage: number, slain: boolean) => void): void {
  for (let i = 0; i < mobs.real; i++) {
    if (mobs.chunk[i] !== chunk || mobs.state[i] === MS.DEAD || !mobs.active[i] || !hits(mobs, i, d, a)) continue;
    if (d.taunt) mobs.lookAt(i, a.x, a.y);
    if (d.damage > 0 || d.stun || d.slow) {
      const dmg = d.damage > 0 ? Math.round(d.damage * power(level) * (0.9 + Math.random() * 0.2)) : 0;
      const slain = mobs.damage(i, dmg, d.stun ?? 0, d.slow ?? 0, a.x, a.y);
      if (dmg > 0) onHit(i, dmg, slain);
    }
  }
}
