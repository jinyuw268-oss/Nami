// “一直等”相关的固定文字（07 的 c634dac、dfb0e01）：审批没有期限，所以没有倒计时，只有“已等”。
// 全是系统写的字（07 第 9.2 节）。
import type { AbortReason, EpochMs, TrustLevel } from '@product/protocol';
import { formatElapsed } from './format.js';

/** 已等 {elapsed}：从 approval.requested 的时间算到本帧的服务器时间。 */
export function waitedText(since: EpochMs, now: EpochMs): string {
  return `已等 ${formatElapsed(now - since)}`;
}

// 07 第 8 节：中文按 AbortReason 的值固定，都是系统写的字。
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

/** 场景标签、任务卡片、对话行里的“等你批准：{请求摘要} · 已等 N”；同一个 Agent 有 k 条在等时写最早那条，后接“等 k 项”。 */
export function awaitingApprovalLine(summary: string, since: EpochMs, now: EpochMs, count: number): string {
  const line = `等你批准：${summary} · ${waitedText(since, now)}`;
  return count > 1 ? `${line} · 等 ${count} 项` : line;
}

const TRUST_TEXT: Readonly<Record<TrustLevel, string>> = Object.freeze({ builtin: '自带', third_party: '第三方', trusted: '受信第三方' });
export function trustLevelText(level: TrustLevel): string {
  return TRUST_TEXT[level];
}

/** 命令条目下的灰色小字：数是 0 就没有这一行。 */
export function reapedText(count: number): string | undefined {
  return count > 0 ? `结束时一并结束了 ${count} 个残留进程` : undefined;
}
export function leftoversText(count: number): string | undefined {
  return count > 0 ? `有 ${count} 个进程跑出了进程组，没有结束` : undefined;
}

/** “在沙箱外运行”标记（读 tool.call_started.sandbox 为 none；MCP 服务器和插件按提供者标）。 */
export const SANDBOX_NONE_TAG = '在沙箱外运行';

// 只写核实过的中文。不写 tool.call_failed 的 error.message：那是给模型的说明，里面可能有页面原文。
const VERIFIED_TOOL_FAILURE: Readonly<Record<string, string>> = Object.freeze({
  // 06 第 4.5 节第 0 步：命令行或环境里有本产品自己的令牌，命令没有启动。
  secret_in_env: '命令没启动：命令行或环境里有本产品自己的令牌',
  // 06 第 4.5 节第 5 步、：包装进程没了，目标可能已经运行。
  sandbox_wrapper_lost: '命令可能已经运行，结果未知',
});

/** 工具失败旁边的一句原因。没有核实过的中文时，只在结果未知时写“结果未知”（07 第 5.2 节），其余不另写。 */
export function toolFailureText(failure: { readonly kind: string; readonly outcome?: 'unknown' } | undefined): string | undefined {
  if (failure === undefined) return undefined;
  const verified = VERIFIED_TOOL_FAILURE[failure.kind];
  if (verified !== undefined) return verified;
  return failure.outcome === 'unknown' ? '结果未知' : undefined;
}
