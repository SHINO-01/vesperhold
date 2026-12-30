/**
 * Runs generator jobs in small slices so texture synthesis never blocks a frame.
 * Jobs yield often; the batcher stops as soon as the frame budget is spent.
 */
export type Job = Generator<void, void, void>;

interface Queued {
  job: Job;
  priority: number;
  done: () => void;
}

export class MicroBatcher {
  private queue: Queued[] = [];
  budgetMs = 7;

  get pending(): number {
    return this.queue.length;
  }

  add(job: Job, priority = 0): Promise<void> {
    return new Promise((resolve) => {
      const item: Queued = { job, priority, done: resolve };
      let i = this.queue.length;
      while (i > 0 && (this.queue[i - 1] as Queued).priority < priority) i--;
      this.queue.splice(i, 0, item);
    });
  }

  /** Spend at most `budget` milliseconds on queued work. */
  pump(budget = this.budgetMs): void {
    if (this.queue.length === 0) return;
    const end = performance.now() + budget;
    while (this.queue.length > 0) {
      const head = this.queue[0] as Queued;
      if (head.job.next().done) {
        this.queue.shift();
        head.done();
      }
      if (performance.now() >= end) return;
    }
  }
}
