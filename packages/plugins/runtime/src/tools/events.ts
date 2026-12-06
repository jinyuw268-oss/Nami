// tool.* 与 secret.leak_blocked 的草稿（04 第 5.7 节；01 第 2.3 节：一次工具调用的事件 corr 都是 ToolCallId）。
// 产生者是 runtime；actor 记这个 Agent，scope 带根任务、Agent、委派，按根任务读得到。
import type { SecretHit } from '@product/contracts';
import type {
  AgentId, AssignmentId, EpochMs, EventDraft, EventType, ModelCallId, Seq, SecretLeakBlockedData, TaskId, ToolCallFailedData,
  ToolCallFinishedData, ToolCallId, ToolCallRejectedData, ToolCallRequestedData, ToolCallStartedData, ToolOutputDeltaData, BlobRef,
} from '@product/protocol';

export interface CallScope { agentId: AgentId; assignmentId: AssignmentId; rootTaskId: TaskId; modelCallId: ModelCallId }

function draft(type: EventType, scope: CallScope, toolCallId: ToolCallId, data: unknown, extra: { cause?: Seq; blobs?: BlobRef[] } = {}): EventDraft {
  return {
    type, provenance: 'observed', actor: { kind: 'agent', agentId: scope.agentId },
    scope: { rootTaskId: scope.rootTaskId, agentId: scope.agentId, assignmentId: scope.assignmentId },
    corr: toolCallId, data,
    ...(extra.cause === undefined ? {} : { cause: extra.cause }),
    ...(extra.blobs === undefined || extra.blobs.length === 0 ? {} : { blobs: extra.blobs }),
  };
}

export const requested = (s: CallScope, d: ToolCallRequestedData, blobs: BlobRef[]): EventDraft => draft('tool.call_requested', s, d.toolCallId, d, { blobs });
export const started = (s: CallScope, d: ToolCallStartedData, cause: Seq): EventDraft => draft('tool.call_started', s, d.toolCallId, d, { cause });
export const outputDelta = (s: CallScope, d: ToolOutputDeltaData): EventDraft => draft('tool.output_delta', s, d.toolCallId, d);
export const finished = (s: CallScope, d: ToolCallFinishedData): EventDraft => draft('tool.call_finished', s, d.toolCallId, d, { blobs: [d.result] });
export const failed = (s: CallScope, d: ToolCallFailedData): EventDraft => draft('tool.call_failed', s, d.toolCallId, d);
export const rejected = (s: CallScope, d: ToolCallRejectedData, cause?: Seq): EventDraft =>
  draft('tool.call_rejected', s, d.toolCallId, d, cause === undefined ? {} : { cause });

/** 同一次调用里同一出口、同一种、同一密钥位的命中合成一条；“每分钟合并”跨调用的那一层归写入方（10 第 4.4 节）。 */
export function leakBlocked(s: CallScope, toolCallId: ToolCallId, outlet: SecretLeakBlockedData['outlet'], hits: readonly SecretHit[], at: EpochMs,
  where: { eventType: EventType; fieldPath?: string }): EventDraft[] {
  const groups = new Map<string, { hit: SecretHit; count: number }>();
  for (const hit of hits) {
    const key = `${hit.kind}\u0000${hit.slot ?? ''}`;
    const g = groups.get(key);
    if (g === undefined) groups.set(key, { hit, count: 1 });
    else g.count += 1;
  }
  return [...groups.values()].map(({ hit, count }) => {
    const data: SecretLeakBlockedData = {
      outlet, kind: hit.kind === 'stored' ? 'stored' : 'product_token', producer: 'runtime', eventType: where.eventType, count, firstAt: at,
      ...(hit.slot === undefined ? {} : { slot: hit.slot }),
      ...(where.fieldPath === undefined ? {} : { fieldPath: where.fieldPath }),
    };
    return draft('secret.leak_blocked', s, toolCallId, data);
  });
}
