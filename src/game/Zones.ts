/** Lingering ground effects: ward circles, thorns, salt, burning oil, incense. A fixed ring of slots. */
import type { SkillDef } from './content/skills.ts';

export const ZONES = 24;
export type FieldKind = NonNullable<SkillDef['field']> | 'lure';
export const FIELD_KINDS: readonly FieldKind[] = ['light', 'ward', 'anchor', 'thorns', 'salt', 'lure'];

export class Zones {
  readonly x = new Float32Array(ZONES);
  readonly y = new Float32Array(ZONES);
  readonly r = new Float32Array(ZONES);
  readonly life = new Float32Array(ZONES);
  readonly max = new Float32Array(ZONES);
  readonly kind = new Uint8Array(ZONES);
  readonly color = new Uint32Array(ZONES);
  readonly damage = new Float32Array(ZONES);
  readonly owner: string[] = new Array<string>(ZONES).fill('');
  private next = 0;

  add(kind: FieldKind, x: number, y: number, r: number, life: number, color: number, damage: number, owner: string): void {
    const i = this.next;
    this.next = (i + 1) % ZONES;
    this.kind[i] = FIELD_KINDS.indexOf(kind);
    this.x[i] = x;
    this.y[i] = y;
    this.r[i] = r;
    this.life[i] = this.max[i] = life;
    this.color[i] = color;
    this.damage[i] = damage;
    this.owner[i] = owner;
  }
  step(dt: number): void {
    for (let i = 0; i < ZONES; i++) if ((this.life[i] as number) > 0) this.life[i] = (this.life[i] as number) - dt;
  }
  /** Index of a live field of this kind covering the point, or -1. */
  at(kind: FieldKind, x: number, y: number): number {
    const k = FIELD_KINDS.indexOf(kind);
    for (let i = 0; i < ZONES; i++) {
      if ((this.life[i] as number) <= 0 || this.kind[i] !== k) continue;
      const dx = x - (this.x[i] as number);
      const dy = y - (this.y[i] as number);
      const r = this.r[i] as number;
      if (dx * dx + dy * dy <= r * r) return i;
    }
    return -1;
  }
}
