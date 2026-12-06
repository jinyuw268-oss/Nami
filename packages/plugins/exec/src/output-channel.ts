// Time channel for command output (CommandRun.output: Give the read piece to the consumer in the order in which it arrives. The complete output saves a large amount of content, and this channel is only shown for display purposes.
// No one can read it.MAX_UNREAD_BYTES Over and above the old ones, before a command to brush out the memory is eaten.
const MAX_UNREAD_BYTES = 4 * 1024 * 1024;

export class OutputChannel<T extends { bytes: Uint8Array }> implements AsyncIterable<T> {
  #queue: T[] = [];
  #queued = 0;
  #ended = false;
  #wake: (() => void) | undefined;

  push(item: T): void {
    if (this.#ended) return;
    this.#queue.push(item);
    this.#queued += item.bytes.length;
    while (this.#queued > MAX_UNREAD_BYTES && this.#queue.length > 1) {
      const dropped = this.#queue.shift();
      if (dropped !== undefined) this.#queued -= dropped.bytes.length;
    }
    this.#wake?.();
  }

  end(): void {
    this.#ended = true;
    this.#wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<T> {
    for (;;) {
      const next = this.#queue.shift();
      if (next !== undefined) { this.#queued -= next.bytes.length; yield next; continue; }
      if (this.#ended) return;
      await new Promise<void>((resolve) => { this.#wake = resolve; });
      this.#wake = undefined;
    }
  }
}
