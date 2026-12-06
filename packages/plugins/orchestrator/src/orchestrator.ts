// Collaborative organization (A/AC.254/5/Add.1)04b, P1-18; P2-03: Separately ()solo) and ad hoc teams ()plan_first / adhoc; template start phase 8.
// The end-of-missions assignment is written here only (04 Section 3.1): the cycle of doing is only done Lee gave me the way it ended and the reason for the failure.
import path from 'node:path';
import type { Orchestrator } from '@product/contracts';
import type { UsedWorkspace } from '@product/projection';
import { budgetSetDraft, type ActorRef, type AgentId, type AssignmentCreatedData, type AssignmentId, type EventDraft, type MessageId, type Seq, type StopTarget, type TaskId } from '@product/protocol';
import { requireAttachments } from './attachments.js';
import { collabOps } from './collab.js';
import { cancelTask as cancelChild, interruptionDrafts, pause, recoverDrafts, resume, retry, stop } from './control.js';
import { reassign as reassignTask } from './reassign.js';
import { Ctx, type OrchestratorDeps } from './core.js';
import { avatarDrafts, avatarFor, defaultAgentDraft, defaultAgentOf, modelFor, noAgentInService, providerConfigs } from './default-agent.js';
import { draft, titleOf } from './drafts.js';
import { updateAgent } from './agents.js';
import { addInstruction, answer } from './exchange.js';
import { notYet, OrchestratorFailure } from './errors.js';
import { dispatchReady } from './dispatch.js';
import { confirmPlan, discardPlan, revisePlan } from './plan.js';
import { Scheduler } from './scheduler.js';
import { usedWorkspaces, type Check } from './world.js';

const KICK_ON = new Set([
  'task.completed', 'task.reopened', 'task.resumed',
  'assignment.completed', 'assignment.failed', 'assignment.cancelled',
  'agent.waiting_started', 'agent.waiting_ended',
]);

/** 04b Section 5.2: Default of 4 assignments per mission*/
const DEFAULT_PARALLEL = 4;

export interface SoloOrchestrator extends Orchestrator {
  /** 01 Section 9.1 4 Supplementary in the field of stepbooks*/
  recoverDrafts(): Promise<EventDraft[]>;
  /** Default Agent: As early as possible origin Yes builtin No superiors.Agent;as not yet null. */
  defaultAgentId(): AgentId | null;
  /** All units, start dispatching when you're back on the line.*/
  begin(): Promise<void>;
  /** Normal exit: stop the ongoing cycle, finish and pause.*/
  shutdown(): Promise<void>;
}

export function createOrchestrator(deps: OrchestratorDeps): SoloOrchestrator {
  return new Solo(new Ctx(deps));
}

class Solo implements SoloOrchestrator {
  readonly #ctx: Ctx;
  readonly #sched: Scheduler;
  #unsubscribe: (() => void) | undefined;
  #avatars: Promise<void> = Promise.resolve();

  constructor(ctx: Ctx) {
    this.#ctx = ctx;
    // collabOps Need to revise new assignments after start of work kick; Scheduler- We'll tie it up.
    const holder: { sched?: Scheduler } = {};
    const ops = collabOps(ctx, () => holder.sched?.kick());
    holder.sched = new Scheduler(ctx, ops);
    this.#sched = holder.sched;
  }

  async createRootTask(input: Parameters<Orchestrator['createRootTask']>[0], actor: ActorRef): Promise<TaskId> {
    const { taskId, request, workspace, mode } = input;
    if (mode.kind === 'template') throw new OrchestratorFailure('invalid', '按模板开工在阶段 8 才有');
    if (mode.kind !== 'solo' && mode.kind !== 'adhoc') {
      throw new OrchestratorFailure('invalid', '开工方式只能是单独交代或临时组队');
    }
    const maxParallel = input.maxParallel ?? DEFAULT_PARALLEL;
    const problems = [
      ...(request.trim() === '' ? ['request 不能为空'] : []),
      ...(path.isAbsolute(workspace) ? [] : ['workspace 要是绝对路径']),
      ...(Number.isInteger(maxParallel) && maxParallel >= 1 ? [] : ['maxParallel 要是正整数']),
    ];
    if (problems.length > 0) throw new OrchestratorFailure('invalid', problems.join('；'), { problems });
    const planFirst = mode.kind === 'adhoc';
    const agentId = planFirst ? defaultAgentOf(this.#ctx.world()) : mode.agentId;
    if (agentId === null) throw new OrchestratorFailure('not_found', '还没有默认 Agent，不能临时组队');
    const check: Check = (world) => {
      if (world.tasks[taskId] !== undefined) {
        return new OrchestratorFailure('precondition_failed', `任务 ${taskId} 已存在`, { domain: 'task.already_exists', current: { taskId } });
      }
      const agent = world.agents[agentId];
      return agent === undefined || agent.archived ? new OrchestratorFailure('not_found', `没有 Agent ${agentId}`) : undefined;
    };
    const before = check(this.#ctx.world());
    if (before !== undefined) throw before;
    const spec = this.#ctx.world().agents[agentId]?.spec.value;
    if (spec === undefined) throw new OrchestratorFailure('not_found', `没有 Agent ${agentId}`);
    // Temporary team: Internal supervisor follows default model and check default model before starting work (infrastructure)04b I'm sorry 1.1,9.3 Section).
    const modelRef = modelFor(this.#ctx.world(), planFirst ? null : spec.modelRef, this.#ctx.deps.models);
    const userAttachments = await requireAttachments(this.#ctx, input.userAttachments);
    const assignmentId = this.#ctx.deps.ids.next('asg');
    const scope = { rootTaskId: taskId, taskId };
    const created: AssignmentCreatedData = {
      assignmentId, taskId, assigneeAgentId: agentId, requester: { kind: 'user' },
      purpose: planFirst ? 'plan' : 'work', attempt: 1, provider: spec.providerId, reason: 'initial',
      modelRef, layers: spec.layers,
    };
    await this.#ctx.write([
      draft('task.created', {
        taskId, parentId: null, title: titleOf(request), request, workspace,
        team: planFirst ? { source: 'adhoc' } : { source: 'none' },
        start: planFirst ? 'plan_first' : 'solo', leadAgentId: agentId, maxParallel,
        ...(userAttachments === undefined ? {} : { userAttachments }),
      }, actor, scope, userAttachments === undefined ? {} : { blobs: userAttachments.map((att) => att.blob) }),
      ...(input.budget === undefined || input.budget === 'unlimited' ? [] : [budgetSetDraft(taskId, input.budget, actor)]),
      draft('assignment.created', created, actor, { ...scope, agentId, assignmentId }),
    ], check);
    this.#sched.kick();
    return taskId;
  }

  listUsedWorkspaces(): UsedWorkspace[] {
    return usedWorkspaces(this.#ctx.world());
  }

  async stop(target: StopTarget, actor: ActorRef): Promise<void> {
    await stop(this.#ctx, target, actor);
    this.#sched.kick();
  }

  pause(rootTaskId: TaskId, actor: ActorRef): Promise<void> {
    return pause(this.#ctx, rootTaskId, actor);
  }

  async resume(rootTaskId: TaskId, actor: ActorRef): Promise<void> {
    await resume(this.#ctx, rootTaskId, actor);
    this.#sched.kick();
  }

  async retry(input: { taskId: TaskId; modelRef?: AssignmentCreatedData['modelRef'] }, actor: ActorRef): Promise<AssignmentId> {
    const id = await retry(this.#ctx, input, actor);
    this.#sched.kick();
    return id;
  }

  recoverDrafts(): Promise<EventDraft[]> {
    return recoverDrafts(this.#ctx);
  }

  defaultAgentId(): AgentId | null {
    return defaultAgentOf(this.#ctx.world());
  }

  async begin(): Promise<void> {
    if (noAgentInService(this.#ctx.world()) === undefined) {
      const avatar = avatarFor(this.#ctx.world().defaultModel.value, await providerConfigs(this.#ctx));
      try {
        await this.#ctx.write([defaultAgentDraft(this.#ctx.deps.ids.next('agt'), avatar)], noAgentInService);
      } catch (error) {
        // Expected failure: write in the time of the engagement Agent (User builds first) Then no more default.
        if (!(error instanceof OrchestratorFailure)) throw error;
      }
    }
    await this.#syncAvatars();
    this.#unsubscribe = this.#ctx.deps.journal.subscribe(this.#ctx.deps.journal.head(), (e) => {
      if (e.type === 'provider.default_model_set') {
        // void: Subscription echoes are synchronized; re-image #avatars This chain, error only logs, check next time the default model changes or restarts.
        void (this.#avatars = this.#avatars.then(() => this.#syncAvatars()).catch((error: unknown) => {
          this.#ctx.deps.log?.error('跟随默认模型的 Agent 换形象失败', { message: error instanceof Error ? error.message : String(error) });
        }));
        return;
      }
      if (!KICK_ON.has(e.type)) return;
      // void: Upstream completions, etc., may be ready for downstream; dispatching and taking seats in the backstage, failing to keep a log.
      void dispatchReady(this.#ctx).then(() => this.#sched.kick()).catch((error: unknown) => {
        this.#ctx.deps.log?.error('就绪派出出错', { message: error instanceof Error ? error.message : String(error) });
      });
    });
    this.#sched.kick();
  }

  /** The service between the two sets can be filled when it's ready.*/
  async #syncAvatars(): Promise<void> {
    const since = this.#ctx.world().defaultModel.since;
    const drafts = await avatarDrafts(this.#ctx);
    if (drafts.length === 0) return;
    try {
      await this.#ctx.write(drafts, (w) => (w.defaultModel.since === since ? undefined : new OrchestratorFailure('precondition_failed', '默认模型又变了')));
    } catch (error) {
      // Expected failure: the default model before writing has changed and the next notification will be rechecked.
      if (!(error instanceof OrchestratorFailure)) throw error;
    }
  }

  async shutdown(): Promise<void> {
    this.#unsubscribe?.();
    await this.#avatars;
    this.#sched.close();
    await Promise.all([...this.#ctx.runs.values()].map((l) => l.run.stop('service_stopping')));
    const drafts = interruptionDrafts(this.#ctx.world());
    if (drafts.length > 0) await this.#ctx.deps.journal.append(drafts);
  }

  async revisePlan(planId: Parameters<Orchestrator['revisePlan']>[0], baseRevision: number, changes: Parameters<Orchestrator['revisePlan']>[2], actor: ActorRef): Promise<number> {
    return revisePlan(this.#ctx, planId, baseRevision, changes, actor);
  }

  async confirmPlan(planId: Parameters<Orchestrator['confirmPlan']>[0], revision: number, actor: ActorRef): Promise<void> {
    await confirmPlan(this.#ctx, planId, revision, actor);
    this.#sched.kick();
  }

  async discardPlan(planId: Parameters<Orchestrator['discardPlan']>[0], actor: ActorRef): Promise<void> {
    await discardPlan(this.#ctx, planId, actor);
    this.#sched.kick();
  }
  updateAgent(input: Parameters<Orchestrator['updateAgent']>[0], actor: ActorRef): Promise<void> {
    return updateAgent(this.#ctx, input, actor);
  }
  addInstruction(input: Parameters<Orchestrator['addInstruction']>[0], actor: ActorRef): Promise<Seq> { return addInstruction(this.#ctx, input, actor); }
  answer(input: Parameters<Orchestrator['answer']>[0], actor: ActorRef): Promise<MessageId> { return answer(this.#ctx, input, actor); }
  async reassign(input: Parameters<Orchestrator['reassign']>[0], actor: ActorRef): Promise<AssignmentId | null> {
    const id = await reassignTask(this.#ctx, input, actor);
    this.#sched.kick();
    return id;
  }
  cancelTask(taskId: Parameters<Orchestrator['cancelTask']>[0], actor: ActorRef): Promise<void> {
    return cancelChild(this.#ctx, taskId, actor);
  }
  takeover(): Promise<void> { return Promise.reject(notYet('接管', 4)); }
  release(): Promise<void> { return Promise.reject(notYet('交还', 4)); }
  saveTemplate(): Promise<never> { return Promise.reject(notYet('保存团队模板', 8)); }
  deleteTemplate(): Promise<void> { return Promise.reject(notYet('删除团队模板', 8)); }
  saveSchedule(): Promise<never> { return Promise.reject(notYet('定时任务', 8)); }
  deleteSchedule(): Promise<void> { return Promise.reject(notYet('定时任务', 8)); }
  listTemplates(): Promise<never> { return Promise.reject(notYet('团队模板', 8)); }
}
