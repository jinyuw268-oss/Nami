// 管线第 6 步的输出（04 第 5.3 节第 6 步，10 SR-53）：每个调用每一路输出一个 RedactStream（journal 出口），
// 放出的部分写成 tool.output_delta（非持久，offset 按 UTF-16 码元），结束时 flush；命中已保存的密钥写 secret.leak_blocked。
import type { Clock, Journal, Logger, RedactStream, SecretRedactor } from '@product/contracts';
import type { ToolCallId } from '@product/protocol';
import { leakBlocked, outputDelta, type CallScope } from './events.js';

export interface OutputDeps { journal: Pick<Journal, 'append'>; redactor: SecretRedactor; clock: Clock; log: Logger }

type Stream = 'stdout' | 'stderr';

/** 输出片段写不进去只记日志（不持久，结果以 tool.call_finished 为准）；secret.leak_blocked 照常写，写不进去和别的持久事件一样往上抛。 */
export class OutputWriter {
  readonly #deps: OutputDeps;
  readonly #scope: CallScope;
  readonly #id: ToolCallId;
  readonly #streams = new Map<Stream, { redact: RedactStream; offset: number }>();
  #writes: Promise<void> = Promise.resolve();

  constructor(deps: OutputDeps, scope: CallScope, id: ToolCallId) {
    this.#deps = deps;
    this.#scope = scope;
    this.#id = id;
  }

  push(stream: Stream, text: string): void {
    let s = this.#streams.get(stream);
    if (s === undefined) {
      s = { redact: this.#deps.redactor.stream('journal'), offset: 0 };
      this.#streams.set(stream, s);
    }
    this.#write(stream, s, s.redact.push(text));
  }

  async close(): Promise<void> {
    for (const [stream, s] of this.#streams) this.#write(stream, s, s.redact.flush());
    await this.#writes;
    const hits = [...this.#streams.values()].flatMap((s) => s.redact.hits);
    if (hits.length === 0) return;
    await this.#deps.journal.append(leakBlocked(this.#scope, this.#id, 'journal', hits, this.#deps.clock.now(), { eventType: 'tool.output_delta' }));
  }

  #write(stream: Stream, s: { offset: number }, text: string): void {
    if (text === '') return;
    const draft = outputDelta(this.#scope, { toolCallId: this.#id, stream, offset: s.offset, text });
    s.offset += text.length;
    this.#writes = this.#writes.then(async () => {
      try {
        await this.#deps.journal.append([draft]);
      } catch (error) {
        this.#deps.log.warn('工具输出没写进去', { toolCallId: this.#id, error: error instanceof Error ? error.message : String(error) });
      }
    });
  }
}
