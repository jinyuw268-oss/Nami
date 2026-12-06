// 模型调用的推算规则（01 第 4.1 节“工作中·等模型回复／模型输出中／出错”的进入和离开；03 第 5.2 节的 model.* 事件）。
// 显示活动要靠它：等模型回复（call_started 到 output_started）、输出中（到 call_finished；output_stalled 关、output_resumed 开 flowing）、
// 失败（call_failed，kind、是否还会重试；retry_scheduled 给出到时间，retry_abandoned 去掉）。每次调用一项，键是 callId。
// 暂定（01 第 7.2 节没列这一块）：WorldState 里加 modelCalls；连接测试的调用没有 Agent，照样记，显示活动不读。
// 数据格式不对的记录（格式是 I-02 的事）跳过，不抛错：I-04 要能推完整份记录。没带 kind 的失败事件算格式不对；没带 stage 的照常记失败、
// failure 里不写 stage——状态里不留值为 undefined 的键（规范化 JSON 写不进）。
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
  /** 排定的重试时间（model.retry_scheduled）；重试被放弃（retry_abandoned）后没有。 */
  retryAt?: EpochMs; retryAbandoned: boolean;
  /** 失败本身、排重试、放弃重试这几条事件的序号：出错显示的依据。 */
  basis: Seq[];
}

export interface ModelCallState {
  callId: ModelCallId; agentId?: AgentId; assignmentId?: AssignmentId; purpose: string; attempt: number;
  /** model.call_started 的序号和时间。 */
  seq: Seq; ts: EpochMs;
  status: Tracked<ModelCallStatus>;
  /** 输出中时数据是否在到：output_stalled 关、output_resumed 开（01 第 8.3 节）。 */
  flowing: Tracked<boolean>;
  failure?: ModelCallFailure;
  /** model.call_started.sources 的照抄。没有外来内容、旧记录、格式不对都不写。 */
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

/** 这个 Agent 最近一次模型调用的外来内容短名。没有这次调用、或那次没有 sources，都是 undefined。 */
export function latestCallSources(calls: ModelCalls, agentId: AgentId | string): { kind: ExternalSourceKind; label: string }[] | undefined {
  return latestModelCall(calls, agentId)?.sources;
}

export const modelCalls: Projector<ModelCalls> = {
  name: 'modelCalls', version: 3,
  initial: () => ({}),
  apply: applyEvent,
};
