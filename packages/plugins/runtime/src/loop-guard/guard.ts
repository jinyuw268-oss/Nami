// 原地打转的计数（04 第 4.7 节，D-05）。写 agent.loop_detected、加系统提示、判失败由做事循环做；这里只按记录数次数。
// 状态只来自按顺序喂进来的调用，重启后把本委派的调用按原顺序再喂一遍就能重建。
import type { AgentLoopDetectedData, LoopRule, ToolCallId } from '@product/protocol';
import { sha256Hex, utf8Bytes } from '../digest.js';

export type LoopThresholds = Readonly<Record<LoopRule, { warn: number; stuck: number | null }>>;

/** 各规则的阈值（04 第 3.7、4.7 节）；text_only 只提醒，判定卡住交给 04 第 3.4 节的规则，所以 stuck 为 null。 */
export const LOOP_THRESHOLDS: LoopThresholds = {
  repeat: { warn: 3, stuck: 5 },
  failing: { warn: 3, stuck: 4 },
  text_only: { warn: 2, stuck: null },
};

/** 在本委派最近这么多次工具调用里数。 */
export const LOOP_WINDOW = 12;
const RESULT_PREFIX_BYTES = 4096;

export interface LoopCall {
  toolCallId: ToolCallId;
  tool: string;
  argsHash: string;
  /**
   * rejected 只是判定拒绝和你拒绝；not_run 是被跳过、暂停、接管、停止、交给你本人、重启造成的没执行或被打断，
   * 不算失败、也不打断 failing 的连续（04 第 4.7 节，05:15 同意的暂定）。
   */
  status: 'ok' | 'failed' | 'rejected' | 'not_run';
  /** 完整结果文字：回填给模型之前、4.4 裁剪之前（失败的是错误信息）；被拒、没执行的没有结果，不参与 repeat。 */
  resultText?: string;
  /** 工具声明的 pollable：repeat 的两个阈值加倍。 */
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

/** failing 规则的提醒；04 只定了前半句，后半句暂定同 repeat。 */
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

  /** 每个有了结束事件的工具调用按顺序喂一次；返回这次触发的提醒或判定卡住，判定卡住的排在前面。 */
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

  /** 一步只写了文字、没有工具调用；digest 是文字的摘要值，由调用方算（模型文字不在这里读）。 */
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
