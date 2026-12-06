// Output of step 6 of the pipe (04 Section 5.3 Step 6, 10)SR-53: One for each call RedactStream (journal The government has been monitoring the situation.
// The release part is written in tool.output_delta (Unsustainable, offset Press UTF-16 The code is closed.flush;keys saved from hits secret.leak_blocked.
import type { Clock, Journal, Logger, RedactStream, SecretRedactor } from '@product/contracts';
import type { ToolCallId } from '@product/protocol';
import { leakBlocked, outputDelta, type CallScope } from './events.js';

export interface OutputDeps { journal: Pick<Journal, 'append'>; redactor: SecretRedactor; clock: Clock; log: Logger }

type Stream = 'stdout' | 'stderr';

/** Output clips cannot be written in logs only (not lasting, result is tool.call_finished (b) Applicable; secret.leak_blocked As usual, it's not going to go up like any other protracted event.*/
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
