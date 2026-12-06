// builtin.policy. The component of the determination view from the start parameters is given by the assembly root.
// The machine's path is taken from the platform list.06b Path variable for section 9;working folders for rooting tasks root.workspace;draft section 06 Section 3.1.
// previewPlan It's...deps.plan From WorldState.plans Take (P2-07;no score found plan / revision).
import type { BuiltinPlugin, Journal } from '@product/contracts';
import { expandPathVariables, scratchLayout } from '@product/exec';
import { createPolicyPlugin, type PlanFacts, type PolicyDeps } from '@product/policy';
import type { AgentId, Layer, PlanId, PlatformManifest, TaskId } from '@product/protocol';
import { commandSandboxSettings } from './settings.js';

/** Several root directories of the machine are already real paths; tmp It's a system temporary directory.*/
export interface MachineRoots {
  readonly home: string;
  readonly tmp: string;
  readonly dataDir: string;
  readonly appRoot: string;
}

export interface PolicyAssembly {
  readonly platform: PlatformManifest;
  readonly roots: MachineRoots;
  /** The interface is listening to the address, it was empty.*/
  endpoints(): { host: string; port: number }[];
}

function rootWorkspace(view: unknown, rootTaskId: TaskId): string {
  const tasks = (view as { readonly tasks?: Readonly<Record<string, { readonly root?: { readonly workspace?: unknown } }>> }).tasks;
  const workspace = tasks?.[rootTaskId]?.root?.workspace;
  if (typeof workspace !== 'string') throw new Error(`世界状态里没有根任务 ${rootTaskId} 的工作文件夹`);
  return workspace;
}

export function policyBase(assembly: PolicyAssembly, view: () => unknown): PolicyDeps['base'] {
  const { platform, roots } = assembly;
  const variables = { home: roots.home, tmp: roots.tmp, dataDir: roots.dataDir, appRoot: roots.appRoot };
  const expand = (list: readonly string[]): string[] => list.map((text) => expandPathVariables(text, variables));
  const machine = {
    home: roots.home, dataDir: roots.dataDir, appRoot: roots.appRoot,
    systemWriteProtected: expand(platform.sandbox.systemWriteProtected), tempWritable: expand(platform.sandbox.tempWritable),
    selfAppIds: [...platform.helper.selfAppIds],
  };
  return (who) => {
    const world = view();
    return {
      workspace: rootWorkspace(world, who.rootTaskId),
      scratch: scratchLayout(roots.tmp, who.agentId).root,
      platform: platform.policy,
      machine,
      netAllowAll: commandSandboxSettings(world).netAllowAll,
      productEndpoints: assembly.endpoints(),
    };
  };
}

/** Minimum shape of the calculated scheme modified (not dependent)projection packages;fields and 01 Section 7.2/plans Rules aligned.*/
interface WorldPlanItem {
  readonly itemId: string;
  readonly layers: readonly Layer[];
  readonly sites?: readonly string[];
}

interface WorldPlan {
  readonly rootTaskId: TaskId;
  readonly leadAgentId: AgentId;
  readonly latest: { readonly value: { readonly revision: number; readonly items: readonly WorldPlanItem[] } };
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null;
}

function asWorldPlan(raw: unknown): WorldPlan | undefined {
  if (!isRecord(raw)) return undefined;
  const latest = raw['latest'];
  if (!isRecord(latest)) return undefined;
  const value = latest['value'];
  if (!isRecord(value)) return undefined;
  const revision = value['revision'];
  const items = value['items'];
  const rootTaskId = raw['rootTaskId'];
  const leadAgentId = raw['leadAgentId'];
  if (typeof revision !== 'number' || !Array.isArray(items)) return undefined;
  if (typeof rootTaskId !== 'string' || typeof leadAgentId !== 'string') return undefined;
  return {
    rootTaskId: rootTaskId as TaskId,
    leadAgentId: leadAgentId as AgentId,
    latest: { value: { revision, items: items as WorldPlanItem[] } },
  };
}

/** From the current state of the world previewPlan The fact of the plan; no such scheme/ no such version missing. */
export function planFromWorld(view: () => unknown): NonNullable<PolicyDeps['plan']> {
  return (planId: PlanId, revision: number): PlanFacts | { missing: 'plan' | 'revision' } => {
    const plans = (view() as { readonly plans?: Readonly<Record<string, unknown>> }).plans;
    const plan = asWorldPlan(plans?.[planId]);
    if (plan === undefined) return { missing: 'plan' };
    if (plan.latest.value.revision !== revision) return { missing: 'revision' };
    return {
      leadAgentId: plan.leadAgentId,
      rootTaskId: plan.rootTaskId,
      items: plan.latest.value.items.map((item) => ({
        itemId: item.itemId,
        sites: item.sites === undefined ? [] : [...item.sites],
        layers: [...item.layers],
      })),
    };
  };
}

export function policyPlugin(assembly: PolicyAssembly): BuiltinPlugin {
  let journal: Journal | undefined;
  const view = (): unknown => {
    if (journal === undefined) throw new Error('builtin.policy 还没启动就来要判定视图');
    return journal.view();
  };
  const inner = createPolicyPlugin({ base: policyBase(assembly, view), plan: planFromWorld(view) });
  return {
    ...inner,
    start: async (ctx) => {
      journal = ctx.slot('journal');
      await inner.start(ctx);
    },
  };
}
