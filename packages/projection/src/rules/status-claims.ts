// The supervisor ' s statement (01 Section 2.2, 3.5)agent.status_claimed; 04b Section 6.4: only the most recent claim shall be recorded for the purpose of DisplayState.taskClaims Check the job status.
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
