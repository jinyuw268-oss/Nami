// 默认 Agent（名字“助手”与整套做法暂定）：在职的 Agent 一个都没有时，就绪时由系统写一条 agent.created
// modelRef 为 null 即跟随默认模型，建分派时取 agent.modelRef ?? 当前默认模型（04b 第 1.1 节）。
// 形象（04 第 2.2 节，09 第 4 节第 8 条）：avatarRef 永远是实际要显示的那一个；跟随默认模型、没钉形象的，默认模型变了由这里换。
import type { ModelSummary } from '@product/contracts';
import type { AgentId, EventDraft, ModelRef, PackId, ProviderConfiguredData } from '@product/protocol';
import type { Ctx } from './core.js';
import { draft, SYSTEM } from './drafts.js';
import { OrchestratorFailure } from './errors.js';
import type { Check, World } from './world.js';

const OTHER: PackId = 'builtin.other';
const LOCAL: PackId = 'builtin.local';

const sameModel = (a: ModelRef, b: ModelRef): boolean => a.providerId === b.providerId && a.modelId === b.modelId;
const inService = (world: World): World['agents'][string][] => Object.values(world.agents).filter((a) => !a.archived);

/** 在职的、origin 为 default 的那个（界面“默认选中”的也是它）。 */
export function defaultAgentOf(world: World): AgentId | null {
  return inService(world).find((a) => a.spec.value.origin === 'default')?.spec.value.agentId ?? null;
}

export const noAgentInService: Check = (world) =>
  inService(world).length === 0 ? undefined : new OrchestratorFailure('precondition_failed', '已经有在职的 Agent，不建默认 Agent');

export function defaultAgentDraft(agentId: AgentId, avatarRef: PackId): EventDraft {
  return draft('agent.created', {
    agentId, name: '助手', role: { title: '助手', duties: '用户交代什么就做什么，做完交付给用户' }, modelRef: null,
    avatarRef, avatarPinned: false, origin: 'default', layers: ['fs', 'browser', 'desktop'], skills: 'all', mcpServers: [], providerId: 'builtin',
    permissionCeiling: { maxMode: 'full_access', layers: ['fs', 'browser', 'desktop'], apps: 'any', mcpServers: 'any' },
  }, SYSTEM, { agentId });
}

/**
 * 这次分派实际用的模型。用到默认模型时照 03 第 8.7 节先查：没设、或 models 里它不是 ready，就拒绝，不写任何事件。
 * domain 是 default_model_not_set / default_model_unavailable（本机接口回 409 的码）；用不了的原因在 problems，current 也带一份。
 * problems 只有 no_credentials 时，message 用 03 第 6.1 节的「未配置密钥」（07 第 11.1 节）；别的组合仍是「默认模型现在用不了」。在这里抛出，请求不发出。
*/
export function modelFor(world: World, ref: ModelRef | null, models: (() => readonly ModelSummary[]) | undefined): ModelRef {
  if (ref !== null) return ref;
  const model = world.defaultModel.value;
  if (model === null) throw new OrchestratorFailure('precondition_failed', '还没有设默认模型', { domain: 'default_model_not_set' });
  if (models === undefined) return model;
  const summary = models().find((m) => sameModel(m.ref, model));
  if (summary?.ready !== true) {
    const problems = summary?.problems ?? [];
    const message = problems.length === 1 && problems[0] === 'no_credentials' ? '未配置密钥' : '默认模型现在用不了';
    throw new OrchestratorFailure('precondition_failed', message, { domain: 'default_model_unavailable', current: { problems }, problems });
  }
  return model;
}

/** 服务商最新的配置（provider.configured 每次是完整快照），取 defaultAvatar 和 kind。 */
export async function providerConfigs(ctx: Ctx): Promise<Map<string, ProviderConfiguredData>> {
  const out = new Map<string, ProviderConfiguredData>();
  for await (const e of ctx.deps.journal.read({ types: ['provider.configured'] })) {
    const data = e.data as ProviderConfiguredData;
    out.set(data.providerId, data);
  }
  return out;
}

/** 按服务商的 defaultAvatar；没有对应立绘的本地模型用“本地模型”，云服务和自定义接口用“其他模型”；还没设默认模型用“其他模型”。 */
export function avatarFor(model: ModelRef | null, configs: ReadonlyMap<string, ProviderConfiguredData>): PackId {
  if (model === null) return OTHER;
  const config = configs.get(model.providerId);
  return config?.defaultAvatar ?? (config?.kind === 'local' ? LOCAL : OTHER);
}

/** 跟随默认模型、没钉形象、形象和当前默认模型的不一致的，各补一条系统发起的 agent.updated。 */
export async function avatarDrafts(ctx: Ctx): Promise<EventDraft[]> {
  const world = ctx.world();
  const want = avatarFor(world.defaultModel.value, await providerConfigs(ctx));
  return inService(world).flatMap(({ spec: { value: spec } }) => (spec.modelRef === null && !spec.avatarPinned && spec.avatarRef !== want
    ? [draft('agent.updated', { agentId: spec.agentId, changes: { avatarRef: want } }, SYSTEM, { agentId: spec.agentId })]
    : []));
}
