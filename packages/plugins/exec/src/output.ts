// 命令输出的两种处理（06 第 3.4 节）：cmd_run 结果里的“头 4 KB 加尾 12 KB”，和后台进程“最后 1 MB”的读取窗口（cmd_output 的 sinceOffset）；
// 另有启动时取登录环境的探测输出的解析（NUL 分隔）。字节偏移是从进程启动起累计的输出字节数。

export const HEAD_BYTES = 4096;
export const TAIL_BYTES = 12288;
/** 后台进程保留的输出：最后 1 MB（06 第 3.4 节“后台进程”）。 */
export const BACKGROUND_OUTPUT_BYTES = 1024 * 1024;

const isContinuation = (byte: number | undefined): boolean => byte !== undefined && (byte & 0xc0) === 0x80;
const decoder = new TextDecoder('utf-8', { fatal: false });

export interface HeadAndTail { head: string; tail: string; omittedBytes: number; truncated: boolean }

/** 不超过头加尾就全放进 head；超过就取头尾，切口退到字边界（不留半个字），中间省掉的字节数记在 omittedBytes。无效字节替换成 U+FFFD。 */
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
 * 边收边留头尾：只存最前面的 HEAD_BYTES+3 字节和最后的 TAIL_BYTES+3 字节（多的 3 个字节用来把切口退到字的边界），
 * 中间的不存，输出再大内存也有限。result() 与对完整输出调用 headAndTail 的结果一样（测试里逐一对过）。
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
      // 头和尾合起来盖住了全部：头在前，尾里与头重叠的部分去掉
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
  /** 返回内容的第一个字节在整个输出里的偏移。 */
  startOffset: number;
  /** 下次读从这里接着要。 */
  nextOffset: number;
  /** 请求的偏移早于窗口里还留着的部分时，丢掉了多少字节。 */
  missedBytes: number;
}

/** 只留最后 maxBytes 个字节的输出窗口。 */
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
   * 读成文字（cmd_output 用）。窗口按字节切，起点可能落在半个字上：开头残缺的字节照文档“无效字节替换”，每个变成 U+FFFD。
   * 末尾不完整的字（进程还在写，final 为 false）不解码、不算进 nextOffset，留到下次读，免得一个字被切成两半各变成替换字符；
   * 进程已退出（final 为 true）就把残缺的字节也替换掉、读到末尾。末尾是无效字节（不是还没写完的字）不扣留。
   */
  readText(sinceOffset: number, opts: { final: boolean }): { text: string; startOffset: number; nextOffset: number; missedBytes: number } {
    const raw = this.read(sinceOffset);
    const keep = opts.final ? raw.bytes.length : raw.bytes.length - incompleteTail(raw.bytes);
    return { text: decoder.decode(raw.bytes.subarray(0, keep)), startOffset: raw.startOffset, nextOffset: raw.startOffset + keep, missedBytes: raw.missedBytes };
  }
}

/** 末尾有几个字节属于一个还没写完的 UTF-8 字：最后一个起始字节后面的续字节不够它要的个数，且之间没有别的字节。 */
function incompleteTail(data: Uint8Array): number {
  for (let back = 1; back <= 3 && back <= data.length; back += 1) {
    const byte = data[data.length - back];
    if (byte === undefined || isContinuation(byte)) continue;
    // 合法的起始字节要几个字节；0xc0、0xc1、0xf5 以上不是合法的起始字节，按无效字节算，不扣留
    const needed = byte < 0x80 ? 1 : byte >= 0xc2 && byte <= 0xdf ? 2 : byte >= 0xe0 && byte <= 0xef ? 3 : byte >= 0xf0 && byte <= 0xf4 ? 4 : 1;
    return needed > back ? back : 0;
  }
  return 0;
}

/**
 * 解析取环境的探测命令（平台清单 shell.envProbeArgs，macOS 是登录 shell 里运行 env -0）的输出：以 NUL 分隔的“名=值”，
 * 整份都留（环境整份继承），值里带换行的变量不会拆错。没有等号的项、名字为空的项忽略；同名的后出现的覆盖先出现的；
 * 最后一项没有结尾的 NUL（输出被截断）照样收。取到之后盖在本机服务自己的环境上，再去掉 env.drop（env.ts）。
*/
export function parseEnvProbe(output: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const entry of output.split('\0')) {
    const equals = entry.indexOf('=');
    if (equals >= 1) found.set(entry.slice(0, equals), entry.slice(equals + 1));
  }
  return found;
}
