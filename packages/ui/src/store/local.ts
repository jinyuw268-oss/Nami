// 界面本地状态（07 第 2.3 节）：十二项，是你的操作，不是业务数据，不发给本机服务，不进执行记录。
// 凡是任务、Agent、审批的状态，一律不得放进来；新增字段要先改 07 第 2.3 节。
// 本文件只有类型、默认值和纯的改法：没变就返回同一个引用，订阅者不会被无谓地通知。
import type { AgentId, CommandId, ComputerSessionId, EpochMs, MessageId, PlanId, Seq, TaskId } from '@product/protocol';
import type { ApiError } from '@product/client';

export type ViewKind = 'chat' | 'scene' | 'tasks' | 'settings';

/** 依据面板打开的对象（07 第 9.1 节）；每一种都能由推算状态得到一组序号。 */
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

/** 对话视图的条目种类（07 第 5.2 节）。 */
export type ChatEntryKind = 'user_message' | 'plan' | 'assignment' | 'model_call' | 'tool_call' | 'approval' | 'handoff'
  | 'message' | 'report' | 'claim' | 'compaction' | 'loop' | 'skipped' | 'intervention' | 'error' | 'delivery'
  | 'external' | 'system';

export interface SceneLocal {
  scope: 'root' | 'all';
  compact: boolean;
  /** 默认 'selected'（07b D-18）。 */
  edges: 'all' | 'selected' | 'none';
  zoom: 'fit' | number;
  renderer: 'auto' | 'pixi' | 'dom';
}

export interface ChatLocal { filterAgentId?: AgentId; kinds?: ChatEntryKind[]; pages: number }

/** 已发出、还没看到结果的命令（07 第 3.3 节）。 */
export interface PendingCommand { name: string; control: string; sentAt: number; resultSeq?: Seq; error?: ApiError }

export interface ReplayLocal { rootTaskId: TaskId; playing: boolean; speed: 1 | 2 | 5 | 10; at: EpochMs }

export interface LocalUiState {
  view: ViewKind;
  /** 正在看的根任务。 */
  rootTaskId: TaskId | null;
  /** 跨视图选中（07 第 10 节）。 */
  selection: { agentId?: AgentId; taskId?: TaskId };
  basis: BasisTarget | null;
  drawers: { inbox: boolean; detail: boolean; pinnedLive: ComputerSessionId[] };
  scene: SceneLocal;
  chat: ChatLocal;
  /** 还没提交的输入：输入框、改到一半的方案。 */
  drafts: Record<string, string>;
  pending: Record<CommandId, PendingCommand>;
  replay: ReplayLocal | null;
  /** 每个 Agent 上次打开记忆时的改动次数（07 第 7.4 节）。 */
  memorySeen: Record<AgentId, number>;
  /** 已收起的提示：键是提示的标识，值是收起时它所依据的序号或时刻（07 第 2.3 节列出全部键）。 */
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

/** 提示的依据值大于记下的值（没有这个键按 0）才显示，所以依据换了新的，提示重新出现。 */
export function shouldShow(state: LocalUiState, key: string, basis: number): boolean {
  return basis > (state.dismissed[key] ?? 0);
}

/** 收起只增不减：用更小的值再收起，不会让旧提示重新出现。 */
export function dismiss(state: LocalUiState, key: string, basis: number): LocalUiState {
  if (basis <= (state.dismissed[key] ?? 0)) return state;
  return { ...state, dismissed: { ...state.dismissed, [key]: basis } };
}

/** 空字符串就是删掉这个草稿。 */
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
