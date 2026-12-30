/** Plays remote movement back 100 ms late, blending between the two samples around that moment. */
export const INTERP_DELAY = 100;
const N = 12;

export class SnapshotInterpolator {
  private readonly t = new Float64Array(N);
  private readonly px = new Float32Array(N);
  private readonly py = new Float32Array(N);
  private head = 0;
  private count = 0;
  x = 0;
  y = 0;
  /** Current speed in tiles per second, used to drive the walk cycle. */
  speed = 0;

  push(time: number, x: number, y: number): void {
    if (this.count > 0) {
      const last = (this.head + N - 1) % N;
      if (time <= (this.t[last] as number)) return;
      // After a pause or a jump, restart rather than glide across the map.
      if (Math.abs((this.px[last] as number) - x) + Math.abs((this.py[last] as number) - y) > 6) this.count = 0;
    }
    if (this.count === 0) {
      this.x = x;
      this.y = y;
    }
    this.t[this.head] = time;
    this.px[this.head] = x;
    this.py[this.head] = y;
    this.head = (this.head + 1) % N;
    if (this.count < N) this.count++;
  }

  /** Writes the blended position to `x`, `y`. */
  sample(now: number): void {
    if (this.count === 0) return;
    const at = now - INTERP_DELAY;
    let b = (this.head + N - 1) % N;
    this.speed = 0;
    if (at >= (this.t[b] as number)) {
      this.x = this.px[b] as number;
      this.y = this.py[b] as number;
      return;
    }
    for (let i = 1; i < this.count; i++) {
      const a = (b + N - 1) % N;
      const ta = this.t[a] as number;
      const tb = this.t[b] as number;
      if (at >= ta) {
        const k = (at - ta) / (tb - ta);
        const dx = (this.px[b] as number) - (this.px[a] as number);
        const dy = (this.py[b] as number) - (this.py[a] as number);
        this.x = (this.px[a] as number) + dx * k;
        this.y = (this.py[a] as number) + dy * k;
        this.speed = (Math.sqrt(dx * dx + dy * dy) / (tb - ta)) * 1000;
        return;
      }
      b = a;
    }
    this.x = this.px[b] as number;
    this.y = this.py[b] as number;
  }

  reset(): void {
    this.count = 0;
  }
}
