export type Priority = "interactive" | "background";

interface Waiting {
  priority: Priority;
  onMove: (ahead: number) => void;
  start: () => void;
}

export class QueueFull extends Error {}

/**
 * Hands out the places in which `claude` may run. Interactive questions go
 * ahead of background ones, and background work never takes the last place, so
 * a reader does not have to wait for a wiki build to finish.
 */
export class Slots {
  readonly #total: number;
  readonly #maxWaiting: number;
  #running: Record<Priority, number> = { interactive: 0, background: 0 };
  #waiting: Waiting[] = [];

  constructor(total = 2, maxWaiting = 50) {
    this.#total = total;
    this.#maxWaiting = maxWaiting;
  }

  get running(): number {
    return this.#running.interactive + this.#running.background;
  }
  get waiting(): number {
    return this.#waiting.length;
  }

  /**
   * Resolves with the function that gives the place back. `onMove` hears how
   * many are ahead, at first and on each change. Aborting leaves the queue.
   */
  take(priority: Priority, signal: AbortSignal, onMove: (ahead: number) => void): Promise<() => void> {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      const leave = () => {
        this.#waiting = this.#waiting.filter((w) => w !== entry);
        reject(signal.reason);
        this.#advance();
      };
      const entry: Waiting = {
        priority, onMove,
        start: () => {
          signal.removeEventListener("abort", leave);
          this.#running[priority]++;
          let held = true;
          resolve(() => {
            if (!held) return;
            held = false;
            this.#running[priority]--;
            this.#advance();
          });
        },
      };
      if (this.#fits(priority) && !this.#waiting.some((w) => this.#fits(w.priority))) return entry.start();
      if (this.#waiting.length >= this.#maxWaiting) return reject(new QueueFull());
      signal.addEventListener("abort", leave, { once: true });
      const at = priority === "interactive" ? this.#waiting.findIndex((w) => w.priority === "background") : -1;
      this.#waiting.splice(at < 0 ? this.#waiting.length : at, 0, entry);
      this.#tell();
    });
  }

  #fits(priority: Priority): boolean {
    if (this.running >= this.#total) return false;
    return priority === "interactive" || this.#total === 1 || this.#running.background < this.#total - 1;
  }

  #advance(): void {
    for (;;) {
      const next = this.#waiting.find((w) => this.#fits(w.priority));
      if (!next) break;
      this.#waiting = this.#waiting.filter((w) => w !== next);
      next.start();
    }
    this.#tell();
  }

  #tell(): void {
    this.#waiting.forEach((w, ahead) => w.onMove(ahead));
  }
}
