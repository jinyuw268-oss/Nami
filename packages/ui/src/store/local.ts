// Interface local status (07 Section 2.3): item 12, your operation, not business data, does not send in service, does not enter the execution record.
// I'm not sure if I'm going to be able to do anything.Agent, the status of approval shall not be allowed in; the new field shall be modified to read Section 2.3.
// This document is only of type, default and pure modification: returns the same reference without change and the subscriber is not unnecessarily notified.
import type { AgentId, CommandId, ComputerSessionId, EpochMs, MessageId, PlanId, Seq, TaskId } from '@product/protocol';
import type { ApiError } from '@product/client';

export type ViewKind = 'chat' | 'scene' | 'tasks' | 'settings';

/** Objects opened on the panel (07 Section 9.1); each can be given a serial number by extrapolation status.*/
export type BasisTarget =
  | { kind: 'agent_activity'; agentId: AgentId }
  | { kind: 'task'; taskId: TaskId }
  | { kind: 'edge'; fromTaskId: TaskId; toTaskId: TaskId }
  | { kind: 'dialogue'; messageId: MessageId }
  | { kind: 'motion'; motionId: string }
  | { kind: 'planned_desk'; planId: PlanId; slotKey: string }
  | { kind: 'banner'; banner: 'full_access' | 'reviewer' }
  | { kind: 'usage'; rootTaskId?: TaskId; agentId?: AgentId; taskId?: TaskId }
  | { kind: 'entry'; seqs: Seq[] };

/** Type of entry for the dialogue view (07 Section 5.2).*/
export type ChatEntryKind = 'user_message' | 'plan' | 'assignment' | 'model_call' | 'tool_call' | 'approval' | 'handoff'
  | 'message' | 'report' | 'claim' | 'compaction' | 'loop' | 'skipped' | 'intervention' | 'error' | 'delivery'
  | 'external' | 'system';

export interface SceneLocal {
  scope: 'root' | 'all';
  compact: boolean;
  /** Default 'selected'(07b D-18). */
  edges: 'all' | 'selected' | 'none';
  zoom: 'fit' | number;
  renderer: 'auto' | 'pixi' | 'dom';
}

export interface ChatLocal { filterAgentId?: AgentId; kinds?: ChatEntryKind[]; pages: number }

/** Orders issued, not yet seen (Section 3.3).*/
export interface PendingCommand { name: string; control: string; sentAt: number; resultSeq?: Seq; error?: ApiError }

export interface ReplayLocal { rootTaskId: TaskId; playing: boolean; speed: 1 | 2 | 5 | 10; at: EpochMs }

export interface LocalUiState {
  view: ViewKind;
  /** The rooting mission.*/
  rootTaskId: TaskId | null;
  /** Cross-view selection (Section 10 of 07).*/
  selection: { agentId?: AgentId; taskId?: TaskId };
  basis: BasisTarget | null;
  drawers: { inbox: boolean; detail: boolean; pinnedLive: ComputerSessionId[] };
  scene: SceneLocal;
  chat: ChatLocal;
  /** Unsubmitted input: Input box, move to half plan.*/
  drafts: Record<string, string>;
  pending: Record<CommandId, PendingCommand>;
  replay: ReplayLocal | null;
  /** Every one.Agent Number of changes made at the last time the memory was opened (Section 7.4.07).*/
  memorySeen: Record<AgentId, number>;
  /** A key is the symbol of the hint and the value is the number or moment on which it is based at the time of the close (07 Section 2.3 lists all keys).*/
  dismissed: Record<string, number>;
}

export function defaultLocalState(): LocalUiState {
  return {
    view: 'chat',
    rootTaskId: null,
    selection: {},
    basis: null,
    drawers: { inbox: false, detail: false, pinnedLive: [] },
    scene: { scope: 'root', compact: false, edges: 'selected', zoom: 'fit', renderer: 'auto' },
    chat: { pages: 1 },
    drafts: {},
    pending: {},
    replay: null,
    memorySeen: {},
    dismissed: {},
  };
}

/** The tip is based on values that are larger than the one that is recorded (without this key pressed 0), so the hint is re-emerged.*/
export function shouldShow(state: LocalUiState, key: string, basis: number): boolean {
  return basis > (state.dismissed[key] ?? 0);
}

/** The collection is only increasing: the collection is done with a smaller value, and the old hints are not re-emerged.*/
export function dismiss(state: LocalUiState, key: string, basis: number): LocalUiState {
  if (basis <= (state.dismissed[key] ?? 0)) return state;
  return { ...state, dismissed: { ...state.dismissed, [key]: basis } };
}

/** The empty string is the deletion of the draft.*/
export function withDraft(state: LocalUiState, key: string, text: string): LocalUiState {
  if (text === '') {
    if (!(key in state.drafts)) return state;
    const { [key]: _removed, ...rest } = state.drafts;
    return { ...state, drafts: rest };
  }
  if (state.drafts[key] === text) return state;
  return { ...state, drafts: { ...state.drafts, [key]: text } };
}

export function withPending(state: LocalUiState, commandId: CommandId, entry: PendingCommand): LocalUiState {
  return { ...state, pending: { ...state.pending, [commandId]: entry } };
}

export function withoutPending(state: LocalUiState, commandId: CommandId): LocalUiState {
  if (!(commandId in state.pending)) return state;
  const { [commandId]: _removed, ...rest } = state.pending;
  return { ...state, pending: rest };
}

export function withMemorySeen(state: LocalUiState, agentId: AgentId, count: number): LocalUiState {
  if (state.memorySeen[agentId] === count) return state;
  return { ...state, memorySeen: { ...state.memorySeen, [agentId]: count } };
}
