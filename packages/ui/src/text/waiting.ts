// "Always waiting" for the fixed text (07)c634dac, dfb0e01: There is no deadline for approval, so there is no countdown, only "waiting".
// It's all system writing.
import type { AbortReason, EpochMs, TrustLevel } from '@product/protocol';
import { formatElapsed } from './format.js';

/** Waited {elapsed♪ From approval.requested Time counts for the frame server.*/
export function waitedText(since: EpochMs, now: EpochMs): string {
  return `已等 ${formatElapsed(now - since)}`;
}

// 07 Section 8: In Chinese AbortReason The value is fixed, it's all in the system.
export const ABORT_REASON_TEXT: Readonly<Record<AbortReason, string>> = Object.freeze({
  stopped: '任务已停止',
  reassigned: '已改派',
  paused: '任务已暂停',
  takeover: '你接管了',
  plan_changed: '方案删了这一项',
  abandoned: '等的那一步已先结束',
  superseded: '你已在任务视图里直接处理',
  service_restart: '本机服务重启',
});

export function abortedText(reason: AbortReason): string {
  return `已作废：${ABORT_REASON_TEXT[reason]}`;
}

/** The scene label, the mission card, the dialogue line, waiting for your approval: N"; same Agent Yes.k"Back to the first one, and then to the next."k"Little."*/
export function awaitingApprovalLine(summary: string, since: EpochMs, now: EpochMs, count: number): string {
  const line = `等你批准：${summary} · ${waitedText(since, now)}`;
  return count > 1 ? `${line} · 等 ${count} 项` : line;
}

const TRUST_TEXT: Readonly<Record<TrustLevel, string>> = Object.freeze({ builtin: '自带', third_party: '第三方', trusted: '受信第三方' });
export function trustLevelText(level: TrustLevel): string {
  return TRUST_TEXT[level];
}

/** Grey small words under command entry: 0 is no line.*/
export function reapedText(count: number): string | undefined {
  return count > 0 ? `结束时一并结束了 ${count} 个残留进程` : undefined;
}
export function leftoversText(count: number): string | undefined {
  return count > 0 ? `有 ${count} 个进程跑出了进程组，没有结束` : undefined;
}

/** "Run outside the sandbox" tag.tool.call_started.sandbox Yes none; MCP Servers and plugins by provider). 5*/
export const SANDBOX_NONE_TAG = '在沙箱外运行';

// Only Chinese, as verified. Not written.tool.call_failed It's...error.message: That's a description of the model, there might be a page.
const VERIFIED_TOOL_FAILURE: Readonly<Record<string, string>> = Object.freeze({
  // 06 Section 4.5 Step 0: Command line or environment has its own token and the order is not activated.
  secret_in_env: '命令没启动：命令行或环境里有本产品自己的令牌',
  // 06 Section 4.5 Step 5: Packaging process is gone and target may be operational.
  sandbox_wrapper_lost: '命令可能已经运行，结果未知',
});

/** The reason for the failure of the tool. When not verified, only "outcome unknown" is written when the result is unknown (Section 5.2 of 07), and the rest is not written separately.*/
export function toolFailureText(failure: { readonly kind: string; readonly outcome?: 'unknown' } | undefined): string | undefined {
  if (failure === undefined) return undefined;
  const verified = VERIFIED_TOOL_FAILURE[failure.kind];
  if (verified !== undefined) return verified;
  return failure.outcome === 'unknown' ? '结果未知' : undefined;
}
