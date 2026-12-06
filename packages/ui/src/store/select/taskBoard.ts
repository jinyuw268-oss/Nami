// Splitting of the task view (07 Section 6.1, 6.2): Subtasks by depth of dependence, row by the same column in the order of creation (order of programme).
// I sent a job assignment.requester Return to assignment.reported Noted.to Reassignment from the last one last.
// Record inconsistent sentences by deriveDisplay It's...taskClaims Here, just hang on to the card.
import type { AgentId, ArtifactId, HandoffId, TaskId, TextField } from '@product/protocol';
import type { AssignmentState, TaskState, WorldState } from '@product/projection';

export type PartyRef = { readonly kind: 'user' } | { readonly kind: 'agent'; readonly name: TextField; readonly fallback: AgentId };

export interface TaskCardModel {
  readonly taskId: TaskId;
  readonly title: TextField;
  readonly status: 'pending' | 'ready' | 'running' | 'completed' | 'failed' | 'stopped' | 'cancelled';
  readonly assignee?: PartyRef;
  readonly reassignedFrom?: PartyRef;
  readonly requester?: PartyRef;
  readonly reportedTo?: PartyRef;
  readonly claim?: string;
}

export interface HandoffEdgeModel {
  readonly handoffId: HandoffId;
  readonly from: PartyRef;
  readonly to: PartyRef;
  /** Give names of expected outputs on the mandate; click on and re-mark outputs.*/
  readonly outputNames: readonly TextField[];
  readonly artifactIds: readonly ArtifactId[];
}

/** Pre-programming or pre-delivery fixed "supervisor summary" nodes. Columns and real tasks are the same: dependency depth.*/
export type PlannedCardModel =
  | { readonly kind: 'item'; readonly itemId: string; readonly title: TextField; readonly column: number }
  | { readonly kind: 'summary'; readonly column: number };

export interface TaskBoard {
  readonly rootId: TaskId | null;
  readonly columns: readonly (readonly TaskCardModel[])[];
  readonly edges: readonly HandoffEdgeModel[];
  readonly planned: readonly PlannedCardModel[];
}

const CHILD_STATUS: ReadonlySet<string> = new Set(['pending', 'ready', 'running', 'completed', 'failed', 'stopped', 'cancelled']);

function agentParty(world: WorldState, agentId: AgentId): PartyRef {
  return { kind: 'agent', name: world.agents[agentId]?.spec.value.name ?? agentId, fallback: agentId };
}

function partyOf(world: WorldState, party: NonNullable<AssignmentState['reportedTo']>): PartyRef {
  return party.kind === 'user' ? { kind: 'user' } : agentParty(world, party.agentId);
}

function latestWork(world: WorldState, taskId: TaskId): AssignmentState | undefined {
  let best: AssignmentState | undefined;
  for (const item of Object.values(world.assignments)) {
    if (item.taskId !== taskId || item.purpose !== 'work') continue;
    if (best === undefined || item.seq > best.seq) best = item;
  }
  return best;
}

function depthOf(task: TaskState, byId: ReadonlyMap<string, TaskState>, memo: Map<string, number>, stack: Set<string>): number {
  const known = memo.get(task.taskId);
  if (known !== undefined) return known;
  if (stack.has(task.taskId)) return 0;
  stack.add(task.taskId);
  let depth = 0;
  for (const dep of [...task.dependsOn.value].sort()) {
    const upstream = byId.get(dep);
    if (upstream !== undefined) depth = Math.max(depth, 1 + depthOf(upstream, byId, memo, stack));
  }
  stack.delete(task.taskId);
  memo.set(task.taskId, depth);
  return depth;
}

function isChildStatus(value: string): value is TaskCardModel['status'] {
  return CHILD_STATUS.has(value);
}

function itemDepth(itemId: string, depends: ReadonlyMap<string, readonly string[]>, memo: Map<string, number>, stack: Set<string>): number {
  const known = memo.get(itemId);
  if (known !== undefined) return known;
  if (stack.has(itemId)) return 0;
  stack.add(itemId);
  let depth = 0;
  for (const dep of [...(depends.get(itemId) ?? [])].sort()) {
    if (depends.has(dep)) depth = Math.max(depth, 1 + itemDepth(dep, depends, memo, stack));
  }
  stack.delete(itemId);
  memo.set(itemId, depth);
  return depth;
}

/** The program item is drawn before confirmation; as long as the program is open, the root tasks have not been delivered, and the last column is a summary node.*/
function plannedOf(world: WorldState, rootId: TaskId, realColumns: number): PlannedCardModel[] {
  const plan = Object.values(world.plans).find((item) => item.rootTaskId === rootId
    && (item.status.value === 'awaiting_confirmation' || item.status.value === 'active'));
  if (plan === undefined) return [];
  const cards: PlannedCardModel[] = [];
  let maxColumn = realColumns - 1;
  if (plan.status.value === 'awaiting_confirmation') {
    const items = plan.latest.value.items;
    const depends = new Map(items.map((item) => [item.itemId, item.dependsOn]));
    const memo = new Map<string, number>();
    for (const item of items) {
      if (plan.taskOf[item.itemId] !== undefined) continue;
      const column = itemDepth(item.itemId, depends, memo, new Set());
      maxColumn = Math.max(maxColumn, column);
      cards.push({ kind: 'item', itemId: item.itemId, title: item.title, column });
    }
  }
  const rootStatus = world.tasks[rootId]?.status.value;
  if (rootStatus !== 'completed' && rootStatus !== 'cancelled') cards.push({ kind: 'summary', column: maxColumn + 1 });
  return cards;
}

/** Subtask split for current root tasks. The list is empty without root.*/
export function taskBoard(world: WorldState, rootId: TaskId | null, claims: Readonly<Record<string, string>>): TaskBoard {
  if (rootId === null || world.tasks[rootId] === undefined) return { rootId, columns: [], edges: [], planned: [] };
  const children = Object.values(world.tasks)
    .filter((task) => task.parentId === rootId && isChildStatus(task.status.value))
    .sort((a, b) => a.seq - b.seq || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
  const byId = new Map(children.map((task) => [task.taskId, task]));
  const memo = new Map<string, number>();
  const placed = children.map((task) => ({ task, column: depthOf(task, byId, memo, new Set()) }));
  const width = placed.reduce((max, item) => Math.max(max, item.column + 1), 0);
  const columns: TaskCardModel[][] = Array.from({ length: width }, () => []);
  for (const { task, column } of placed) {
    const status = task.status.value;
    if (!isChildStatus(status)) continue;
    const work = latestWork(world, task.taskId);
    const assignee = task.assigneeAgentId.value;
    const previous = task.reassignedFrom?.value;
    const claim = claims[task.taskId];
    columns[column]?.push({
      taskId: task.taskId,
      title: task.title,
      status,
      ...(assignee === null ? {} : { assignee: agentParty(world, assignee) }),
      ...(previous === undefined ? {} : { reassignedFrom: agentParty(world, previous) }),
      ...(work === undefined ? {} : { requester: partyOf(world, work.requester) }),
      ...(work?.reportedTo === undefined ? {} : { reportedTo: partyOf(world, work.reportedTo) }),
      ...(claim === undefined ? {} : { claim }),
    });
  }
  const edges = world.handoffs.filter((edge) => world.tasks[edge.fromTaskId]?.rootTaskId === rootId).map((edge) => ({
    handoffId: edge.handoffId,
    from: agentParty(world, edge.fromAgentId),
    to: agentParty(world, edge.toAgentId),
    outputNames: world.tasks[edge.fromTaskId]?.expectedOutputs.value.map((output) => output.name) ?? [],
    artifactIds: edge.artifacts,
  }));
  return { rootId, columns, edges, planned: plannedOf(world, rootId, columns.length) };
}
