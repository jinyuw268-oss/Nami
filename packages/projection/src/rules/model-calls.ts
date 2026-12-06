// The entry and departure of models by means of extrapolation rules (01 Section 4.1 "Performance of the work of the model/in error/output";03 Section 5.2 model.* Incident)
// Showing the activity depends on it: wait for the model to respond (call_started Present.output_started), output (to call_finished; output_stalled Off, output_resumed Open flowing),
// Failed (%1)call_failed, kind, if it will be repeated; retry_scheduled The time is up.retry_abandoned I'll take it off.callId.
// Provisional (01 Section 7.2 does not include this section): WorldState Riga.modelCalls;no call for connection test Agent And remember, show no activity.
// Record with incorrect data format (format is I-02♪ The thing that's been done ♪I-04 I'm gonna have to push the whole record.kind Failed events count wrong; no stage The blogger says that the government is not a party to the law.
// failure It's not written.stage--state does not have value as undefined Keys (Adjusted)JSON I can't write it.
import type {
  AgentId, AssignmentId, EpochMs, EventEnvelope, ExternalSourceKind, ModelCallFailedData, ModelCallId, ModelFailureKind, Seq,
} from '@product/protocol';
import { EXTERNAL_SOURCE_KINDS } from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import { asCore, patch } from './core.js';

export type ModelCallStatus = 'awaiting_output' | 'streaming' | 'finished' | 'failed';

export interface ModelCallFailure {
  kind: ModelFailureKind; stage?: ModelCallFailedData['stage']; willRetry: boolean;
  /** Scheduled retest time (in thousands of years)model.retry_scheduled;rejected retry ()retry_abandoned Not after.*/
  retryAt?: EpochMs; retryAbandoned: boolean;
  /** Failure itself, retry it, drop the serial number of these events: the basis for the error.*/
  basis: Seq[];
}

export interface ModelCallState {
  callId: ModelCallId; agentId?: AgentId; assignmentId?: AssignmentId; purpose: string; attempt: number;
  /** model.call_started The serial number and the time.*/
  seq: Seq; ts: EpochMs;
  status: Tracked<ModelCallStatus>;
  /** Whether data reach: output_stalled Off, output_resumed Open(01 I'm sorry 8.3 Section). */
  flowing: Tracked<boolean>;
  failure?: ModelCallFailure;
  /** model.call_started.sources No external content, no old records, no scripts.*/
  sources?: { kind: ExternalSourceKind; label: string }[];
}

export type ModelCalls = Record<string, ModelCallState>;

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function callOf(calls: ModelCalls, data: { readonly callId: ModelCallId }): ModelCallState | undefined {
  const id: unknown = data.callId;
  return typeof id === 'string' ? calls[id] : undefined;
}

function moveTo(call: ModelCallState | undefined, from: readonly ModelCallStatus[], to: ModelCallStatus, e: EventEnvelope): ModelCallState | undefined {
  if (call === undefined || !from.includes(call.status.value)) return undefined;
  return { ...call, status: track(to, e) };
}

function copiedSources(data: { readonly sources?: readonly { kind: string; label: string }[] }): { kind: ExternalSourceKind; label: string }[] | undefined {
  const list = data.sources;
  if (list === undefined || list.length === 0 || list.length > 5) return undefined;
  const out: { kind: ExternalSourceKind; label: string }[] = [];
  for (const item of list) {
    if (!(EXTERNAL_SOURCE_KINDS as readonly string[]).includes(item.kind) || item.label === '') return undefined;
    out.push({ kind: item.kind as ExternalSourceKind, label: item.label });
  }
  return out;
}

function applyEvent(calls: ModelCalls, event: EventEnvelope): ModelCalls {
  const e = asCore(event);
  switch (e.type) {
    case 'model.call_started': {
      const id = e.data.callId;
      if (typeof id !== 'string') return calls;
      const attempt: unknown = e.data.attempt;
      const purpose: unknown = e.data.purpose;
      const sources = copiedSources(e.data);
      return patch(calls, id, {
        callId: id, ...(e.scope.agentId === undefined ? {} : { agentId: e.scope.agentId }),
        ...(e.scope.assignmentId === undefined ? {} : { assignmentId: e.scope.assignmentId }),
        purpose: text(purpose) ?? 'step', attempt: typeof attempt === 'number' ? attempt : 1, seq: e.seq, ts: e.ts,
        status: track('awaiting_output', e), flowing: track(true, e),
        ...(sources === undefined ? {} : { sources }),
      });
    }
    case 'model.output_started': {
      const moved = moveTo(callOf(calls, e.data), ['awaiting_output'], 'streaming', e);
      return patch(calls, e.data.callId, moved && { ...moved, flowing: track(true, e) });
    }
    case 'model.output_stalled': {
      const call = callOf(calls, e.data);
      return patch(calls, e.data.callId, call?.status.value === 'streaming' && call.flowing.value ? { ...call, flowing: track(false, e) } : undefined);
    }
    case 'model.output_resumed': {
      const call = callOf(calls, e.data);
      return patch(calls, e.data.callId, call?.status.value === 'streaming' && !call.flowing.value ? { ...call, flowing: track(true, e) } : undefined);
    }
    case 'model.call_finished':
      return patch(calls, e.data.callId, moveTo(callOf(calls, e.data), ['awaiting_output', 'streaming'], 'finished', e));
    case 'model.call_failed': {
      const d = e.data;
      const moved = typeof d.kind === 'string' ? moveTo(callOf(calls, d), ['awaiting_output', 'streaming'], 'failed', e) : undefined;
      return patch(calls, d.callId, moved && {
        ...moved,
        failure: { kind: d.kind, ...(typeof d.stage === 'string' ? { stage: d.stage } : {}), willRetry: d.willRetry === true, retryAbandoned: false, basis: [e.seq] },
      });
    }
    case 'model.retry_scheduled': {
      const call = callOf(calls, e.data);
      const retryAt: unknown = e.data.retryAt;
      if (call?.failure === undefined || typeof retryAt !== 'number') return calls;
      return patch(calls, call.callId, { ...call, failure: { ...call.failure, retryAt, basis: [...call.failure.basis, e.seq] } });
    }
    case 'model.retry_abandoned': {
      const call = callOf(calls, e.data);
      if (call?.failure === undefined) return calls;
      const { kind, stage, willRetry } = call.failure;
      return patch(calls, call.callId, {
        ...call, failure: { kind, ...(stage === undefined ? {} : { stage }), willRetry, retryAbandoned: true, basis: [...call.failure.basis, e.seq] },
      });
    }
    default: return calls;
  }
}

export function latestModelCall(calls: ModelCalls, agentId: AgentId | string): ModelCallState | undefined {
  let best: ModelCallState | undefined;
  for (const id of Object.keys(calls).sort()) {
    const call = calls[id];
    if (call === undefined || call.agentId !== agentId) continue;
    if (best === undefined || call.seq > best.seq) best = call;
  }
  return best;
}

/** This.Agent The last call from the model was an external short name. No call, no call, no call.sources Both.undefined. */
export function latestCallSources(calls: ModelCalls, agentId: AgentId | string): { kind: ExternalSourceKind; label: string }[] | undefined {
  return latestModelCall(calls, agentId)?.sources;
}

export const modelCalls: Projector<ModelCalls> = {
  name: 'modelCalls', version: 3,
  initial: () => ({}),
  apply: applyEvent,
};
