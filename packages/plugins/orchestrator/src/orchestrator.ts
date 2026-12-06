// 协作编排（04b，P1-18；P2-03）：单独交代（solo）与临时组队先拟方案（plan_first / adhoc）；模板开工阶段 8。
// 委派的结束事件只由这里写（04 第 3.1 节）：做事循环只在 done 里交出结束方式和失败原因。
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

/** 04b 第 5.2 节：每个根任务默认同时 4 个委派。 */
const DEFAULT_PARALLEL = 4;

export interface SoloOrchestrator extends Orchestrator {
  /** 01 第 9.1 节第 4 步本领域的补写。 */
  recoverDrafts(): Promise<EventDraft[]>;
  /** 默认 Agent：最早写下的 origin 为 builtin、没有上级的 Agent；还没有时为 null。 */
  defaultAgentId(): AgentId | null;
  /** 全部装配、恢复完成后开始调度。 */
  begin(): Promise<void>;
  /** 正常退出：停下进行中的循环，补写中断与暂停。 */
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
    // collabOps 在开工后修订落地新委派时需要 kick；Scheduler 构造后再绑。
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
    // 临时组队：内置主管跟随默认模型，开工前先查默认模型（04b 第 1.1、9.3 节）。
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
        // 预期失败：写入那一刻已有在职的 Agent（用户抢先建了），就不再要默认的。
        if (!(error instanceof OrchestratorFailure)) throw error;
      }
    }
    await this.#syncAvatars();
    this.#unsubscribe = this.#ctx.deps.journal.subscribe(this.#ctx.deps.journal.head(), (e) => {
      if (e.type === 'provider.default_model_set') {
        // void：订阅回调是同步的；换形象排进 #avatars 这条链，出错只记日志，下次默认模型变了或重启时再核对。
        void (this.#avatars = this.#avatars.then(() => this.#syncAvatars()).catch((error: unknown) => {
          this.#ctx.deps.log?.error('跟随默认模型的 Agent 换形象失败', { message: error instanceof Error ? error.message : String(error) });
        }));
        return;
      }
      if (!KICK_ON.has(e.type)) return;
      // void：上游完成等事件可能让下游就绪；派出与拿席位在后台跑，失败只记日志。
      void dispatchReady(this.#ctx).then(() => this.#sched.kick()).catch((error: unknown) => {
        this.#ctx.deps.log?.error('就绪派出出错', { message: error instanceof Error ? error.message : String(error) });
      });
    });
    this.#sched.kick();
  }

  /** 两批之间服务挂了也能在就绪时补上。 */
  async #syncAvatars(): Promise<void> {
    const since = this.#ctx.world().defaultModel.since;
    const drafts = await avatarDrafts(this.#ctx);
    if (drafts.length === 0) return;
    try {
      await this.#ctx.write(drafts, (w) => (w.defaultModel.since === since ? undefined : new OrchestratorFailure('precondition_failed', '默认模型又变了')));
    } catch (error) {
      // 预期失败：写入前默认模型又变了，下一次通知会按新的再核对。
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
