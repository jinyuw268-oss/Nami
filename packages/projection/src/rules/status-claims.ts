// 主管自述（01 第 2.2、3.5 节 agent.status_claimed；04b 第 6.4 节）：只记最近一次声称，供 DisplayState.taskClaims 对照任务真状态。
import type { AgentId, EpochMs, EventEnvelope, Seq, StatusClaim, TaskId } from '@product/protocol';
import type { Projector } from '../projection.js';
import { asCore, patch } from './core.js';

export interface StatusClaimState {
  taskId: TaskId;
  status: StatusClaim['status'];
  agentId: AgentId;
  seq: Seq;
  since: EpochMs;
  basis: readonly Seq[];
}

export type StatusClaims = Record<string, StatusClaimState>;

function applyEvent(claims: StatusClaims, event: EventEnvelope): StatusClaims {
  const e = asCore(event);
  if (e.type !== 'agent.status_claimed') return claims;
  let next = claims;
  for (const claim of e.data.claims) {
    next = patch(next, claim.taskId, {
      taskId: claim.taskId, status: claim.status, agentId: e.data.agentId,
      seq: e.seq, since: e.ts, basis: [e.seq],
    });
  }
  return next;
}

export const statusClaims: Projector<StatusClaims> = {
  name: 'statusClaims', version: 1, initial: () => ({}), apply: applyEvent,
};
