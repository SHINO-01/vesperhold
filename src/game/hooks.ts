/** What the simulation asks of the screen, the speakers and the interface. All three are optional in tests. */
import type { SkillDef } from './content/skills.ts';
import type { Era } from '../net/WorldStateSnapshot.ts';
import type { ActMsg } from '../net/BackendAdapter.ts';
import type { Spot } from './World.ts';

export type Tone = 'plain' | 'good' | 'bad' | 'gold';
export type PanelId = 'inventory' | 'alchemy' | 'hero' | 'journal' | 'people' | 'chronicle' | 'contracts' | 'market' | 'tavern' | 'stable' | 'map' | 'settings' | 'npc' | 'wyrm' | 'emote' | 'jam' | 'echo';

export interface UiHooks {
  toast(text: string, tone?: Tone): void;
  /** Visual stand-in for a sound that matters. */
  caption(text: string): void;
  open(panel: PanelId, spot?: Spot): void;
  close(): void;
  chat(name: string, text: string, kind: 'say' | 'emote' | 'system'): void;
  /** The hero or world changed; open panels should redraw. */
  changed(): void;
  era(era: Era): void;
  read(title: string, text: string): void;
}
export type Cue =
  | 'stone' | 'mud' | 'water' | 'swing' | 'hit' | 'hurt' | 'slain' | 'harvest' | 'brew' | 'coin' | 'paper' | 'bell' | 'falseBell'
  | 'chime' | 'rift' | 'cast' | 'flare' | 'whistle' | 'seal' | 'growl' | 'screech' | 'voice' | 'down' | 'thunder' | 'era' | 'mule' | 'lantern' | 'error';
export interface AudioHooks {
  cue(id: Cue, x: number, y: number, gain?: number): void;
  jam(instrument: number, note: number, x: number, y: number): void;
}
export interface FxHooks {
  /** `who` is a player uid, `me`, `mob:<index>` or a spot id. */
  bubble(who: string, text: string, voice: boolean): void;
  float(text: string, x: number, y: number, color: number): void;
  burst(x: number, y: number, z: number, n: number, color: number, glow: boolean): void;
  cast(def: SkillDef, act: ActMsg): void;
  shake(amount: number): void;
}
export const silentUi: UiHooks = { toast() {}, caption() {}, open() {}, close() {}, chat() {}, changed() {}, era() {}, read() {} };
export const silentAudio: AudioHooks = { cue() {}, jam() {} };
export const silentFx: FxHooks = { bubble() {}, float() {}, burst() {}, cast() {}, shake() {} };
