// (d) A single assignment process period (04 Section 4.1, 4.6): a step-by-step model response, tool results and system tips, and an estimation of the size of the context;
// The earlier steps at the compression are replaced by summary sections (the list of facts is generated here from the settlement records without a model).context/It's...
import type { ModelMessage } from '@product/contracts';
import { canonicalJson } from '@product/protocol';
import { estimateContext, renderFactDigest, tokensForBytes, type CompactionPlan } from '../context/index.js';
import { utf8Bytes } from '../digest.js';

interface Step { step: number; messages: ModelMessage[]; bytes: number }

/** How many words do you leave on the list of facts?*/
const ERROR_CHARS = 200;

export function bytesOf(value: unknown): number {
  const text = canonicalJson(value);
  if (!text.ok) throw new Error('上下文写不成 JSON');
  return utf8Bytes(text.value).length;
}

export class History {
  #steps: Step[] = [];
  #summary: ModelMessage[] = [];
  #compactedThrough: number | undefined;
  #lastInput: number | undefined;
  #fresh = 0;
  readonly #calls = new Map<string, { ok: number; failed: number; rejected: number }>();
  readonly #errors: { tool: string; message: string }[] = [];

  push(step: number, message: ModelMessage): void {
    const bytes = bytesOf(message);
    const last = this.#steps.at(-1);
    if (last?.step === step) {
      last.messages.push(message);
      last.bytes += bytes;
    } else {
      this.#steps.push({ step, messages: [message], bytes });
    }
    this.#fresh += bytes;
  }

  /** One call successful: then press its actual input token Add new bytes; full bytes when service providers do not report.*/
  called(inputTokens: number | undefined): void {
    this.#lastInput = inputTokens;
    this.#fresh = 0;
  }

  messages(): ModelMessage[] {
    return this.#steps.flatMap((s) => s.messages);
  }

  summary(): readonly ModelMessage[] {
    return this.#summary;
  }

  compactedThrough(): number | undefined {
    return this.#compactedThrough;
  }

  /** It's not a summary yet. Here.context/The cut.*/
  steps(): { step: number; estTokens: number }[] {
    return this.#steps.map((s) => ({ step: s.step, estTokens: tokensForBytes(s.bytes) }));
  }

  replaced(plan: CompactionPlan): ModelMessage[] {
    return this.#steps.filter((s) => s.step <= plan.replace.to).flatMap((s) => s.messages);
  }

  /** 04 Estimates for section 4.6; fixedBytes It's an identity, a part of the mission that's not moving.*/
  estimate(fixedBytes: number): number {
    if (this.#lastInput !== undefined) return estimateContext({ lastInputTokens: this.#lastInput, newBytes: this.#fresh });
    const own = this.#summary.reduce((sum, m) => sum + bytesOf(m), 0) + this.#steps.reduce((sum, s) => sum + s.bytes, 0);
    return tokensForBytes(fixedBytes + own);
  }

  /** One call for each tool; not_run It's not a call.*/
  recordCall(tool: string, status: string, resultText: string | undefined): void {
    const counts = this.#calls.get(tool) ?? { ok: 0, failed: 0, rejected: 0 };
    if (status === 'ok') counts.ok += 1;
    else if (status === 'failed') counts.failed += 1;
    else if (status === 'rejected') counts.rejected += 1;
    this.#calls.set(tool, counts);
    if (status === 'failed' && resultText !== undefined) this.#errors.push({ tool, message: [...resultText].slice(0, ERROR_CHARS).join('') });
  }

  /** Provisional: documents, outputs, approvals, information to be read and recorded, not in circulation, empty (only calls and failures, recent errors).*/
  digest(): string {
    return renderFactDigest({
      toolCalls: [...this.#calls].map(([tool, c]) => ({ tool, ...c })), files: [], outputs: [], approvals: [], errors: this.#errors, messages: [],
    });
  }

  /** When the same assignment continues, the process and summary from the previous list is then calculated (04 Section 4.8). The step is spread over the list and the entire paragraph is the latest.*/
  seed(step: number, history: readonly ModelMessage[], summary: readonly ModelMessage[], compactedThrough: number | undefined): void {
    this.#steps = history.length === 0 || step < 1 ? [] : [{ step, messages: [...history], bytes: history.reduce((n, m) => n + bytesOf(m), 0) }];
    this.#summary = [...summary];
    this.#compactedThrough = compactedThrough;
    this.#lastInput = undefined;
    this.#fresh = 0;
  }

  compact(plan: CompactionPlan, summary: ModelMessage[]): void {
    this.#steps = this.#steps.filter((s) => s.step > plan.replace.to);
    this.#summary = summary;
    this.#compactedThrough = plan.replace.to;
    this.#lastInput = undefined;
    this.#fresh = 0;
  }
}
