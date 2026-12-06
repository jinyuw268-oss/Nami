// 一次委派的过程段（04 第 4.1、4.6 节）：按步记下模型回复、工具结果和系统提示，估算上下文大小；
// 压缩时较早的步换成摘要段（事实清单由这里从结算记录生成，不经模型）。判定和切分用 context/ 的。
import type { ModelMessage } from '@product/contracts';
import { canonicalJson } from '@product/protocol';
import { estimateContext, renderFactDigest, tokensForBytes, type CompactionPlan } from '../context/index.js';
import { utf8Bytes } from '../digest.js';

interface Step { step: number; messages: ModelMessage[]; bytes: number }

/** 事实清单里一个错误最多留多少字。 */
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

  /** 一次调用成功：此后按它实际的输入 token 加新增的字节估算；服务商没报用量时全部按字节估。 */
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

  /** 还没被摘要取代的步，给 context/ 的切分用。 */
  steps(): { step: number; estTokens: number }[] {
    return this.#steps.map((s) => ({ step: s.step, estTokens: tokensForBytes(s.bytes) }));
  }

  replaced(plan: CompactionPlan): ModelMessage[] {
    return this.#steps.filter((s) => s.step <= plan.replace.to).flatMap((s) => s.messages);
  }

  /** 04 第 4.6 节的估算；fixedBytes 是身份、任务等不动的段。 */
  estimate(fixedBytes: number): number {
    if (this.#lastInput !== undefined) return estimateContext({ lastInputTokens: this.#lastInput, newBytes: this.#fresh });
    const own = this.#summary.reduce((sum, m) => sum + bytesOf(m), 0) + this.#steps.reduce((sum, s) => sum + s.bytes, 0);
    return tokensForBytes(fixedBytes + own);
  }

  /** 每个工具调用结算一次；not_run（停止、暂停、接管、重启没执行的）不算这个调用的成败。 */
  recordCall(tool: string, status: string, resultText: string | undefined): void {
    const counts = this.#calls.get(tool) ?? { ok: 0, failed: 0, rejected: 0 };
    if (status === 'ok') counts.ok += 1;
    else if (status === 'failed') counts.failed += 1;
    else if (status === 'rejected') counts.rejected += 1;
    this.#calls.set(tool, counts);
    if (status === 'failed' && resultText !== undefined) this.#errors.push({ tool, message: [...resultText].slice(0, ERROR_CHARS).join('') });
  }

  /** 暂定：文件、产出、审批、消息要读记录，循环手上没有，先空着（只有调用次数与成败、最近的错误）。 */
  digest(): string {
    return renderFactDigest({
      toolCalls: [...this.#calls].map(([tool, c]) => ({ tool, ...c })), files: [], outputs: [], approvals: [], errors: this.#errors, messages: [],
    });
  }

  /** 同一个委派继续时，用上次清单里的过程和摘要接着算（04 第 4.8 节）。步界在清单里已经摊平，整段算最近一步。 */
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
