// SSE 的增量解析（08 第 8.2 节末条）：按字节流读，流式 TextDecoder 处理跨块的多字节字符；认 \n 和 \r\n；
// 冒号开头的行是注释；多行 data 用 \n 拼接（服务端不发，但要容忍）；retry 与不认识的字段忽略。只交出带 data 的事件。
export interface SseEvent { event: string | undefined; id: string | undefined; data: string }

export class SseParser {
  readonly #decoder = new TextDecoder();
  #pending = '';
  #data: string[] = [];
  #event: string | undefined;
  #id: string | undefined;

  push(chunk: Uint8Array): SseEvent[] {
    const text = this.#pending + this.#decoder.decode(chunk, { stream: true });
    const out: SseEvent[] = [];
    let start = 0;
    for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', start)) {
      const line = text.slice(start, text.charAt(end - 1) === '\r' && end > start ? end - 1 : end);
      start = end + 1;
      const event = this.#line(line);
      if (event !== undefined) out.push(event);
    }
    this.#pending = text.slice(start);
    return out;
  }

  #line(line: string): SseEvent | undefined {
    if (line === '') return this.#dispatch();
    if (line.startsWith(':')) return undefined;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    const raw = colon < 0 ? '' : line.slice(colon + 1);
    const value = raw.startsWith(' ') ? raw.slice(1) : raw;
    if (field === 'data') this.#data.push(value);
    else if (field === 'event') this.#event = value;
    else if (field === 'id') this.#id = value;
    return undefined;
  }

  #dispatch(): SseEvent | undefined {
    const event = this.#data.length === 0 ? undefined : { event: this.#event, id: this.#id, data: this.#data.join('\n') };
    this.#data = [];
    this.#event = undefined;
    this.#id = undefined;
    return event;
  }
}
