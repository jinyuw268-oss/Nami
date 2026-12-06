// Several direct readings from the mission view (07 Section 6.1, 6.2, 6.4): the supervisor has changed several times, Agent The information, the amount and the cost.
// Timelines and output body are used to cache events, not here to estimate.
import type { TaskId } from '@product/protocol';
import type { MessageState, UsageTotals, WorldState } from '@product/projection';
import { planOf } from './planCard.js';

export function leadRevisionCount(world: WorldState, rootId: string): number {
  return planOf(world, rootId)?.leadRevisions ?? 0;
}

/** In this mission, Agent Yeah.Agent I'm sure you're not gonna get a message.*/
export function agentMessages(world: WorldState, rootId: TaskId): MessageState[] {
  const onRoot = new Set<string>();
  for (const assignment of Object.values(world.assignments)) {
    if (assignment.rootTaskId === rootId) onRoot.add(assignment.assigneeAgentId);
  }
  for (const task of Object.values(world.tasks)) {
    const assignee = task.rootTaskId === rootId ? task.assigneeAgentId.value : null;
    if (assignee !== null) onRoot.add(assignee);
  }
  return Object.values(world.messages).filter((message) => {
    if (message.from.kind !== 'agent' || message.to.kind !== 'agent') return false;
    if (message.rootTaskId === rootId) return true;
    const via = message.askedIn === undefined ? undefined : world.assignments[message.askedIn];
    if (via?.rootTaskId === rootId) return true;
    return onRoot.has(message.from.agentId) && onRoot.has(message.to.agentId);
  }).sort((a, b) => a.seq - b.seq || (a.messageId < b.messageId ? -1 : a.messageId > b.messageId ? 1 : 0));
}

function formatMicros(micros: number): string {
  const sign = micros < 0 ? '-' : '';
  const abs = Math.abs(micros);
  const whole = Math.floor(abs / 1_000_000);
  const frac = String(abs % 1_000_000).padStart(6, '0').replace(/0+$/, '');
  return frac === '' ? `${sign}${whole}` : `${sign}${whole}.${frac}`;
}

/** No, it's not. The cost is split into currency. The amount is micros Divide by 1_000_000. */
export function usageLine(totals: UsageTotals | undefined): string | undefined {
  if (totals === undefined || totals.calls === 0) return undefined;
  const tokens = `输入 ${totals.tokens.input}、输出 ${totals.tokens.output}`;
  const costs = Object.keys(totals.cost).sort().map((currency) => `${currency} ${formatMicros(totals.cost[currency] ?? 0)}`);
  return costs.length === 0 ? `用量 ${tokens}` : `用量 ${tokens} · 费用 ${costs.join('、')}`;
}
