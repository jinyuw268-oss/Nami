// 启动阶段的写入关口（02 第 7.2 节）：执行记录和密钥库都有担任者之前，内核不写任何事件。各插件经绑定入口的写入
// 先排队，密钥库 provide 时按先后写入；排空之前新来的也排在后面，所以顺序就是发生的先后。关口只开一次。
// 启动失败时关上：排队的写入以同一个错误结束。在密钥库 provide 之前 await 自己的写入的插件会等不到结果，这是用法错误。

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

  /** 开始按先后写入排队的；返回排空时完成。重复调用拿到同一个。 */
  open(): Promise<void> {
    this.#drained ??= this.#drain();
    return this.#drained;
  }

  /** 关口从没开过时是 undefined。 */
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
