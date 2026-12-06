// Optimistic interface access (07 Section 2.3): scene, view, memorySeen, dismissed Page Saved localStorage Each device remembers each key ui.v1.
// They're interface preferences, not "sets," not execution records. What you read is not credible.
// Storage of injected KeyValueStorage Come in.localStorage, test memory is achieved)
import {
  boolean, id, integer, literal, number, object, oneOf, parseJson, record, union, type Schema,
} from '@product/protocol';
import type { AgentId } from '@product/protocol';
import type { LocalUiState, SceneLocal, ViewKind } from './local.js';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const PERSIST_KEYS = {
  scene: 'ui.v1.scene',
  view: 'ui.v1.view',
  memorySeen: 'ui.v1.memorySeen',
  dismissed: 'ui.v1.dismissed',
} as const;

export type Persisted = Partial<Pick<LocalUiState, 'scene' | 'view' | 'memorySeen' | 'dismissed'>>;

const viewSchema: Schema<ViewKind> = oneOf(['chat', 'scene', 'tasks', 'settings']);
const sceneSchema: Schema<SceneLocal> = object({
  scope: oneOf(['root', 'all']),
  compact: boolean(),
  edges: oneOf(['all', 'selected', 'none']),
  zoom: union(literal('fit'), number({ min: 0.01 })),
  renderer: oneOf(['auto', 'pixi', 'dom']),
});
const memorySeenSchema: Schema<Record<AgentId, number>> = record(integer({ min: 0 }), { key: id('agt') });
const dismissedSchema: Schema<Record<string, number>> = record(number({ min: 0 }));

/** Browser storage is not available (quotas, privacy mode, disabled) bygest DOMException: the expectation is failed, as if none; the other mistakes are defects, as usual.*/
function expectedStorageFailure(error: unknown): void {
  if (!(error instanceof DOMException)) throw error;
}

function readItem<T>(storage: KeyValueStorage, key: string, schema: Schema<T>): T | undefined {
  let text: string | null;
  try {
    text = storage.getItem(key);
  } catch (error) {
    expectedStorageFailure(error);
    return undefined;
  }
  if (text === null) return undefined;
  const checked = parseJson(text, schema);
  return checked.ok ? checked.value : undefined;
}

export function loadPersisted(storage: KeyValueStorage): Persisted {
  const loaded: Persisted = {};
  const view = readItem(storage, PERSIST_KEYS.view, viewSchema);
  if (view !== undefined) loaded.view = view;
  const scene = readItem(storage, PERSIST_KEYS.scene, sceneSchema);
  if (scene !== undefined) loaded.scene = scene;
  const memorySeen = readItem(storage, PERSIST_KEYS.memorySeen, memorySeenSchema);
  if (memorySeen !== undefined) loaded.memorySeen = memorySeen;
  const dismissed = readItem(storage, PERSIST_KEYS.dismissed, dismissedSchema);
  if (dismissed !== undefined) loaded.dismissed = dismissed;
  return loaded;
}

/** Only the one that changed. It's not written. It's not written: lost interfaces don't affect use.*/
export function savePersisted(storage: KeyValueStorage, next: LocalUiState, previous: LocalUiState): void {
  for (const name of Object.keys(PERSIST_KEYS) as (keyof typeof PERSIST_KEYS)[]) {
    if (next[name] === previous[name]) continue;
    try {
      storage.setItem(PERSIST_KEYS[name], JSON.stringify(next[name]));
    } catch (error) {
      expectedStorageFailure(error);
    }
  }
}
