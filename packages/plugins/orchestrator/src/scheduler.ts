// Schedule (Present)04b Section 5.2: Queue, interrupt, suspending assignment, take seats, write assignment.started or assignment.resumed And then it's delivered to the provider.
// End of cycle of business (done The collaborative organization ends with its results: three failed articles and then another round.
import type { AgentRun, AssignmentJob } from '@product/contracts';
import type { AssignmentError, AssignmentId, EventEnvelope } from '@product/protocol';
import type { Ctx } from './core.js';
import { dispatchReady } from './dispatch.js';
import { startedOrResumed } from './drafts.js';
import { OrchestratorFailure } from './errors.js';
import { createHost, type HostOps } from './host.js';
import { assignmentsOf, countsTowardParallel, rootEnded, rootOf, seatsTaken, type World } from './world.js';

/** TODO (P1-18-3 Global parallel ceiling: 04b Section 5.2 is set-up, stage 1 writes dead.*/
const GLOBAL_SEATS = 8;

/** Can you start with a seat (or continue): Agent The seat is empty, the root is not suspended, the task is not taken over, the parallel ceiling is not exceeded.*/
export function takeProblem(world: World, id: AssignmentId): OrchestratorFailure | undefined {
  const asg = world.assignments[id];
  const root = asg === undefined ? undefined : rootOf(world, asg.rootTaskId);
  if (asg === undefined || root?.root === undefined) return new OrchestratorFailure('not_found', `没有委派 ${id}`);
  const status = asg.status.value;
  const pausedLive = (status === 'running' || status === 'waiting') && asg.paused;
  const busy = (message: string): OrchestratorFailure => new OrchestratorFailure('precondition_failed', message);
  if (status !== 'queued' && status !== 'interrupted' && !pausedLive) return busy(`委派 ${id} 是 ${status}，不用拿席位`);
  if (root.root.paused.value !== null || rootEnded(root)) return busy(`根任务 ${root.taskId} 暂停中或已结束`);
  if (asg.takenOver) return busy(`委派 ${id} 被接管中`);
  const agent = world.agents[asg.assigneeAgentId];
  if (agent === undefined || agent.archived) return new OrchestratorFailure('not_found', `没有 Agent ${asg.assigneeAgentId}`);
  if (agent.seat.value !== null && agent.seat.value !== id) return busy(`Agent ${asg.assigneeAgentId} 正忙`);
  // Proposed programme and integration does not include the current mandate/global ceiling (in thousands of United States dollars)04b Section 5.2.
  if (countsTowardParallel(world, asg)) {
    const held = assignmentsOf(world, root.taskId).filter((a) => (
      countsTowardParallel(world, a) && world.agents[a.assigneeAgentId]?.seat.value === a.assignmentId
    )).length;
    if (held >= root.root.maxParallel || seatsTaken(world) >= GLOBAL_SEATS) return busy('同时进行的委派已满');
  }
  return undefined;
}

export class Scheduler {
  readonly #ctx: Ctx;
  readonly #ops: HostOps;
  #busy = false;
  #again = false;
  #closed = false;

  constructor(ctx: Ctx, ops: HostOps) {
    this.#ctx = ctx;
    this.#ops = ops;
  }

  close(): void {
    this.#closed = true;
  }

  kick(): void {
    // The movement is in the backstage, and the caller returns when he has finished writing his own events.
    void this.#run().catch((error: unknown) => {
      this.#ctx.deps.log?.error('调度出错', { message: error instanceof Error ? error.message : String(error) });
    });
  }

  async #run(): Promise<void> {
    if (this.#busy) {
      this.#again = true;
      return;
    }
    this.#busy = true;
    try {
      do {
        this.#again = false;
        if (this.#closed) return;
        await dispatchReady(this.#ctx);
        const world = this.#ctx.world();
        const ready = Object.keys(world.assignments).sort().flatMap((key) => {
          const asg = world.assignments[key];
          return asg !== undefined && takeProblem(world, asg.assignmentId) === undefined ? [asg.assignmentId] : [];
        });
        for (const id of ready) await this.#take(id);
      } while (this.#again);
    } finally {
      this.#busy = false;
    }
  }

  async #take(id: AssignmentId): Promise<void> {
    const asg = this.#ctx.need(id);
    try {
      await this.#ctx.write([startedOrResumed(asg)], (world) => takeProblem(world, id));
    } catch (error) {
      // Expected failure: this round is filled with previous assignments, pending the next dispatch.
      if (error instanceof OrchestratorFailure) return;
      throw error;
    }
    const live = this.#ctx.runs.get(id);
    if (live !== undefined && asg.status.value !== 'interrupted') {
      live.run.resume();
      return;
    }
    const status = asg.status.value;
    await this.#launch(id, status === 'queued' ? undefined : { after: status === 'interrupted' ? 'interrupted' : 'paused' });
  }

  async #launch(id: AssignmentId, resume: AssignmentJob['resume']): Promise<void> {
    const world = this.#ctx.world();
    const asg = this.#ctx.need(id);
    const root = rootOf(world, asg.rootTaskId)?.root;
    const spec = world.agents[asg.assigneeAgentId]?.spec.value;
    const created = (await this.#ctx.eventsOf(asg.rootTaskId, ['assignment.created']))
      .map((e) => e as EventEnvelope<'assignment.created'>).find((e) => e.data.assignmentId === id)?.data;
    const provider = this.#ctx.deps.providers()[asg.provider];
    if (root === undefined || spec === undefined || created === undefined || provider === undefined) {
      await this.#ctx.failed(id, { kind: 'provider', message: `没有子 Agent 提供者 ${asg.provider}，或委派的记录不全` });
      return;
    }
    const abort = new AbortController();
    const task = world.tasks[asg.taskId];
    const planItemId = task?.planItemId;
    const job: AssignmentJob = {
      assignmentId: id, taskId: asg.taskId, rootTaskId: asg.rootTaskId, purpose: asg.purpose,
      role: root.start === 'solo' ? 'solo' : asg.taskId === asg.rootTaskId ? 'lead' : 'member',
      agent: spec, modelRef: created.modelRef, layers: created.layers, workspace: root.workspace,
      ...(planItemId === undefined ? {} : { planItemId }),
      ...(resume === undefined ? {} : { resume }),
    };
    let run: AgentRun;
    try {
      run = provider.start(job, createHost(this.#ops, job, abort.signal));
    } catch (error) {
      // Expected failure: failure of provider to take up, failure by provider
      await this.#ctx.failed(id, { kind: 'provider', message: error instanceof Error ? error.message : '子 Agent 提供者启动失败' });
      return;
    }
    this.#ctx.runs.set(id, { run, abort });
    // It's not like it's a cycle.resolve Finish it in the backstage.
    void run.done.then(
      (end) => this.#ended(id, run, end.outcome === 'failed' ? end.error ?? { kind: 'internal', message: '做事循环以失败结束，没给原因' } : undefined),
      (error: unknown) => this.#ended(id, run, { kind: 'internal', message: error instanceof Error ? error.message : '做事循环异常结束' }),
    ).catch((error: unknown) => {
      this.#ctx.deps.log?.error('委派收尾出错', { assignmentId: id, message: error instanceof Error ? error.message : String(error) });
    });
  }

  async #ended(id: AssignmentId, run: AgentRun, error: AssignmentError | undefined): Promise<void> {
    if (this.#ctx.runs.get(id)?.run === run) this.#ctx.runs.delete(id);
    if (error !== undefined && this.#ctx.world().assignments[id]?.status.value === 'running') await this.#ctx.failed(id, error);
    this.kick();
  }
}
