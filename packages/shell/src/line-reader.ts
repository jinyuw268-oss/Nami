// 标准输出按行切：管道上每行一条 JSON（08 第 9.2 节）。块可以在任何位置断开，半行留到下一块。
// 一行超过上限就丢掉这一行（不是合法消息，也不能让缓冲区无限涨）。
export const MAX_LINE_CHARS = 1 << 20;

export interface LineBatch { lines: string[]; dropped: number }

export class LineReader {
  #buffer = '';
  #skipping = false;

  push(text: string): LineBatch {
    const lines: string[] = [];
    let dropped = 0;
    let rest = text;
    for (;;) {
      const at = rest.indexOf('\n');
      if (at === -1) break;
      const piece = rest.slice(0, at);
      rest = rest.slice(at + 1);
      const line = this.#skipping ? undefined : `${this.#buffer}${piece}`;
      this.#buffer = '';
      if (line === undefined || line.length > MAX_LINE_CHARS) {
        dropped += 1;
        this.#skipping = false;
        continue;
      }
      lines.push(line.endsWith('\r') ? line.slice(0, -1) : line);
    }
    if (!this.#skipping) {
      this.#buffer += rest;
      if (this.#buffer.length > MAX_LINE_CHARS) {
        this.#buffer = '';
        this.#skipping = true;
      }
    }
    return { lines, dropped };
  }
}
