// Standard output by line: one line per pipe JSON The block can be broken at any location and left in the next piece in half row.
// One line above the ceiling loses the line.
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
