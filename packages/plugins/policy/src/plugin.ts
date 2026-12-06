// 内置插件 builtin.policy（02 第 5.1、5.4 节）：担任“审批与权限”位置。
// 启动时从记录推回审批状态再交出引擎；重启时把还在等的审批补写作废，cause 由内核指向 service.started。
// Agent 的上限、根任务的负责人从推算（WorldState）里读；“模型代审”每次用时从扩展点取。
import type { AppendOptions, BuiltinPlugin, Journal, PluginContext, Reviewer } from '@product/contracts';
import type { AgentId, PermissionCeiling, TaskId } from '@product/protocol';
import type { PolicyDeps } from './core.js';
import { createPolicyEngine } from './engine.js';
import type { PolicyTaskView, PolicyWorld } from './state.js';

const VERSION = '0.1.0';

export interface PolicyPluginOptions {
  /** 判定视图里来自启动参数的部分（平台、目录根、身份等），K 在组装时给。 */
  readonly base: PolicyDeps['base'];
  readonly plan?: PolicyDeps['plan'];
}

/** 插件读的 WorldState 字段；policy 不为几个类型依赖 projection，按结构对上。 */
interface PluginWorld extends PolicyWorld {
  agents: Readonly<Record<string, {
    spec: { value: { permissionCeiling: PermissionCeiling; parentAgentId?: AgentId; agentId: AgentId } };
  }>>;
  tasks: Readonly<Record<string, PolicyTaskView & { root?: { leadAgentId: AgentId } }>>;
  plans?: Readonly<Record<string, { rootTaskId: TaskId; leadAgentId: AgentId }>>;
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

function isPluginWorld(x: unknown): x is PluginWorld {
  return isRecord(x) && isRecord(x['approvals']) && isRecord(x['grants']) && isRecord(x['mode']) && isRecord(x['agents']) && isRecord(x['tasks']) && isRecord(x['toolCalls']);
}

function world(state: unknown): PluginWorld {
  if (!isPluginWorld(state)) throw new Error('执行记录的推算不是 WorldState，审批插件没法用');
  return state;
}

/** 位置给的是 Journal<unknown>；这里检查推算的形状后当 Journal<PluginWorld> 用。 */
function worldJournal(journal: Journal): Journal<PluginWorld> {
  return {
    append: (drafts, opts?: AppendOptions<PluginWorld>) => {
      const guard = opts?.guard;
      return guard === undefined ? journal.append(drafts) : journal.append(drafts, { guard: (state) => guard(world(state)) });
    },
    read: (q) => journal.read(q),
    get: (seqs) => journal.get(seqs),
    head: () => journal.head(),
    view: () => world(journal.view()),
    snapshot: (at) => journal.snapshot(at),
    subscribe: (afterSeq, sink) => journal.subscribe(afterSeq, sink),
    blobs: journal.blobs,
  };
}

function deps(ctx: PluginContext, opts: PolicyPluginOptions): PolicyDeps {
  const journal = worldJournal(ctx.slot('journal'));
  return {
    journal, ids: ctx.ids, clock: ctx.clock, base: opts.base,
    ...(opts.plan === undefined ? {} : { plan: opts.plan }),
    // TODO(P1-15-1) 多个担任者时按设置里的 reviewerId 挑（05 第 11 节）还没做，先取第一个。
    get reviewer(): Reviewer | undefined {
      return ctx.points('reviewer')[0]?.impl;
    },
    agents: {
      ceiling(agentId: AgentId): PermissionCeiling {
        const agent = journal.view().agents[agentId];
        if (agent === undefined) throw new Error(`不认识的 Agent：${agentId}`);
        return agent.spec.value.permissionCeiling;
      },
      lead: (rootTaskId: TaskId) => journal.view().tasks[rootTaskId]?.root?.leadAgentId,
      parentOf: (agentId: AgentId) => journal.view().agents[agentId]?.spec.value.parentAgentId,
      childrenOf: (leadAgentId: AgentId) => Object.values(journal.view().agents)
        .filter((a) => a.spec.value.parentAgentId === leadAgentId)
        .map((a) => a.spec.value.agentId),
    },
    planRoot: (planId) => {
      const plan = journal.view().plans?.[planId];
      return plan === undefined ? undefined : { rootTaskId: plan.rootTaskId, leadAgentId: plan.leadAgentId };
    },
  };
}

export function createPolicyPlugin(opts: PolicyPluginOptions): BuiltinPlugin {
  let engine: ReturnType<typeof createPolicyEngine> | undefined;
  return {
    manifest: {
      manifestVersion: 1, id: 'builtin.policy', version: VERSION, name: '审批与权限',
      description: '操作归类、判定、审批队列、授权、权限上限与档位',
      engines: { host: '^1.0', protocol: [1] }, requires: ['journal'],
      contributes: [{ kind: 'slot', slot: 'policy', version: 1 }], capabilities: [],
    },
    async start(ctx) {
      const started = createPolicyEngine(deps(ctx, opts));
      await started.restore();
      engine = started;
      if (!ctx.provide('policy', started)) ctx.log.info('policy 位置已有担任者，内置审批没被选上');
    },
    async recover() {
      return engine?.recover() ?? [];
    },
  };
}
