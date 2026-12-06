// 把标准输入的文本块切成一行一条（08 第 9.2 节：每行一条 JSON）。块可以在任意位置断开，所以要攒着；
// 一行长到离谱（没有换行就超过上限）时丢掉这一行直到下一个换行，并报告一次，不让缓冲无限涨。
// 这里只做文本，不碰 process 的标准输入输出：谁把它们接进来由内核的入口决定。

/** 单行字符数上限。08 没写数；组件报告是最大的一条，几 KB，所以 1 MiB 绰绰有余。暂定。 */
export const MAX_LINE_CHARS = 1_048_576;

export type LineItem = { kind: 'line'; text: string } | { kind: 'too_long' };

export class LineSplitter {
  readonly #max: number;
  #buffer = '';
  #discarding = false;

  constructor(maxChars: number = MAX_LINE_CHARS) {
    if (!Number.isSafeInteger(maxChars) || maxChars < 1) throw new RangeError(`单行上限要是正整数，实际是 ${maxChars}`);
    this.#max = maxChars;
  }

  /** 收一块文本，返回这一块凑齐的整行；行尾的 \r 去掉，空行跳过。 */
  push(chunk: string): LineItem[] {
    const items: LineItem[] = [];
    let rest = chunk;
    for (;;) {
      const newline = rest.indexOf('\n');
      if (newline < 0) break;
      const piece = rest.slice(0, newline);
      rest = rest.slice(newline + 1);
      if (this.#discarding) {
        this.#discarding = false;
        this.#buffer = '';
        continue;
      }
      this.#emit(this.#buffer + piece, items);
      this.#buffer = '';
    }
    if (!this.#discarding) {
      this.#buffer += rest;
      if (this.#buffer.length > this.#max) {
        items.push({ kind: 'too_long' });
        this.#discarding = true;
        this.#buffer = '';
      }
    }
    return items;
  }

  /** 输入结束：没有换行收尾的最后一段算一行。 */
  end(): LineItem[] {
    const items: LineItem[] = [];
    if (!this.#discarding) this.#emit(this.#buffer, items);
    this.#buffer = '';
    this.#discarding = false;
    return items;
  }

  #emit(raw: string, items: LineItem[]): void {
    const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (text.length === 0) return;
    if (text.length > this.#max) items.push({ kind: 'too_long' });
    else items.push({ kind: 'line', text });
  }
}
