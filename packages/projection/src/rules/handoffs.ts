// 交接的推算（04b 第 6.7 节；形状照第 15 节 HandoffState；01 第 7.2 节 WorldState.handoffs）。同一 handoffId 只记一次。
// 留多少只在 retain 里定：交接按发生顺序全部留下，不另定条数。01 第 4.1 节写交接连线不消失
// 01 第 7.2 节“交接只留最近的”没有给条数；以后要加上限只改 retain。
import type { EpochMs, EventEnvelope, HandoffDeliveredData, Seq } from '@product/protocol';
import type { Projector } from '../projection.js';
import type { AssignmentState } from './assignments.js';
import { asCore, sortedValues } from './core.js';

export interface HandoffState extends HandoffDeliveredData { seq: Seq; ts: EpochMs }
export type Handoffs = HandoffState[];

/** 04b 第 6.7 节的“未结束的委派”：排队、进行中、在等。中断的不在其中。 */
const UNFINISHED: ReadonlySet<string> = new Set(['queued', 'running', 'waiting']);

/** fromStillBusy（04b 第 6.7 节）：交出者除了刚完成的这个干活委派，还有没有别的未结束的委派。
 *  写入时的前提检查拿这一批写入前的委派算，刚完成的这个那时还在进行，所以除开它；I-26 拿推到交接前一条的委派重算，结果相同。 */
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
