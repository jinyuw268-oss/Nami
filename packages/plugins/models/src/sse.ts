// Common SSE Read layer (03 #4.2 bytes): bytes by UTF-8 Incremental decode, press \\n,\r\n,\r Branch, event, data Scramble the event. The colon starts with an annotation.
// Field rules WHATWG HTML It's...Server-sent events Section (one space removed after the colon; no data (b) The incident is not sent; id, retry It's not about here, it's not about here.
// "Replace the non-response timer for every piece of byte received" (article 4) to the caller: every time it push Reset yourself before.

export type SseItem =
  | { readonly kind: 'event'; readonly event: string; readonly data: string }   // I didn't write it.event: Time event"for'"
  | { readonly kind: 'comment'; readonly text: string };                       // Quoted after the colon (e.g. ')keep-alive')

export type SsePush =
  | { readonly ok: true; readonly items: readonly SseItem[] }
  | { readonly ok: false; readonly reason: 'event_too_large' };                 // 03 Section 4.2 3 protocol Failed

const DEFAULT_MAX_EVENT_BYTES = 8 * 1024 * 1024;
const UTF8_MAX_BYTES_PER_UNIT = 3;   // One.UTF-16 3 at most UTF-8 Bytes, use it to estimate rough, close to the upper limit before actuarial.

export class SseReader {
  readonly maxEventBytes: number;
  private readonly decoder = new TextDecoder('utf-8', { ignoreBOM: false });
  private partial = '';          // I haven't seen a change of line yet.
  private skipLf = false;        // \ Previous piece to r End: \\ beginning of the next piece n The same line with it.
  private eventName = '';
  private dataLines: string[] = [];
  private eventBytes = 0;        // Number of bytes of complete line received by current event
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

  /** Connect to close-up tunes; half-event that did not end with empty lines by SSE The rules are gone.*/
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

  // Back false The incident is above the ceiling.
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
