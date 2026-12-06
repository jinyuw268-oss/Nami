// "To someone.Agent"Counterground (07 Section 5.4, Section 5.6) " Default Agent": In-service Agent list, choose who by default, each Agent What do you write about the model?
// Default selection: active, origin- Yes.default' (default)Agent;select the first in the list without.
// Modelling: specific modeling; modelRef Yes null"Follow the default model", and then the default model.WorldState.defaultModel It's not written yet.
// Model name display name (e. g.)DeepSeek V4": Take it.models.list It's...ModelSummary.displayName, by service provider and model; return of model logos only if not available
import type { AgentId, ModelRef, ModelSummary, TextField } from '@product/protocol';
import type { WorldState } from '@product/projection';

/** One.Agent Which model: own text is the model name, or follows the default model (current: the current default model name; null The default model is not yet in place.*/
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

/** Models in this column (07 Section 5.6): Following default models DeepSeek V4; not default model: follow default model not set.*/
export function modelText(model: AgentModelView): string {
  if (model.kind === 'own') return model.text;
  return `${MODEL_TEXTS.follow} · ${model.current === null ? MODEL_TEXTS.notSet : model.current}`;
}

/** (a) The displayed name of the model; models.list It's not in there. It's not in the list.*/
export function modelDisplayName(ref: ModelRef, models: readonly ModelSummary[]): string {
  return models.find((entry) => entry.ref.providerId === ref.providerId && entry.ref.modelId === ref.modelId)?.displayName ?? ref.modelId;
}

/** Default model name for the current; not yet set null. */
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

/** Default selection of whom: isDefault The one; no.Agent Back undefined. */
export function defaultAgentId(agents: readonly NewTaskAgent[]): AgentId | undefined {
  return agents.find((agent) => agent.isDefault)?.agentId;
}
