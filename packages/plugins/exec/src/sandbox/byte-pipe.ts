// A byte stream that can be written and ended: Standard output of the packaging process, standard error is handed over from here to the caller.
// Not directly.Node The following is a list of the main components of the process: leftovers), the flow will never end by itself;
// Here's the starter, reading in the outcome document, waiting for a little while, to close the case, to call the file.for await Clean end, no "off early".

export class BytePipe implements AsyncIterable<Uint8Array> {
  readonly #queue: Uint8Array[] = [];
  #ended = false;
  #wake: (() => void) | undefined;

  push(bytes: Uint8Array): void {
    if (this.#ended) return;
    this.#queue.push(bytes);
    this.#wake?.();
  }

  end(): void {
    this.#ended = true;
    this.#wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<Uint8Array> {
    for (;;) {
      const next = this.#queue.shift();
      if (next !== undefined) {
        yield next;
        continue;
      }
      if (this.#ended) return;
      await new Promise<void>((resolve) => { this.#wake = resolve; });
      this.#wake = undefined;
    }
  }
}
