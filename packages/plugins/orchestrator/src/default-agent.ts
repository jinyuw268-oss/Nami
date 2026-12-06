// Default Agent (name "assist" and "set of practices"): In-service Agent When none of them are ready, write one by the system.agent.created
// modelRef Yes null This is the default model that follows, which is taken when assigned agent.modelRef♪ Current Default Model (04b Section 1.1.
// Image (04 Section 2.2, 09 Section 4 Article 8): avatarRef It's always the one that's actually going to show; following the default model, without a nailing image, the default model is changed here.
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

/** In-service, origin Yes default The one that's on the interface.*/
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
 * This assignment of the actual model... when the default model is used, check first: no, or models It's not.ready No, no, no, no, no, no.
 * domain Yes.default_model_not_set / default_model_unavailable (Box interface back to code 409); the reason it's not working is problems, current Bring one too.
 * problems Just...no_credentials The blog is also available.message Use Section 6.1 of 03 "Unallocated Key" (07 Section 11.1); the other combination is still "Default Model Not Used." Throws it out here, requests not sent.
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

/** Service provider 's latest configuration (%2)provider.configured Every time it's a complete snapshot, take it.defaultAvatar and kind. */
export async function providerConfigs(ctx: Ctx): Promise<Map<string, ProviderConfiguredData>> {
  const out = new Map<string, ProviderConfiguredData>();
  for await (const e of ctx.deps.journal.read({ types: ['provider.configured'] })) {
    const data = e.data as ProviderConfiguredData;
    out.set(data.providerId, data);
  }
  return out;
}

/** By service provider defaultAvatar; no local model for stand-by drawings, cloud service and custom interfaces, other models; no default model, other models.*/
export function avatarFor(model: ModelRef | null, configs: ReadonlyMap<string, ProviderConfiguredData>): PackId {
  if (model === null) return OTHER;
  const config = configs.get(model.providerId);
  return config?.defaultAvatar ?? (config?.kind === 'local' ? LOCAL : OTHER);
}

/** Following default models, uncruised images, images and current default models, each system is initiated agent.updated. */
export async function avatarDrafts(ctx: Ctx): Promise<EventDraft[]> {
  const world = ctx.world();
  const want = avatarFor(world.defaultModel.value, await providerConfigs(ctx));
  return inService(world).flatMap(({ spec: { value: spec } }) => (spec.modelRef === null && !spec.avatarPinned && spec.avatarRef !== want
    ? [draft('agent.updated', { agentId: spec.agentId, changes: { avatarRef: want } }, SYSTEM, { agentId: spec.agentId })]
    : []));
}
