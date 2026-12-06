// The extrapolation rule for the tool to be used (04b Section 15 ToolCallState 04 Section 5.3 Pipelines; Section 4.4 Pre-reviser).
// When we approve the two forms of action approval.requested It's...subject.stage♪ It's time to go ♪pre Before start awaiting_approval), dispatch Yes, it has started, hung before dispatch;
// Once approved, back to the original step.tool.call_rejected, failed, interrupted It's over.(05 I'm sorry 8.3 Section).
// waiting_resource (Calling desktop) by desktop.lease_:: Launch, desktop in phase 4 (04 Section 5.3, step 4).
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
  /** Create it.tool.call_requested The serial number and the time.*/
  seq: Seq; ts: EpochMs;
  status: Tracked<ToolCallStatus>;
  approvalId?: ApprovalId;
  /** The role of the model in self-reported parameters (tool.call_requested Take it here for pre-dispatch review, as in re-start (Section 4.1 05).*/
  declaredEffect?: DeclaredEffect;
  /** This time, it's not in the sandbox.tool.call_started.sandbox; without this key). The interface is marked "run outside the sandbox".*/
  sandbox?: SandboxMode;
  /** The system writes the code when it fails.error.message: There may be unverified page text.outcome Only if the results are unknown.*/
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
