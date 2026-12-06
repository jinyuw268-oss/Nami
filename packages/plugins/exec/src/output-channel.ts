// 命令输出的实时通道（CommandRun.output）：把读到的块按到达顺序交给消费者。完整输出另存大块内容，这条通道只给显示用，
// 没人读时最多留 MAX_UNREAD_BYTES，超过从最旧的丢，免得一条狂刷输出的命令把内存吃光。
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
