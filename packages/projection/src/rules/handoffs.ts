// Extrapolation of the handover (in 04b Section 6.7; shape by section 15 HandoffState 01 Section 7.2 WorldState.handoffs The same.handoffId Just one time.
// I'll leave as much as I can.retain Indent: All the handovers are left in the order in which they occurred, without determining the number of additional articles.01 Section 4.1 does not disappear
// Section 7.2 "Relay the nearest handover" does not give the rule; the upper limit is to be added later.retain.
import type { EpochMs, EventEnvelope, HandoffDeliveredData, Seq } from '@product/protocol';
import type { Projector } from '../projection.js';
import type { AssignmentState } from './assignments.js';
import { asCore, sortedValues } from './core.js';

export interface HandoffState extends HandoffDeliveredData { seq: Seq; ts: EpochMs }
export type Handoffs = HandoffState[];

/** 04b Section 6.7, "Unfinished Assignments": Queue, ongoing, waiting... Interrupted.*/
const UNFINISHED: ReadonlySet<string> = new Set(['queued', 'running', 'waiting']);

/** fromStillBusy (04b Section 6.7: Does the surrenderer have any unfinished assignment other than the assignment just completed?
 * The pre-writing check at the time of writing was taken from the pre-writing assignment count, and the first one was still in progress, so it was removed; I-26 Get the assignment recalculated before the handover, and the results are the same.*/
export function handoffFromStillBusy(assignments: Readonly<Record<string, AssignmentState>>, fromAgentId: string, fromTaskId: string): boolean {
  return sortedValues(assignments).some((asg) => asg.assigneeAgentId === fromAgentId && UNFINISHED.has(asg.status.value)
    && !(asg.taskId === fromTaskId && asg.purpose === 'work'));
}

function retain(handoffs: Handoffs, added: HandoffState): Handoffs {
  return [...handoffs, added];
}

function applyEvent(handoffs: Handoffs, event: EventEnvelope): Handoffs {
  const e = asCore(event);
  if (e.type !== 'handoff.delivered' || handoffs.some((item) => item.handoffId === e.data.handoffId)) return handoffs;
  return retain(handoffs, { ...e.data, seq: e.seq, ts: e.ts });
}

export const handoffs: Projector<Handoffs> = { name: 'handoffs', version: 1, initial: () => [], apply: applyEvent };
