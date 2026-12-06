// Inline Plugins builtin.policy (02 Section 5.1, 5.4): Position as "Acquisition and Authority".
// On startup, push back the record and hand over the engine; when restarting, write off the approval that is still waiting.cause Pointed from kernel service.started.
// Agent the ceiling, the head of the root mission is deduced (WorldState Read in; "Model Review" takes it from extension points every time it takes.
import type { AppendOptions, BuiltinPlugin, Journal, PluginContext, Reviewer } from '@product/contracts';
import type { AgentId, PermissionCeiling, TaskId } from '@product/protocol';
import type { PolicyDeps } from './core.js';
import { createPolicyEngine } from './engine.js';
import type { PolicyTaskView, PolicyWorld } from './state.js';

const VERSION = '0.1.0';

export interface PolicyPluginOptions {
  /** The view is based on the component of the starting parameters (platform, directory root, identity, etc.).K I'll give it to you during assembly.*/
  readonly base: PolicyDeps['base'];
  readonly plan?: PolicyDeps['plan'];
}

/** Plugin Reads WorldState Fields; policy Not dependent for several types projection- I'm gonna get it up by structure.*/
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

/** The location is...Journal<unknown>;here check the extrapolated shape Journal<PluginWorld> Use.*/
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
    // TODO (P1-15-1) Press settings for multiple incumbents reviewerId Picking is not done yet. Take the first one.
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
