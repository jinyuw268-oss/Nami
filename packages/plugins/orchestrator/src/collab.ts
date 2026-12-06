// The provider's back is gonna change his condition.04b Section 6.1, 6.2, 6.5, 6.6, 6.7, 8: complete, deliver, fail, return_for_revision, progress; questions, messages, answers in exchange.ts.
// Tell the model when you're stopped, not to leave it to the loop.
import type { AssignmentJob, CollabResult, DeclaredOutput, PlanChangeInput, RunInput } from '@product/contracts';
import { handoffFromStillBusy, type AssignmentState, type TaskState } from '@product/projection';
import type {
  ActorRef, AgentId, ArtifactId, AssignmentId, EventDraft, EventEnvelope, HandoffId, MessageId, ModelRef, Seq, TaskId, TextField,
} from '@product/protocol';
import { running, type Ctx } from './core.js';
import { deliveryMessage, draft, reported, said, scopeOf, SYSTEM } from './drafts.js';
import { OrchestratorFailure } from './errors.js';
import { ask, reply, sendMessage } from './exchange.js';
import type { HostOps } from './host.js';
import { checkOutputs, coverProblems, writesOf, writesOfProvider } from './outputs.js';
import { proposePlan } from './plan.js';
import { hostRevisePlan } from './plan-revise.js';
import { rootOf, type World } from './world.js';

function agentActor(job: AssignmentJob): ActorRef {
  return { kind: 'agent', agentId: job.agent.agentId };
}

/** 04 Section 3.7, 04b Section 6.1: Three consecutive reconciliations, but no assignment (in thousands of cases)verification). */
const VERIFICATION_STRIKES = 3;
/** 04b Section 6.6: Default return of up to three times for the same task*/
const MAX_RETURNS = 3;
const REJECTED = '交付没有通过核对，按下面的问题改了再交。';
const LIVE: ReadonlySet<string> = new Set(['running', 'waiting']);
const ENDED_TASK: ReadonlySet<string> = new Set(['completed', 'failed', 'stopped', 'cancelled']);

/** Task name in system notification: Only normal string title, not read ModelText (CR-12). */
function titleText(title: TextField): string {
  return typeof title === 'string' ? title : '上游任务';}

/** The last assignment was assigned to this mission.inherit / attempt+1). */
function lastWork(world: World, taskId: TaskId): AssignmentState | undefined {
  return Object.keys(world.assignments).sort().flatMap((key) => {
    const asg = world.assignments[key];
    return asg !== undefined && asg.taskId === taskId && asg.purpose === 'work' ? [asg] : [];
  }).sort((a, b) => b.attempt - a.attempt)[0];
}

const OPEN_WORK: ReadonlySet<string> = new Set(['queued', 'running', 'waiting', 'interrupted']);

/** The assignment of work that is not finished... or done upstream again, will not be replaced by another one.I-07). */
function openWork(world: World, taskId: TaskId): AssignmentState | undefined {
  return Object.keys(world.assignments).sort().flatMap((key) => {
    const asg = world.assignments[key];
    return asg !== undefined && asg.taskId === taskId && asg.purpose === 'work' && OPEN_WORK.has(asg.status.value) ? [asg] : [];
  })[0];
}

/** Reliance on returned assignments, work assignments still in progress or awaiting (in United States dollars)04b Section 6.6 system notifications)*/
function liveDependents(world: World, taskId: TaskId, rootTaskId: TaskId): AssignmentState[] {
  return Object.keys(world.assignments).sort().flatMap((key) => {
    const asg = world.assignments[key];
    if (asg === undefined || asg.rootTaskId !== rootTaskId || asg.purpose !== 'work' || !LIVE.has(asg.status.value)) return [];
    const task = world.tasks[asg.taskId];
    return task !== undefined && task.dependsOn.value.includes(taskId) ? [asg] : [];
  });
}

async function rejectVerification(ctx: Ctx, id: AssignmentId, problems: string[]): Promise<CollabResult> {
  const misses = (ctx.verificationMisses.get(id) ?? 0) + 1;
  ctx.verificationMisses.set(id, misses);
  const rejected: CollabResult = { ok: false, text: REJECTED, problems };
  if (misses < VERIFICATION_STRIKES) return rejected;
  try {
    await ctx.failed(id, { kind: 'verification', message: `交付核对连续 ${VERIFICATION_STRIKES} 次没有通过` });
  } catch (error) {
    // Expected failure: assignment is no longer in progress and the results of the checks are returned...
    if (!(error instanceof OrchestratorFailure)) throw error;
    return { ok: false, text: error.message, problems };
  }
  return rejected;
}

async function told(write: () => Promise<unknown>, ok: string): Promise<CollabResult> {
  try {
    await write();
  } catch (error) {
    // Expected failure: assignment is terminated (stopped, delivered, failed) and the model is told in good faith.
    if (error instanceof OrchestratorFailure) return { ok: false, text: error.message };
    throw error;
  }
  return { ok: true, text: ok };
}

/** The designation tool being used by this assignment: the basis for its latest change in status (A/CN.9/WG.III/WP.23)tool.call_started♪ And then I'll be there ♪cause. */
function runningCall(world: World, id: AssignmentId, tool: string): Seq | undefined {
  const seqs = Object.keys(world.toolCalls).sort().flatMap((key) => {
    const call = world.toolCalls[key];
    return call !== undefined && call.assignmentId === id && call.tool === tool && call.status.value === 'running' ? call.status.basis : [];
  });
  return seqs.length === 0 ? undefined : Math.max(...seqs);
}

function tell(ctx: Ctx, id: AssignmentId | undefined, input: RunInput): void {
  if (id === undefined || !LIVE.has(ctx.world().assignments[id]?.status.value ?? '')) return;
  ctx.runs.get(id)?.run.notify(input);
}

function leadOf(asg: AssignmentState, root: TaskState): AgentId | undefined {
  if (asg.requester.kind === 'agent') return asg.requester.agentId;
  return root.root?.leadAgentId;
}

/** Reliance on it. Downstream mission not canceled.04b Section 6.7.*/
function downstreamOf(world: World, taskId: TaskId, rootTaskId: TaskId): TaskState[] {
  return Object.keys(world.tasks).sort().flatMap((key) => {
    const task = world.tasks[key];
    if (task === undefined || task.rootTaskId !== rootTaskId || task.root !== undefined) return [];
    if (ENDED_TASK.has(task.status.value) || !task.dependsOn.value.includes(taskId)) return [];
    return [task];
  });
}

/** Upstream completion of dependency is complete (this task is counted as completed in the same instalment).*/
function depsMet(world: World, task: TaskState, completing: TaskId): boolean {
  return task.dependsOn.value.every((dep) => dep === completing || world.tasks[dep]?.status.value === 'completed');
}

function modelRefOf(world: World, agentId: AgentId): ModelRef | undefined {
  const ref = world.agents[agentId]?.spec.value.modelRef;
  return ref === null || ref === undefined ? world.defaultModel.value ?? undefined : ref;
}

/** 6.1 Sub-missions complete; same batch and back, unlocked downstream that is all dependent.*/
async function complete(ctx: Ctx, job: AssignmentJob, outputs: readonly DeclaredOutput[], summary: string): Promise<CollabResult> {
  const id = job.assignmentId;
  const asg = ctx.need(id);
  if (asg.purpose !== 'work' || asg.taskId === asg.rootTaskId) {
    return { ok: false, text: '只有子任务的负责人能用 complete 交回上级。' };
  }
  const task = ctx.world().tasks[asg.taskId];
  const root = rootOf(ctx.world(), asg.rootTaskId);
  if (task === undefined || root?.root === undefined) return { ok: false, text: `没有任务 ${asg.taskId}` };
  if (root.root.paused.value !== null || ENDED_TASK.has(root.status.value)) {
    return { ok: false, text: `根任务 ${asg.rootTaskId} 暂停中或已结束` };
  }
  const cover = coverProblems(task.expectedOutputs.value, outputs);
  const { events, evidence } = await ctx.evidenceOf(asg);
  const writes = writesOfProvider(events, job.workspace, { provider: asg.provider, assignmentId: id });
  const checked = await checkOutputs(outputs, { assignmentId: id, taskId: asg.taskId, workspace: job.workspace }, writes, {
    blobs: ctx.deps.journal.blobs, ids: ctx.deps.ids,
  });
  const problems = [...cover, ...(checked.ok ? [] : checked.problems)];
  if (problems.length > 0 || !checked.ok) return rejectVerification(ctx, id, problems);
  const actor = agentActor(job);
  const artifacts = checked.artifacts.map((a) => a.artifactId);
  const text = said(summary);
  const lead = leadOf(asg, root);
  if (lead === undefined) return { ok: false, text: '没有可交回的上级' };
  const downs = downstreamOf(ctx.world(), asg.taskId, asg.rootTaskId);
  const handoffs: { handoffId: HandoffId; toAgentId: AgentId; forTaskId: TaskId | null }[] = downs.length === 0
    ? [{ handoffId: ctx.deps.ids.next('hof'), toAgentId: lead, forTaskId: null }]
    : downs.flatMap((down) => {
      const to = down.assigneeAgentId.value;
      return to === null ? [] : [{ handoffId: ctx.deps.ids.next('hof'), toAgentId: to, forTaskId: down.taskId }];
    });
  const readyDowns = downs.filter((down) => depsMet(ctx.world(), down, asg.taskId) && down.assigneeAgentId.value !== null);
  // I'm waiting for this downstream assignment.04b Section 6.6: The original context is still in place; when completed, it will be woken up.
  const waiting = readyDowns.flatMap((down) => {
    const open = openWork(ctx.world(), down.taskId);
    return open === undefined ? [] : [open.assignmentId];
  });
  const toDispatch = readyDowns.filter((down) => openWork(ctx.world(), down.taskId) === undefined);
  const stillBusy = handoffFromStillBusy(ctx.world().assignments, asg.assigneeAgentId, asg.taskId);
  const result = await told(async () => {
    await ctx.write((first: Seq): EventDraft[] => {
      const recorded = checked.artifacts.map((a) => draft('artifact.recorded', a, actor, scopeOf(asg), { blobs: a.blob === undefined ? [] : [a.blob] }));
      const completedAt = first + recorded.length;
      const taskDoneAt = completedAt + 1;
      const drafts: EventDraft[] = [
        ...recorded,
        draft('assignment.completed', { assignmentId: id, artifacts, via: 'complete' }, actor, scopeOf(asg)),
        draft('task.completed', { taskId: asg.taskId, artifacts, assignmentId: id }, SYSTEM, scopeOf(asg), { cause: completedAt }),
      ];
      for (const h of handoffs) {
        drafts.push(draft('handoff.delivered', {
          handoffId: h.handoffId,
          fromAgentId: asg.assigneeAgentId,
          toAgentId: h.toAgentId,
          artifacts,
          fromTaskId: asg.taskId,
          forTaskId: h.forTaskId,
          fromStillBusy: stillBusy,
          sameAgent: asg.assigneeAgentId === h.toAgentId,
        }, SYSTEM, scopeOf(asg), { cause: taskDoneAt, corr: h.handoffId }));
      }
      drafts.push(reported(asg, 'completed', evidence, actor, { summary: text, artifacts }));
      for (const down of toDispatch) {
        const assignee = down.assigneeAgentId.value;
        if (assignee === undefined || assignee === null) continue;
        const modelRef = modelRefOf(ctx.world(), assignee);
        const spec = ctx.world().agents[assignee]?.spec.value;
        if (modelRef === undefined || spec === undefined) continue;
        const assignmentId = ctx.deps.ids.next('asg');
        drafts.push(
          draft('task.ready', { taskId: down.taskId }, SYSTEM, { rootTaskId: asg.rootTaskId, taskId: down.taskId }, { cause: taskDoneAt }),
          draft('assignment.created', {
            assignmentId,
            taskId: down.taskId,
            assigneeAgentId: assignee,
            requester: { kind: 'agent', agentId: lead },
            purpose: 'work',
            attempt: 1,
            provider: spec.providerId,
            reason: 'initial',
            modelRef,
            layers: spec.layers,
          }, SYSTEM, { rootTaskId: asg.rootTaskId, taskId: down.taskId, agentId: assignee, assignmentId }, { cause: taskDoneAt }),
        );
      }
      return drafts;
    }, running(id));
  }, '已交回上级，任务完成。');
  if (result.ok) {
    ctx.verificationMisses.delete(id);
    const seat = ctx.world().agents[lead]?.seat.value ?? undefined;
    tell(ctx, seat, { kind: 'report', assignmentId: id });
    for (const assignmentId of waiting) tell(ctx, assignmentId, { kind: 'upstream', taskId: asg.taskId });
  }
  return result;
}

/** 6.6: Revert completed upstream; same instalment task.reopened With the new assignment, caller yield Upstream (deprived seats by runtime Write waiting). */
async function returnForRevision(ctx: Ctx, job: AssignmentJob, taskId: TaskId, reason: string): Promise<CollabResult> {
  const id = job.assignmentId;
  const asg = ctx.need(id);
  if (asg.purpose !== 'work') return { ok: false, text: '只有干活委派能退回上游。' };
  const world = ctx.world();
  const root = rootOf(world, asg.rootTaskId);
  const target = world.tasks[taskId];
  if (root?.root === undefined || target === undefined || target.rootTaskId !== asg.rootTaskId) {
    return { ok: false, text: `没有任务 ${taskId}` };
  }
  if (target.root !== undefined) return { ok: false, text: '根任务不能退回。' };
  if (root.root.paused.value !== null || ENDED_TASK.has(root.status.value)) {
    return { ok: false, text: `根任务 ${asg.rootTaskId} 暂停中或已结束` };
  }
  const isLead = asg.taskId === asg.rootTaskId;
  const myTask = world.tasks[asg.taskId];
  const isDownstream = myTask !== undefined && myTask.dependsOn.value.includes(taskId);
  if (!isLead && !isDownstream) return { ok: false, text: '只能退回自己直接依赖的上游，或由主管退回。' };
  if (target.status.value !== 'completed') return { ok: false, text: `任务 ${taskId} 还没完成，不能退回。` };
  if (target.returnCount >= MAX_RETURNS) {
    return { ok: false, text: `已退回 ${MAX_RETURNS} 次，请调用 complete 或 fail，交给主管或用户决定。` };
  }
  const prior = lastWork(world, taskId);
  if (prior === undefined) return { ok: false, text: `任务 ${taskId} 没有派出过干活委派` };
  const modelRef = modelRefOf(world, prior.assigneeAgentId);
  const spec = world.agents[prior.assigneeAgentId]?.spec.value;
  if (modelRef === undefined || spec === undefined) return { ok: false, text: `任务 ${taskId} 的负责人模型不可用` };
  const actor = agentActor(job);
  const returnCount = target.returnCount + 1;
  const notice = `上游《${titleText(target.title)}》被退回修改，新版本完成后会再交给你`;
  const dependents = liveDependents(world, taskId, asg.rootTaskId);
  const notices: { assignmentId: AssignmentId; messageId: MessageId }[] = [];
  const result = await told(async () => {
    await ctx.write((first: Seq): EventDraft[] => {
      const assignmentId = ctx.deps.ids.next('asg');
      const drafts: EventDraft[] = [
        draft('task.reopened', {
          taskId, byAgentId: asg.assigneeAgentId, reason: said(reason), returnCount,
        }, actor, { rootTaskId: asg.rootTaskId, taskId }),
        draft('assignment.created', {
          assignmentId,
          taskId,
          assigneeAgentId: prior.assigneeAgentId,
          requester: prior.requester,
          purpose: 'work',
          attempt: prior.attempt + 1,
          provider: spec.providerId,
          reason: 'reopened',
          inheritsFrom: prior.assignmentId,
          trigger: first,
          modelRef,
          layers: spec.layers,
        }, SYSTEM, { rootTaskId: asg.rootTaskId, taskId, agentId: prior.assigneeAgentId, assignmentId }, { cause: first }),
      ];
      for (const dep of dependents) {
        const messageId = ctx.deps.ids.next('msg');
        notices.push({ assignmentId: dep.assignmentId, messageId });
        const route = dep.status.value === 'waiting' ? 'wake' as const : 'next_call' as const;
        drafts.push(draft('message.sent', {
          messageId, from: { kind: 'system' }, to: { kind: 'agent', agentId: dep.assigneeAgentId },
          kind: 'notice', summary: notice, body: notice, route,
        }, SYSTEM, scopeOf(dep)));
      }
      return drafts;
    }, running(id));
  }, '已退回上游修改；这一批调用结束后停下来等，上游再次交到你手上再继续。');
  if (!result.ok) return result;
  for (const n of notices) tell(ctx, n.assignmentId, { kind: 'message', messageId: n.messageId });
  return { ...result, yield: { on: { kind: 'upstream', taskIds: [taskId] } } };
}

/** 6.2: Individual assignment is the mission at the root; the same is written in the same file, the completion of the mission at the time of the ongoing mission deliver Call-in (as in)I-05). */
async function deliver(ctx: Ctx, job: AssignmentJob, summary: string, outputs: readonly DeclaredOutput[], referenced: readonly ArtifactId[]): Promise<CollabResult> {
  const id = job.assignmentId;
  const asg = ctx.need(id);
  if (asg.purpose !== 'work' || asg.taskId !== asg.rootTaskId) return { ok: false, text: '只有根任务的负责人能用 deliver 交付。' };
  const { events, evidence } = await ctx.evidenceOf(asg);
  const checked = await checkOutputs(outputs, { assignmentId: id, taskId: asg.taskId, workspace: job.workspace }, writesOf(events, job.workspace), {
    blobs: ctx.deps.journal.blobs, ids: ctx.deps.ids,
  });
  const known = new Set((await ctx.eventsOf(asg.rootTaskId, ['artifact.recorded'])).map((e) => (e as EventEnvelope<'artifact.recorded'>).data.artifactId));
  const problems = [...(checked.ok ? [] : checked.problems), ...referenced.filter((a) => !known.has(a)).map((a) => `没有产出 ${a}`)];
  if (!checked.ok || problems.length > 0) return rejectVerification(ctx, id, problems);
  const actor = agentActor(job);
  const artifacts = [...checked.artifacts.map((a) => a.artifactId), ...referenced];
  const text = said(summary);
  const head = [
    ...checked.artifacts.map((a) => draft('artifact.recorded', a, actor, scopeOf(asg), { blobs: a.blob === undefined ? [] : [a.blob] })),
    draft('assignment.completed', { assignmentId: id, artifacts, via: 'deliver' }, actor, scopeOf(asg)),
    reported(asg, 'completed', evidence, actor, { summary: text, artifacts }),
  ];
  const tail = (cause: Seq): EventDraft[] => [
    draft('task.completed', { taskId: asg.taskId, artifacts, assignmentId: id }, SYSTEM, scopeOf(asg), { cause }),
    deliveryMessage(ctx.deps.ids.next('msg'), asg.assigneeAgentId, text, artifacts, asg),
  ];
  const result = await told(async () => {
    const call = runningCall(ctx.world(), id, 'deliver');
    if (call !== undefined) {
      await ctx.write([...head, ...tail(call)], running(id));
      return;
    }
    // Provisional: not in progress deliver The call (reverse directly from outside providers) is in two series, and the call is in two series.task.completed It's...cause Point assignment.completed.
    const written = await ctx.write(head, running(id));
    const completed = written.find((e) => e.type === 'assignment.completed');
    if (completed !== undefined) await ctx.write(tail(completed.seq), () => undefined);
  }, '已交付给用户，任务完成。');
  if (result.ok) ctx.verificationMisses.delete(id);
  return result;
}

export function collabOps(ctx: Ctx, kick: () => void = () => undefined): HostOps {
  return {
    proposePlan: (job, items, rationale) => proposePlan(ctx, job, items, rationale),
    revisePlan: async (job, changes: PlanChangeInput[], reason) => {
      const result = await hostRevisePlan(ctx, job, changes, reason);
      if (result.ok && job.purpose === 'work') kick();
      return result;
    },
    complete: (job, outputs, summary) => complete(ctx, job, outputs, summary),
    deliver: (job, summary, outputs, artifacts) => deliver(ctx, job, summary, outputs, artifacts),
    fail: (job, reason, summary) => told(
      () => ctx.failed(job.assignmentId, { kind: 'gave_up', message: 'Agent 放弃了这个任务', detail: said(reason) }, agentActor(job), summary),
      '已记下失败并告诉用户。',
    ),
    progress: async (job, note) => {
      // 01 / 04b: progress_reported It's...provenance It's just...external (external reporting, internal process invisible)
      const asg = ctx.need(job.assignmentId);
      const event = draft('assignment.progress_reported', {
        providerId: asg.provider, text: note.text, ...(note.stage === undefined ? {} : { stage: note.stage }),
      }, SYSTEM, scopeOf(asg));
      await ctx.write([{ ...event, provenance: 'external' }], running(job.assignmentId));
    },
    sendMessage: (job, to, summary, body) => sendMessage(ctx, job, to, summary, body),
    ask: async (job, to, summary, question) => {
      const result = await ask(ctx, job, to, summary, question);
      // If you ask me, you will be able to answer the question.assignment.created No, I'm not.KICK_ON I'm gonna kick dispatch for the seat.
      if (result.ok) kick();
      return result;
    },
    reply: (job, messageId, summary, answer) => reply(ctx, job, messageId, summary, answer),
    returnForRevision: (job, taskId, reason) => returnForRevision(ctx, job, taskId, reason),
  };
}
