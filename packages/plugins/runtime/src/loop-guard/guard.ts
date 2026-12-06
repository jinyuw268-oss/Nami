// Number of in situ transfers (04 Section 4.7, D-05 Write.agent.loop_detected, with system hints, the failure is done by doing business; here only the number of records is recorded.
// The state is only from calls that are fed in sequence, and re-starting the assignment and then feeding it again in order.
import type { AgentLoopDetectedData, LoopRule, ToolCallId } from '@product/protocol';
import { sha256Hex, utf8Bytes } from '../digest.js';

export type LoopThresholds = Readonly<Record<LoopRule, { warn: number; stuck: number | null }>>;

/** (iv) The thresholds of the rules (04 Section 3.7, 4.7); text_only Just reminds me that the verdict is stuck to the rules of Section 3.4, so...stuck Yes null. */
export const LOOP_THRESHOLDS: LoopThresholds = {
  repeat: { warn: 3, stuck: 5 },
  failing: { warn: 3, stuck: 4 },
  text_only: { warn: 2, stuck: null },
};

/** So many times in this assignment have been called by the tools.*/
export const LOOP_WINDOW = 12;
const RESULT_PREFIX_BYTES = 4096;

export interface LoopCall {
  toolCallId: ToolCallId;
  tool: string;
  argsHash: string;
  /**
   * rejected It's just a verdict of rejection and a rejection; not_run It's skipping, paused, taken, stopped, handed over to you yourself, restarted, failed or interrupted,
   * Not a failure, not a interruption.failing 04 Section 4.7, 05:15 Provisionally agreed.
   */
  status: 'ok' | 'failed' | 'rejected' | 'not_run';
  /** Full result text: 4.4 before the model is filled back (failure is wrong information); rejected, unexecuted, uninvolved repeat. */
  resultText?: string;
  /** Tool-declared pollable: repeat Two thresholds double.*/
  pollable?: boolean;
}

export function callFingerprint(tool: string, argsHash: string): string {
  return `${tool}:${argsHash}`;
}

export function resultFingerprint(ok: boolean, text: string): string {
  return `${ok ? 'ok' : 'error'}:${sha256Hex(utf8Bytes(text).subarray(0, RESULT_PREFIX_BYTES))}`;
}

export function loopWarningNotice(count: number): string {
  return `你已经连续 ${count} 次做同一件事、结果相同。换个办法，或者调用 \`fail\` 说明卡在哪里。`;
}

/** failing Rule ' s reminder;04 Only first half; second half provisionally identical repeat. */
export function failingWarningNotice(count: number): string {
  return `同一个调用已经连续失败 ${count} 次。换个办法，或者调用 \`fail\` 说明卡在哪里。`;
}

interface Seen { toolCallId: ToolCallId; call: string; result: string | null; failed: boolean; neutral: boolean }

export class LoopGuard {
  private readonly window: Seen[] = [];
  private text: { digest: string; count: number } | null = null;

  private readonly limits: LoopThresholds;

  constructor(limits: LoopThresholds = LOOP_THRESHOLDS) {
    this.limits = limits;
  }

  /** Every tool with an end-of-incident call for one sequential feeding; return this trigger-activated reminder or decision is stuck and the decision is held in front.*/
  recordCall(c: LoopCall): AgentLoopDetectedData[] {
    this.text = null;
    const seen: Seen = {
      toolCallId: c.toolCallId,
      call: callFingerprint(c.tool, c.argsHash),
      result: c.status === 'rejected' || c.status === 'not_run' || c.resultText === undefined ? null : resultFingerprint(c.status === 'ok', c.resultText),
      failed: c.status === 'failed' || c.status === 'rejected',
      neutral: c.status === 'not_run',
    };
    this.window.push(seen);
    if (this.window.length > LOOP_WINDOW) this.window.shift();
    const found: AgentLoopDetectedData[] = [];
    if (seen.result !== null) {
      const same = this.window.filter((w) => w.call === seen.call && w.result === seen.result);
      const factor = c.pollable === true ? 2 : 1;
      this.judge(found, 'repeat', same, factor);
    }
    if (seen.failed) {
      const run: Seen[] = [];
      for (let i = this.window.length - 1; i >= 0; i -= 1) {
        const w = this.window[i];
        if (w === undefined || w.call !== seen.call || w.neutral) continue;
        if (!w.failed) break;
        run.unshift(w);
      }
      this.judge(found, 'failing', run, 1);
    }
    return found.sort((a, b) => (a.level === b.level ? 0 : a.level === 'stuck' ? -1 : 1));
  }

  /** One step only of text, no tool to call; digest It's a summary of the text, calculated by the caller (model text is not read here).*/
  recordTextOnly(digest: string): AgentLoopDetectedData | null {
    this.text = this.text !== null && this.text.digest === digest ? { digest, count: this.text.count + 1 } : { digest, count: 1 };
    return this.text.count === this.limits.text_only.warn ? { level: 'warning', rule: 'text_only', count: this.text.count, toolCallIds: [] } : null;
  }

  private judge(found: AgentLoopDetectedData[], rule: LoopRule, hits: Seen[], factor: number): void {
    const { warn, stuck } = this.limits[rule];
    const count = hits.length;
    const toolCallIds = hits.map((h) => h.toolCallId);
    if (stuck !== null && count >= stuck * factor) found.push({ level: 'stuck', rule, count, toolCallIds });
    else if (count === warn * factor) found.push({ level: 'warning', rule, count, toolCallIds });
  }
}
