// 一条能写入、能结束的字节流：包装进程的标准输出、标准错误从这里交给调用方。
// 不直接交 Node 的可读流，因为包装进程结束后，逃出进程组的后代可能还攥着管道的另一头（leftovers），流永远不会自己结束；
// 这里由启动器在“结果文件读到、再等一小会儿”之后主动收尾，调用方的 for await 干净地结束，不抛“提前关闭”。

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
