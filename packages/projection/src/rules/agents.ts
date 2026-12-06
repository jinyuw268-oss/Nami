// Agent and the rules of the United Nations (04 Section 2.3 table, 2.5 AgentState).spec The shape is...agent.created Data (04 Section 2.1)AgentSpec).
// takeover Out of the takeover, in phase 4, 5 (of the current phase)04b Section 1)null.
import type {
  AgentCreatedData, AssignmentId, BlobRef, ComputerSessionId, EpochMs, EventEnvelope, LoopRule, Seq, WaitId, WaitTarget,
} from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import type { AssignmentState } from './assignments.js';
import { asCore, omit, patch, sortedValues } from './core.js';

export interface AgentWait { on: WaitTarget; assignmentId: AssignmentId; holdsSeat: boolean; since: EpochMs; seq: Seq }

export interface AgentState {
  spec: Tracked<AgentCreatedData>;
  archived: boolean;
  seat: Tracked<AssignmentId | null>;
  open: AssignmentId[];
  waits: Record<WaitId, AgentWait>;
  takeover: Tracked<{ computerSessionId: ComputerSessionId } | null>;
  memoryHead: Tracked<{ seq: Seq; content: BlobRef } | null>;
  memoryChangeCount: number;
  lastLoopWarning?: { seq: Seq; rule: LoopRule };
}

export type Agents = Record<string, AgentState>;
interface Before { assignments: Record<string, AssignmentState> }

/** 04 Table for Section 2.3: Wait for answer, the table is blocked, the rest of the table is blocked.*/
const HOLDS_SEAT: ReadonlySet<WaitTarget['kind']> = new Set(['reply', 'desktop']);
const RETAKES_SEAT: ReadonlySet<string> = new Set(['satisfied', 'instruction', 'woken']);

function setSeat(agent: AgentState, value: AssignmentId | null, e: EventEnvelope): AgentState {
  return agent.seat.value === value ? agent : { ...agent, seat: track(value, e) };
}

function release(agent: AgentState, assignmentId: AssignmentId, e: EventEnvelope): AgentState {
  return agent.seat.value === assignmentId ? setSeat(agent, null, e) : agent;
}

function applyEvent(agents: Agents, event: EventEnvelope, before: Before): Agents {
  const e = asCore(event);
  const owner = (assignmentId: AssignmentId): AgentState | undefined => {
    const asg = before.assignments[assignmentId];
    return asg && agents[asg.assigneeAgentId];
  };
  switch (e.type) {
    case 'agent.created': {
      const none = track(null, e);
      return patch(agents, e.data.agentId, {
        spec: track(e.data, e), archived: false, seat: none, open: [], waits: {}, takeover: none, memoryHead: none, memoryChangeCount: 0,
      });
    }
    case 'agent.updated': {
      const agent = agents[e.data.agentId];
      return patch(agents, e.data.agentId, agent && { ...agent, spec: track({ ...agent.spec.value, ...e.data.changes }, e) });
    }
    case 'agent.archived': {
      const agent = agents[e.data.agentId];
      return patch(agents, e.data.agentId, agent && { ...agent, archived: true });
    }
    case 'assignment.created': {
      const agent = agents[e.data.assigneeAgentId];
      return patch(agents, e.data.assigneeAgentId, agent && { ...agent, open: [...agent.open, e.data.assignmentId] });
    }
    case 'assignment.started':
    case 'assignment.resumed': {
      const agent = owner(e.data.assignmentId);
      return agent ? patch(agents, agent.spec.value.agentId, setSeat(agent, e.data.assignmentId, e)) : agents;
    }
    case 'assignment.interrupted': {
      const agent = owner(e.data.assignmentId);
      return agent ? patch(agents, agent.spec.value.agentId, release(agent, e.data.assignmentId, e)) : agents;
    }
    case 'assignment.completed':
    case 'assignment.failed':
    case 'assignment.cancelled': {
      const id = e.data.assignmentId;
      const agent = owner(id);
      if (agent === undefined) return agents;
      const released = release(agent, id, e);
      return patch(agents, agent.spec.value.agentId, { ...released, open: released.open.filter((open) => open !== id) });
    }
    case 'task.paused': {
      let next = agents;
      for (const agent of sortedValues(agents)) {
        const seat = agent.seat.value;
        if (seat !== null && before.assignments[seat]?.rootTaskId === e.data.taskId) next = patch(next, agent.spec.value.agentId, setSeat(agent, null, e));
      }
      return next;
    }
    case 'agent.waiting_started': {
      const agent = agents[e.data.agentId];
      const assignmentId = e.scope.assignmentId;
      if (agent === undefined || assignmentId === undefined) return agents;
      const holdsSeat = HOLDS_SEAT.has(e.data.on.kind);
      const wait: AgentWait = { on: e.data.on, assignmentId, holdsSeat, since: e.ts, seq: e.seq };
      const moved = holdsSeat ? agent : release(agent, assignmentId, e);
      return patch(agents, e.data.agentId, { ...moved, waits: { ...agent.waits, [e.data.waitId]: wait } });
    }
    case 'agent.waiting_ended': {
      const agent = agents[e.data.agentId];
      const wait = agent?.waits[e.data.waitId];
      if (agent === undefined || wait === undefined) return agents;
      const moved = RETAKES_SEAT.has(e.data.outcome) ? setSeat(agent, wait.assignmentId, e) : agent;
      return patch(agents, e.data.agentId, { ...moved, waits: omit(agent.waits, e.data.waitId) });
    }
    case 'memory.updated':
    case 'memory.reverted': {
      const agent = agents[e.data.agentId];
      if (agent === undefined) return agents;
      return patch(agents, e.data.agentId, {
        ...agent, memoryHead: track({ seq: e.seq, content: e.data.content }, e), memoryChangeCount: agent.memoryChangeCount + 1,
      });
    }
    case 'agent.loop_detected': {
      const agent = e.scope.agentId === undefined ? undefined : agents[e.scope.agentId];
      if (agent === undefined || e.data.level !== 'warning') return agents;
      return patch(agents, agent.spec.value.agentId, { ...agent, lastLoopWarning: { seq: e.seq, rule: e.data.rule } });
    }
    default: return agents;
  }
}

export const agents: Projector<Agents, Before> = {
  name: 'agents', version: 1,
  initial: () => ({}),
  apply: applyEvent,
};
