import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId } from '@product/protocol';
import { defaultLocalState, dismiss, withMemorySeen } from '../src/store/local.js';
import { loadPersisted, PERSIST_KEYS, savePersisted, type KeyValueStorage } from '../src/store/persist.js';

// Section 2.3: scene, view, memorySeen, dismissed Save localStorage (Each device remembers each other)ui.v1.- Your name.
// Reads are not credible (other versions written, modified): one in the wrong format is not written, the default value is used, the other items are used.

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Map<string, string>; writes: string[] } {
  const data = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    data,
    writes,
    getItem: (key) => data.get(key) ?? null,
    setItem(key, value) { writes.push(key); data.set(key, value); },
    removeItem(key) { data.delete(key); },
  };
}

const AGENT: AgentId = 'agt_0123456789ABCDEFGHJKMNPQRS';

test('[E-01] 键名：ui.v1.<名>，四项', () => {
  assert.deepEqual(PERSIST_KEYS, { scene: 'ui.v1.scene', view: 'ui.v1.view', memorySeen: 'ui.v1.memorySeen', dismissed: 'ui.v1.dismissed' });
});

test('[E-01] 什么都没存过：读出来是空的，由默认值补', () => {
  assert.deepEqual(loadPersisted(memoryStorage()), {});
});

test('[E-01] 存了再读：四项原样回来', () => {
  const storage = memoryStorage();
  let state = defaultLocalState();
  state = { ...state, view: 'scene', scene: { scope: 'all', compact: true, edges: 'none', zoom: 1.5, renderer: 'dom' } };
  state = withMemorySeen(state, AGENT, 4);
  state = dismiss(state, 'budget:tsk_x', 12);
  savePersisted(storage, state, defaultLocalState());
  assert.deepEqual(loadPersisted(storage), { view: 'scene', scene: state.scene, memorySeen: { [AGENT]: 4 }, dismissed: { 'budget:tsk_x': 12 } });
});

test('[E-01] 只写变了的那一项（按引用比），没变就一次都不写', () => {
  const storage = memoryStorage();
  const before = defaultLocalState();
  savePersisted(storage, before, before);
  assert.deepEqual(storage.writes, []);
  savePersisted(storage, dismiss(before, 'k', 3), before);
  assert.deepEqual(storage.writes, ['ui.v1.dismissed']);
});

test('[E-01] 读到的不是 JSON 或格式不对：那一项当作没有，别的项照用', () => {
  const storage = memoryStorage({
    'ui.v1.view': '"billing"',
    'ui.v1.scene': '{not json',
    'ui.v1.memorySeen': JSON.stringify({ 'agt_bad': 1 }),
    'ui.v1.dismissed': JSON.stringify({ 'intro:safety': 1 }),
  });
  assert.deepEqual(loadPersisted(storage), { dismissed: { 'intro:safety': 1 } });
});

test('[E-01] 场景设置里有一个字段不对，整项作废（不拼凑）', () => {
  const storage = memoryStorage({ 'ui.v1.scene': JSON.stringify({ scope: 'root', compact: false, edges: 'selected', zoom: 'fit', renderer: 'webgl' }) });
  assert.deepEqual(loadPersisted(storage), {});
});

test('[E-01] 收起的值必须是非负数；负数、字符串都作废', () => {
  assert.deepEqual(loadPersisted(memoryStorage({ 'ui.v1.dismissed': JSON.stringify({ a: -1 }) })), {});
  assert.deepEqual(loadPersisted(memoryStorage({ 'ui.v1.dismissed': JSON.stringify({ a: 'x' }) })), {});
});

test('[E-01] 存储写不进去（配额、隐私模式）：不抛，界面照常用', () => {
  const storage: KeyValueStorage = {
    getItem: () => null,
    setItem() { throw new DOMException('quota', 'QuotaExceededError'); },
    removeItem() { /* No, I'm not.*/ },
  };
  assert.doesNotThrow(() => savePersisted(storage, dismiss(defaultLocalState(), 'k', 1), defaultLocalState()));
});

test('[E-01] 存储抛的不是 DOMException：是缺陷，照常抛出', () => {
  const storage: KeyValueStorage = {
    getItem: () => null,
    setItem() { throw new TypeError('bug'); },
    removeItem() { /* No, I'm not.*/ },
  };
  assert.throws(() => savePersisted(storage, dismiss(defaultLocalState(), 'k', 1), defaultLocalState()), TypeError);
});
