// Rules for extrapolating computer sessions and back-office processes (06 Table for Section 2.3).
// pausedBy: Take over and start with you {user, takeover}; the system started with only "You moved the mouse keyboard"cause Point desktop.user_input_detected),
// Records system, user_input♪ And then, on the basis of cause.processes The government has been working on the issue of the Internet.cmd_stop Check if this is the target.Agent I started it myself.
import type {
  AgentId, BlobRef, ComputerId, ComputerSessionId, ComputerSessionKind, DesktopId, EventEnvelope, LeaseId, SessionEndReason, ToolCallId,
} from '@product/protocol';
import type { Projector } from '../projection.js';
import { track, type Tracked } from '../tracked.js';
import { asCore, patch } from './core.js';

export interface ComputerSessionState {
  id: ComputerSessionId;
  agentId: AgentId;
  kind: ComputerSessionKind;
  computerId: ComputerId;
  desktopId?: DesktopId;
  leaseId?: LeaseId;
  status: Tracked<'active' | 'paused' | 'ended'>;
  pausedBy?: Tracked<{ by: 'user' | 'system'; reason: 'takeover' | 'user_input' }>;
  needsObserve: Tracked<boolean>;
  page?: Tracked<{ url: string; title: string }>;
  lastKeyframe?: Tracked<BlobRef>;
  endReason?: SessionEndReason;
}

export interface ProcessState { agentId: AgentId; toolCallId: ToolCallId; pid: number; running: boolean }

export type Computers = Record<string, ComputerSessionState>;
export type Processes = Record<string, ProcessState>;

function setStatus(session: ComputerSessionState, value: 'active' | 'paused' | 'ended', e: EventEnvelope): ComputerSessionState {
  return session.status.value === value ? session : { ...session, status: track(value, e) };
}

function applyComputer(computers: Computers, event: EventEnvelope): Computers {
  const e = asCore(event);
  switch (e.type) {
    case 'computer.session_started': {
      const d = e.data;
      return patch(computers, d.computerSessionId, {
        id: d.computerSessionId, agentId: d.agentId, kind: d.kind, computerId: d.computerId,
        ...(d.desktopId === undefined ? {} : { desktopId: d.desktopId }), ...(d.leaseId === undefined ? {} : { leaseId: d.leaseId }),
        status: track('active', e), needsObserve: track(d.kind === 'desktop', e),
      });
    }
    case 'computer.session_ended': {
      const session = computers[e.data.computerSessionId];
      if (session === undefined || session.status.value === 'ended') return computers;
      return patch(computers, session.id, { ...setStatus(session, 'ended', e), endReason: e.data.reason });
    }
    case 'intervention.takeover_started': {
      const session = computers[e.data.computerSessionId];
      if (session?.status.value !== 'active') return computers;
      const byUser = e.actor.kind === 'user';
      const cause = e.cause === undefined ? [] : [e.cause];
      const pausedBy = track({ by: byUser ? 'user' : 'system', reason: byUser ? 'takeover' : 'user_input' } as const, e, ...cause);
      return patch(computers, session.id, { ...setStatus(session, 'paused', e), pausedBy });
    }
    case 'intervention.takeover_released': {
      const session = computers[e.data.computerSessionId];
      if (session?.status.value !== 'paused') return computers;
      return patch(computers, session.id, { ...setStatus(session, 'active', e), needsObserve: track(true, e) });
    }
    case 'computer.keyframe': {
      const session = computers[e.data.computerSessionId];
      if (session === undefined) return computers;
      const observed = e.data.phase === 'observe' && session.needsObserve.value;
      return patch(computers, session.id, {
        ...session, lastKeyframe: track(e.data.image, e), ...(observed ? { needsObserve: track(false, e) } : {}),
      });
    }
    case 'browser.page_loaded': {
      const session = computers[e.data.computerSessionId];
      return patch(computers, e.data.computerSessionId, session && { ...session, page: track({ url: e.data.url, title: e.data.title }, e) });
    }
    default: return computers;
  }
}

function applyProcess(processes: Processes, event: EventEnvelope): Processes {
  const e = asCore(event);
  if (e.type === 'computer.process_started') {
    const d = e.data;
    return patch(processes, d.processId, { agentId: d.agentId, toolCallId: d.toolCallId, pid: d.pid, running: true });
  }
  if (e.type === 'computer.process_exited') {
    const found = processes[e.data.processId];
    return patch(processes, e.data.processId, found?.running === true ? { ...found, running: false } : undefined);
  }
  return processes;
}

export const computers: Projector<Computers> = { name: 'computers', version: 1, initial: () => ({}), apply: applyComputer };
export const processes: Projector<Processes> = { name: 'processes', version: 1, initial: () => ({}), apply: applyProcess };
