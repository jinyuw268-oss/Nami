// tool.:: With secret.leak_blocked Section 5.7; 01 Section 2.3: An event called by tool corr Both.ToolCallId).
// The generator is...runtime; actor Remember this.Agent, scope The mission is a mission.Agent- It's a mission.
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

/** Same exit, same hit-to-mix with the same key; "consolidated" cross-calling layer to the writing side (10 Section 4.4).*/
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
