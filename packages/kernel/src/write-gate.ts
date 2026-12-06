// Writing at the start-up stage (02 Section 7.2): kernel does not write any event until both the execution record and the key library are in place. The plugins are bound to the entry for writing
// Line up first, key library.provide Write it in order; the new ones are in the back before they are empty, so the sequence is the sequence that happens. The door is open only once.
// Turn on when start failed: Queue writing ends with the same error. In the key library provide Before await The plugins that you write will not wait for the results. It's a mistake.

interface Queued { write(): Promise<void>; fail(error: Error): void }

export class WriteGate {
  readonly #queue: Queued[] = [];
  #open = false;
  #failure: Error | undefined;
  #drained: Promise<void> | undefined;

  run<T>(write: () => Promise<T>): Promise<T> {
    if (this.#failure !== undefined) return Promise.reject(this.#failure);
    if (this.#open) return write();
    return new Promise<T>((resolve, reject) => {
      this.#queue.push({ write: () => write().then(resolve, reject), fail: reject });
    });
  }

  /** Start writing queues in order; back to empty. Repeat call to get the same.*/
  open(): Promise<void> {
    this.#drained ??= this.#drain();
    return this.#drained;
  }

  /** The door never opens.undefined. */
  get drained(): Promise<void> | undefined {
    return this.#drained;
  }

  close(error: Error): void {
    this.#failure = error;
    for (const queued of this.#queue.splice(0)) queued.fail(error);
  }

  async #drain(): Promise<void> {
    for (let next = this.#queue.shift(); next !== undefined; next = this.#queue.shift()) await next.write();
    this.#open = true;
  }
}
