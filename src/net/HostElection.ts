/** Oldest member leads. Ties fall to the lexically smaller id. Every peer computes the same answer. */
export class HostElection {
  private readonly members = new Map<string, number>();
  private leader: string | null = null;

  set(id: string, joinedAt: number): void {
    this.members.set(id, joinedAt);
    this.elect();
  }
  delete(id: string): void {
    this.members.delete(id);
    this.elect();
  }
  has(id: string): boolean {
    return this.members.has(id);
  }
  get host(): string | null {
    return this.leader;
  }
  get size(): number {
    return this.members.size;
  }
  private elect(): void {
    let best: string | null = null;
    let at = Infinity;
    for (const [id, t] of this.members) {
      if (t < at || (t === at && (best === null || id < best))) {
        best = id;
        at = t;
      }
    }
    this.leader = best;
  }
}
