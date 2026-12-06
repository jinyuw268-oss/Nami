// Cut the text blocks entered by standard into one row (08 Section 9.2: one in each row)JSON... the blocks can be broken at any location, so they must be preserved;
// One line is dropped when the long line is out of line (over the ceiling without a line change) and the next line is out of line and reports once to keep the buffer from going indefinitely.
// It's just text, not touch.process Standard input output: who will take them in is determined by the kernel entrance.

/** Maximum number of single-line characters.08 unnumbered; component report is the largest item, several KB, so 1 MiB More than enough.*/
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

  /** Collect a piece of text, return this piece of whole; end of line \\r Get rid of it, you skip.*/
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

  /** Enter end: No last line of line ending with line change.*/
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
