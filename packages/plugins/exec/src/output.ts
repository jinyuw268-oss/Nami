// Two processes for command output (06 Section 3.4): cmd_run The head of the result, four.KB Add 12 KB"and backstage process" last 1 MB" Read window (cmd_output It's...sinceOffset);
// The resolution of the detected output of the environment is also taken into account on startup (in the case of the detection output)NUL Separated). Bytes offset cumulative output bytes from process start.

export const HEAD_BYTES = 4096;
export const TAIL_BYTES = 12288;
/** Output retained by back-office process: final 1 MB (06 Section 3.4 "Resource Process" )*/
export const BACKGROUND_OUTPUT_BYTES = 1024 * 1024;

const isContinuation = (byte: number | undefined): boolean => byte !== undefined && (byte & 0xc0) === 0x80;
const decoder = new TextDecoder('utf-8', { fatal: false });

export interface HeadAndTail { head: string; tail: string; omittedBytes: number; truncated: boolean }

/** Put it all in the end.head;exceeding the head end, and exiting the bytes to the boundary (without half a word), with the number of bytes saved in the middle omittedBytes... that is not valid bytes to U+FFFD. */
export function headAndTail(data: Uint8Array): HeadAndTail {
  if (data.length <= HEAD_BYTES + TAIL_BYTES) return { head: decoder.decode(data), tail: '', omittedBytes: 0, truncated: false };
  let headEnd = HEAD_BYTES;
  while (headEnd > 0 && isContinuation(data[headEnd])) headEnd -= 1;
  let tailStart = data.length - TAIL_BYTES;
  while (tailStart < data.length && isContinuation(data[tailStart])) tailStart += 1;
  return {
    head: decoder.decode(data.subarray(0, headEnd)),
    tail: decoder.decode(data.subarray(tailStart)),
    omittedBytes: tailStart - headEnd,
    truncated: true,
  };
}

/**
 * Left the end: only the front HEAD_BYTES+3 Bytes and Last TAIL_BYTES+3 Bytes (more than 3 bytes to draw the cut back to the boundary of the word),
 * The middle is missing, and the output is limited.result () Call to complete output headAndTail The results are the same.
 */
export class HeadTailCollector {
  readonly #head = new Uint8Array(HEAD_BYTES + 3);
  #headLength = 0;
  readonly #tail = new OutputWindow(TAIL_BYTES + 3);
  #total = 0;

  get totalBytes(): number { return this.#total; }

  append(data: Uint8Array): void {
    if (data.length === 0) return;
    if (this.#headLength < this.#head.length) {
      const room = this.#head.length - this.#headLength;
      this.#head.set(data.subarray(0, room), this.#headLength);
      this.#headLength += Math.min(room, data.length);
    }
    this.#tail.append(data);
    this.#total += data.length;
  }

  result(): HeadAndTail {
    const tailBytes = this.#tail.read(0).bytes;
    if (this.#total <= HEAD_BYTES + TAIL_BYTES) {
      // The head and tail are covered in the whole: head ahead, end with the overlapping part.
      const overlap = this.#headLength + tailBytes.length - this.#total;
      const whole = new Uint8Array(this.#total);
      whole.set(this.#head.subarray(0, this.#headLength));
      whole.set(tailBytes.subarray(overlap), this.#headLength);
      return headAndTail(whole);
    }
    let headEnd = HEAD_BYTES;
    while (headEnd > 0 && isContinuation(this.#head[headEnd])) headEnd -= 1;
    let tailStart = tailBytes.length - TAIL_BYTES;
    while (tailStart < tailBytes.length && isContinuation(tailBytes[tailStart])) tailStart += 1;
    return {
      head: decoder.decode(this.#head.subarray(0, headEnd)),
      tail: decoder.decode(tailBytes.subarray(tailStart)),
      omittedBytes: this.#total - (tailBytes.length - tailStart) - headEnd,
      truncated: true,
    };
  }
}

export interface WindowRead {
  bytes: Uint8Array;
  /** Returns the first byte of the content to offset the entire output.*/
  startOffset: number;
  /** Next time, I'll take it from here.*/
  nextOffset: number;
  /** The request was pre-empted by how much byte it was left behind.*/
  missedBytes: number;
}

/** Only the last.maxBytes An output window bytes.*/
export class OutputWindow {
  readonly #max: number;
  #chunks: Uint8Array[] = [];
  #retained = 0;
  #total = 0;

  constructor(maxBytes: number = BACKGROUND_OUTPUT_BYTES) {
    if (!Number.isInteger(maxBytes) || maxBytes < 1) throw new RangeError(`窗口大小要正整数：${maxBytes}`);
    this.#max = maxBytes;
  }

  get totalBytes(): number { return this.#total; }

  append(data: Uint8Array): void {
    if (data.length === 0) return;
    const piece = data.length > this.#max ? data.slice(data.length - this.#max) : data.slice();
    this.#total += data.length;
    this.#chunks.push(piece);
    this.#retained += piece.length;
    while (this.#retained > this.#max) {
      const first = this.#chunks[0];
      if (first === undefined) break;
      const excess = this.#retained - this.#max;
      if (first.length <= excess) { this.#chunks.shift(); this.#retained -= first.length; } else { this.#chunks[0] = first.subarray(excess); this.#retained -= excess; }
    }
  }

  read(sinceOffset: number): WindowRead {
    const windowStart = this.#total - this.#retained;
    const from = Math.min(Math.max(sinceOffset, windowStart), this.#total);
    const joined = new Uint8Array(this.#retained);
    let at = 0;
    for (const chunk of this.#chunks) { joined.set(chunk, at); at += chunk.length; }
    return { bytes: joined.subarray(from - windowStart), startOffset: from, nextOffset: this.#total, missedBytes: Math.max(0, windowStart - sinceOffset) };
  }

  /**
   * Read to Text (in cmd_output (Performance)... window by bytes, starting from half a word: the missing bytes at the beginning are "invalid bytes replacement" in the document, each becoming U+FFFD.
   * The last words are incomplete (the process is still in progress, and the process is not complete).final Yes false It's not decoded. It's not included.nextOffset, until the next reading, so that one word is cut in half and replaced by a replacement character;
   * Process exited (final Yes true And then you replace the missing bytes, and you read them to the end. The end is invalid bytes (not words that are not finished) and you don't hold them.
   */
  readText(sinceOffset: number, opts: { final: boolean }): { text: string; startOffset: number; nextOffset: number; missedBytes: number } {
    const raw = this.read(sinceOffset);
    const keep = opts.final ? raw.bytes.length : raw.bytes.length - incompleteTail(raw.bytes);
    return { text: decoder.decode(raw.bytes.subarray(0, keep)), startOffset: raw.startOffset, nextOffset: raw.startOffset + keep, missedBytes: raw.missedBytes };
  }
}

/** There are a few bytes at the end that one is not finished.UTF-8 Word: The last one after the beginning is not enough number of bytes to get it, and there's no other bytes between.*/
function incompleteTail(data: Uint8Array): number {
  for (let back = 1; back <= 3 && back <= data.length; back += 1) {
    const byte = data[data.length - back];
    if (byte === undefined || isContinuation(byte)) continue;
    // (a) The valid starting bytes require several bytes; 0xc0, 0xc1, 0xf5 The above is not a valid starting byte, is invalid byte and is not withheld
    const needed = byte < 0x80 ? 1 : byte >= 0xc2 && byte <= 0xdf ? 2 : byte >= 0xe0 && byte <= 0xef ? 3 : byte >= 0xf0 && byte <= 0xf4 ? 4 : 1;
    return needed > back ? back : 0;
  }
  return 0;
}

/**
 * Detection orders to dissect the environment (platform list)shell.envProbeArgs, macOS It's login.shell Run in env-0) output: by NUL Separated by "name = value",
 * (a) The whole copy (the whole of the environment inherited), with the variable of the value with the line change not being broken wrong... there are no equal numbers of entries and the name is empty is ignored; the same name appears after the cover first;
 * The last one without an end.NUL Take it. Then you'll put it on the machine's own environment and then remove it.env.drop (env.ts).
*/
export function parseEnvProbe(output: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const entry of output.split('\0')) {
    const equals = entry.indexOf('=');
    if (equals >= 1) found.set(entry.slice(0, equals), entry.slice(equals + 1));
  }
  return found;
}
