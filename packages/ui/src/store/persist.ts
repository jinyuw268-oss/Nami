// 界面偏好的存取（07 第 2.3 节）：scene、view、memorySeen、dismissed 存页面的 localStorage，每台设备各自记住，键 `ui.v1.<名>`。
// 它们是界面偏好，不是“设置”，不进执行记录。读到的东西不可信（别的版本写的、被改过的）：那一项格式不对就当没有，别的项照用。
// 存储经注入的 KeyValueStorage 进来（浏览器里传 localStorage，测试传内存实现）。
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

/** 浏览器存储不可用（配额、隐私模式、被禁用）抛 DOMException：预期失败，当作没有；别的错误是缺陷，照常抛出。 */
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

/** 只写变了的那一项（按引用比）。写不进去不抛：界面偏好丢了不影响使用。 */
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
