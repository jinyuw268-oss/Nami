// 共用的 SSE 读取层（03 第 4.2 节）：字节按 UTF-8 增量解码，按 \n、\r\n、\r 分行，event、data 拼成事件，冒号开头的是注释。
// 字段规则照 WHATWG HTML 的 Server-sent events 一节（冒号后去掉一个空格；没有 data 的事件不派发；id、retry 与这里无关，忽略）。
// “每收到一块字节就重置无响应计时”（第 4 条）归调用方：它每次 push 前自己重置。

export type SseItem =
  | { readonly kind: 'event'; readonly event: string; readonly data: string }   // 没写 event: 时 event 为 ''
  | { readonly kind: 'comment'; readonly text: string };                       // 冒号之后的原文（如 ' keep-alive'）

export type SsePush =
  | { readonly ok: true; readonly items: readonly SseItem[] }
  | { readonly ok: false; readonly reason: 'event_too_large' };                 // 03 第 4.2 节第 3 条：按 protocol 失败

const DEFAULT_MAX_EVENT_BYTES = 8 * 1024 * 1024;
const UTF8_MAX_BYTES_PER_UNIT = 3;   // 一个 UTF-16 码元最多 3 个 UTF-8 字节，先用它粗估，接近上限时再精算

export class SseReader {
  readonly maxEventBytes: number;
  private readonly decoder = new TextDecoder('utf-8', { ignoreBOM: false });
  private partial = '';          // 还没遇到换行的半行
  private skipLf = false;        // 上一块以 \r 结尾：下一块开头的 \n 与它是同一个换行
  private eventName = '';
  private dataLines: string[] = [];
  private eventBytes = 0;        // 当前事件已收的完整行的字节数
  private broken = false;

  constructor(options: { maxEventBytes?: number } = {}) {
    this.maxEventBytes = options.maxEventBytes ?? DEFAULT_MAX_EVENT_BYTES;
  }

  push(bytes: Uint8Array): SsePush {
    if (this.broken) return { ok: false, reason: 'event_too_large' };
    const decoded = this.decoder.decode(bytes, { stream: true });
    const text = this.skipLf && decoded.startsWith('\n') ? decoded.slice(1) : decoded;
    if (decoded.length > 0) this.skipLf = text.endsWith('\r');
    const items: SseItem[] = [];
    const lines = (this.partial + text).split(/\r\n|\r|\n/);
    this.partial = lines.pop() ?? '';
    for (const line of lines) {
      if (!this.takeLine(line, items)) return this.fail();
    }
    if (this.tooLarge(this.partial)) return this.fail();
    return { ok: true, items };
  }

  /** 连接关闭时调；没以空行收尾的半截事件按 SSE 的规则丢掉。 */
  end(): { droppedPartial: boolean } {
    const tail = this.decoder.decode();
    const droppedPartial = this.partial.length > 0 || tail.length > 0 || this.dataLines.length > 0 || this.eventName !== '';
    this.partial = '';
    this.resetEvent();
    return { droppedPartial };
  }

  private fail(): SsePush {
    this.broken = true;
    return { ok: false, reason: 'event_too_large' };
  }

  private tooLarge(pending: string): boolean {
    if (this.eventBytes + pending.length * UTF8_MAX_BYTES_PER_UNIT <= this.maxEventBytes) return false;
    return this.eventBytes + Buffer.byteLength(pending, 'utf8') > this.maxEventBytes;
  }

  private resetEvent(): void {
    this.eventName = '';
    this.dataLines = [];
    this.eventBytes = 0;
  }

  // 返回 false 表示事件超过上限。
  private takeLine(line: string, items: SseItem[]): boolean {
    if (line === '') {
      if (this.dataLines.length > 0) items.push({ kind: 'event', event: this.eventName, data: this.dataLines.join('\n') });
      this.resetEvent();
      return true;
    }
    if (this.tooLarge(line)) return false;
    this.eventBytes += Buffer.byteLength(line, 'utf8') + 1;
    if (line.startsWith(':')) {
      items.push({ kind: 'comment', text: line.slice(1) });
      return true;
    }
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') this.eventName = value;
    else if (field === 'data') this.dataLines.push(value);
    return true;
  }
}
