// “交给某个 Agent”的候选（07 第 5.4 节、第 5.6 节“默认 Agent”）：在职的 Agent 列表、默认选谁、每个 Agent 的模型怎么写。
// 默认选中：在职的、origin 为 'default' 的那个（默认 Agent）；没有就选列表里第一个。
// 模型的写法：具体模型照写；modelRef 为 null 的写“跟随默认模型”，后面跟现在的默认模型（WorldState.defaultModel），还没设写“还没设”。
// 模型名写显示名（如“DeepSeek V4”）：取 models.list 的 ModelSummary.displayName，按服务商和模型两个标识对；取不到才退回模型标识。
import type { AgentId, ModelRef, ModelSummary, TextField } from '@product/protocol';
import type { WorldState } from '@product/projection';

/** 一个 Agent 用哪个模型：自己的（text 是模型名），或跟随默认模型（current：现在的默认模型名；null 表示还没设默认模型）。 */
export type AgentModelView =
  | { readonly kind: 'own'; readonly text: string }
  | { readonly kind: 'follow'; readonly current: string | null };

export interface NewTaskAgent {
  readonly agentId: AgentId;
  readonly name: TextField;
  readonly isDefault: boolean;
  readonly model: AgentModelView;
}

export const MODEL_TEXTS = Object.freeze({
  follow: '跟随默认模型',
  notSet: '还没设',
});

/** 模型这一栏写什么（07 第 5.6 节）：跟随默认模型 · DeepSeek V4；还没设默认模型：跟随默认模型 · 还没设。 */
export function modelText(model: AgentModelView): string {
  if (model.kind === 'own') return model.text;
  return `${MODEL_TEXTS.follow} · ${model.current === null ? MODEL_TEXTS.notSet : model.current}`;
}

/** 模型的显示名；models.list 里没有（还没取到、或这个模型已不在列表里）就写模型标识。 */
export function modelDisplayName(ref: ModelRef, models: readonly ModelSummary[]): string {
  return models.find((entry) => entry.ref.providerId === ref.providerId && entry.ref.modelId === ref.modelId)?.displayName ?? ref.modelId;
}

/** 现在的默认模型名；还没设是 null。 */
export function readDefaultModel(world: WorldState, models: readonly ModelSummary[] = []): string | null {
  const ref = world.defaultModel.value;
  return ref === null ? null : modelDisplayName(ref, models);
}

export function selectNewTaskAgents(world: WorldState, models: readonly ModelSummary[] = []): readonly NewTaskAgent[] {
  const current = readDefaultModel(world, models);
  const agents = Object.entries(world.agents).filter(([, state]) => !state.archived);
  const defaultId = agents.find(([, state]) => state.spec.value.origin === 'default')?.[0] ?? agents[0]?.[0];
  return agents.map(([id, state]) => {
    const ref = state.spec.value.modelRef;
    const model: AgentModelView = ref === null ? { kind: 'follow', current } : { kind: 'own', text: modelDisplayName(ref, models) };
    return { agentId: id as AgentId, name: state.spec.value.name, isDefault: id === defaultId, model };
  });
}

/** 默认选谁：isDefault 的那个；没有 Agent 返回 undefined。 */
export function defaultAgentId(agents: readonly NewTaskAgent[]): AgentId | undefined {
  return agents.find((agent) => agent.isDefault)?.agentId;
}
