/** Small groups. Everyone in one repeats its id, so there is no leader to lose when somebody closes the tab. */
import type { Game } from './Game.ts';

export const MAX_PARTY = 5;
/** Kills by the rest of the group count for you inside this distance. */
export const SHARE_RANGE = 30;
const REPEAT = 5;

export class Party {
  private readonly game: Game;
  id = '';
  /** Everyone else in the group, by uid. Kept while they are out of range. */
  readonly members = new Map<string, string>();
  /** Invitations waiting for an answer: uid to group id and name. */
  readonly asks = new Map<string, { id: string; name: string }>();
  private t = 0;

  constructor(game: Game) {
    this.game = game;
  }
  has(uid: string): boolean {
    return this.members.has(uid);
  }
  invite(uid: string): void {
    const g = this.game;
    const peer = g.net.peers.get(uid);
    if (!peer || this.has(uid)) return;
    if (this.members.size + 1 >= MAX_PARTY) {
      g.ui.toast(`A group can hold ${MAX_PARTY} people.`, 'bad');
      return;
    }
    if (!this.id) this.id = crypto.randomUUID().slice(0, 12);
    g.net.social({ k: 'invite', to: uid, id: this.id });
    this.tell();
    g.ui.toast(`You asked ${peer.card.name} to join you.`);
  }
  accept(uid: string): void {
    const ask = this.asks.get(uid);
    if (!ask) return;
    this.asks.clear();
    this.members.clear();
    this.id = ask.id;
    this.members.set(uid, ask.name);
    this.tell();
    this.game.ui.toast(`You're travelling with ${ask.name}. Kills within sight of each other count for both of you.`, 'good');
    this.game.ui.changed();
  }
  decline(uid: string): void {
    this.asks.delete(uid);
    this.game.ui.changed();
  }
  leave(): void {
    this.id = '';
    this.members.clear();
    this.tell();
    this.game.ui.changed();
  }
  private tell(): void {
    this.t = REPEAT;
    this.game.net.social({ k: 'group', id: this.id });
  }
  /** Once a second. */
  tick(): void {
    if (this.id && --this.t <= 0) this.tell();
  }

  onInvite(uid: string, name: string, id: string): void {
    if (!id || id === this.id || this.asks.size > 8) return;
    this.asks.set(uid, { id, name });
    this.game.ui.toast(`${name} wants to travel with you. Open People to answer.`, 'gold');
    this.game.ui.changed();
  }
  onGroup(uid: string, name: string, id: string): void {
    const was = this.has(uid);
    const is = this.id !== '' && id === this.id;
    if (is === was) return;
    if (is) {
      if (this.members.size + 1 >= MAX_PARTY) return;
      this.members.set(uid, name);
      this.game.ui.toast(`${name} joined your group.`, 'good');
    } else {
      this.members.delete(uid);
      this.game.ui.toast(`${name} left your group.`);
    }
    this.game.ui.changed();
  }
}
