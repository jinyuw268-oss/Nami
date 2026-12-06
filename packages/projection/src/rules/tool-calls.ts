// 工具调用的推算规则（04b 第 15 节 ToolCallState；04 第 5.3 节管线；05 第 4.4 节派发前复核）。
// 等批准两态由 approval.requested 的 subject.stage 定：pre 是开始之前（awaiting_approval），dispatch 是已开始、派发前挂起；
// 批准后回到原来那一步。作废、拒绝不在这里结束调用：随后的 tool.call_rejected、failed、interrupted 才结束它（05 第 8.3 节）。
// waiting_resource（排队等桌面）由 desktop.lease_* 推出，桌面在阶段 4（04 第 5.3 节第 4 步）。
import type { AgentId, ApprovalId, AssignmentId, DeclaredEffect, EpochMs, EventEnvelope, SandboxMode, Seq, ToolCallId } from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import type { AgentState } from './agents.js';
import { asCore, patch, sortedValues } from './core.js';

export type ToolCallStatus =
  | 'requested' | 'awaiting_approval' | 'waiting_resource' | 'running' | 'awaiting_dispatch_approval'
  | 'finished' | 'failed' | 'rejected' | 'interrupted';

export interface ToolCallState {
  toolCallId: ToolCallId; agentId: AgentId; assignmentId: AssignmentId; tool: string; summary: string;
  /** 创建它的 tool.call_requested 的序号和时间。 */
  seq: Seq; ts: EpochMs;
  status: Tracked<ToolCallStatus>;
  approvalId?: ApprovalId;
  /** 模型在参数里自报的作用（tool.call_requested 带了才有）：派发前复核从这里取，重启后照样有（05 第 4.1 节）。 */
  declaredEffect?: DeclaredEffect;
  /** 这次运行进没进系统沙箱（tool.call_started.sandbox；没写就不带这个键）。界面据此标“在沙箱外运行”。 */
  sandbox?: SandboxMode;
  /** 失败时系统写的码。不放 error.message：那里可能有没核实的页面文字。outcome 只有结果未知才写。 */
  failure?: { kind: string; started: boolean; outcome?: 'unknown' };
}

export type ToolCalls = Record<string, ToolCallState>;
interface Before { agents: Record<string, AgentState> }

const ENDED: ReadonlySet<ToolCallStatus> = new Set(['finished', 'failed', 'rejected', 'interrupted']);

function move(call: ToolCallState | undefined, to: ToolCallStatus, e: EventEnvelope): ToolCallState | undefined {
  if (call === undefined || ENDED.has(call.status.value) || call.status.value === to) return undefined;
  return { ...call, status: track(to, e) };
}

function applyEvent(calls: ToolCalls, event: EventEnvelope, before: Before): ToolCalls {
  const e = asCore(event);
  switch (e.type) {
    case 'tool.call_requested': {
      const d = e.data;
      const assignmentId = e.scope.assignmentId ?? before.agents[d.agentId]?.seat.value ?? undefined;
      if (assignmentId === undefined) return calls;
      return patch(calls, d.toolCallId, {
        toolCallId: d.toolCallId, agentId: d.agentId, assignmentId, tool: d.tool, summary: d.summary, seq: e.seq, ts: e.ts, status: track('requested', e),
        ...(d.declaredEffect === undefined ? {} : { declaredEffect: d.declaredEffect }),
      });
    }
    case 'tool.call_started': {
      const moved = move(calls[e.data.toolCallId], 'running', e);
      const sandbox = e.data.sandbox;
      return patch(calls, e.data.toolCallId, moved && { ...moved, summary: e.data.summary, ...(sandbox === undefined ? {} : { sandbox }) });
    }
    case 'tool.call_finished': return patch(calls, e.data.toolCallId, move(calls[e.data.toolCallId], 'finished', e));
    case 'tool.call_failed': {
      const moved = move(calls[e.data.toolCallId], 'failed', e);
      const data = e.data;
      const failure = { kind: data.error.kind, started: data.started, ...(data.outcome === 'unknown' ? { outcome: 'unknown' as const } : {}) };
      return patch(calls, data.toolCallId, moved && { ...moved, failure });
    }
    case 'tool.call_rejected': return patch(calls, e.data.toolCallId, move(calls[e.data.toolCallId], 'rejected', e));
    case 'tool.call_interrupted': return patch(calls, e.data.toolCallId, move(calls[e.data.toolCallId], 'interrupted', e));
    case 'approval.requested': {
      const id = e.data.toolCallId;
      if (id === undefined || e.data.subject.kind !== 'tool_call') return calls;
      const call = calls[id];
      const from = e.data.subject.stage === 'pre' ? 'requested' : 'running';
      if (call?.status.value !== from) return calls;
      const moved = move(call, from === 'requested' ? 'awaiting_approval' : 'awaiting_dispatch_approval', e);
      return patch(calls, id, moved && { ...moved, approvalId: e.data.approvalId });
    }
    case 'approval.resolved': {
      if (e.data.decision !== 'approved') return calls;
      const call = sortedValues(calls).find((candidate) => candidate.approvalId === e.data.approvalId);
      if (call === undefined) return calls;
      const back = call.status.value === 'awaiting_approval' ? 'requested' : call.status.value === 'awaiting_dispatch_approval' ? 'running' : undefined;
      return back === undefined ? calls : patch(calls, call.toolCallId, move(call, back, e));
    }
    default: return calls;
  }
}

export const toolCalls: Projector<ToolCalls, Before> = {
  name: 'toolCalls', version: 4,
  initial: () => ({}),
  apply: applyEvent,
};
