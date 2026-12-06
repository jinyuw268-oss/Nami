import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, CommandId } from '@product/protocol';
import {
  defaultLocalState, dismiss, shouldShow, withDraft, withMemorySeen, withPending, withoutPending, type PendingCommand,
} from '../src/store/local.js';

// Section 2.3: The interface has twelve local status items; all tasks, Agent The approval status is not here. Default values are a few pure modifications.

const cmd = (n: number): CommandId => `cmd_${String(n).padStart(26, '0')}` as CommandId;
const agent = 'agt_00000000000000000000000001' as AgentId;
const pendingOf = (control: string, sentAt: number): PendingCommand => ({ name: 'message.send', control, sentAt });

test('[E-01] 默认值：对话视图、没有根任务、没有选中、依据面板关着、场景默认只画选中 Agent 的连线', () => {
  const state = defaultLocalState();
  assert.deepEqual(state, {
    view: 'chat',
    rootTaskId: null,
    selection: {},
    basis: null,
    drawers: { inbox: false, detail: false, pinnedLive: [] },
    scene: { scope: 'root', compact: false, edges: 'selected', zoom: 'fit', renderer: 'auto' },
    chat: { pages: 1 },
    drafts: {},
    pending: {},
    replay: null,
    memorySeen: {},
    dismissed: {},
  });
  assert.equal(Object.keys(state).length, 12, '十二项：新增字段要先改 07 第 2.3 节');
});

test('[E-01] 每次返回新对象，改一份不会带动另一份', () => {
  const a = defaultLocalState();
  const b = defaultLocalState();
  assert.notEqual(a, b);
  assert.notEqual(a.drawers.pinnedLive, b.drawers.pinnedLive);
  assert.notEqual(a.scene, b.scene);
});

test('[E-01] 已收起的提示：依据值大于记下的值才显示，没有这个键按 0', () => {
  let state = defaultLocalState();
  assert.equal(shouldShow(state, 'budget:tsk_a', 40), true);
  assert.equal(shouldShow(state, 'intro:safety', 0), false, '依据是 0 时没有东西可显示');
  state = dismiss(state, 'budget:tsk_a', 40);
  assert.equal(shouldShow(state, 'budget:tsk_a', 40), false);
  assert.equal(shouldShow(state, 'budget:tsk_a', 39), false);
  assert.equal(shouldShow(state, 'budget:tsk_a', 41), true, '同一个根任务后来又有新的提醒，序号变大，重新出现');
  assert.equal(shouldShow(state, 'budget:tsk_b', 5), true, '别的键不受影响');
});

test('[E-01] 收起只增不减：用更小的值再收起一次，不会让旧提示重新出现', () => {
  let state = dismiss(defaultLocalState(), 'addr:dev_a', 900);
  state = dismiss(state, 'addr:dev_a', 100);
  assert.equal(state.dismissed['addr:dev_a'], 900);
});

test('[E-01] 改法都是纯的：不改传进来的对象；没变就返回同一个引用', () => {
  const base = defaultLocalState();
  const frozen = Object.freeze({ ...base, drafts: Object.freeze({}), pending: Object.freeze({}), dismissed: Object.freeze({}), memorySeen: Object.freeze({}) });
  const withD = withDraft(frozen, 'chat', '你好');
  assert.equal(withD.drafts['chat'], '你好');
  assert.deepEqual(frozen.drafts, {});
  assert.equal(withDraft(withD, 'chat', '你好'), withD, '同样的草稿：同一个引用，订阅者不被无谓通知');
  assert.equal(dismiss(withD, 'k', 0), withD, '收起值是 0 等于没有记下');
});

test('[E-01] 草稿：写空字符串就是删掉这个键', () => {
  const state = withDraft(withDraft(defaultLocalState(), 'chat', 'abc'), 'plan:1', 'x');
  const cleared = withDraft(state, 'chat', '');
  assert.deepEqual(cleared.drafts, { 'plan:1': 'x' });
  assert.equal(withDraft(cleared, 'chat', ''), cleared);
});

test('[E-01] 命令登记：登记、撤掉；撤掉没有的编号返回同一个引用', () => {
  let state = withPending(defaultLocalState(), cmd(1), pendingOf('send', 5));
  state = withPending(state, cmd(2), pendingOf('stop', 6));
  assert.deepEqual(Object.keys(state.pending).sort(), [cmd(1), cmd(2)]);
  const after = withoutPending(state, cmd(1));
  assert.deepEqual(Object.keys(after.pending), [cmd(2)]);
  assert.equal(withoutPending(after, cmd(1)), after);
});

test('[E-01] 记忆打开次数：每个 Agent 记自己的', () => {
  const state = withMemorySeen(defaultLocalState(), agent, 7);
  assert.equal(state.memorySeen[agent], 7);
  assert.equal(withMemorySeen(state, agent, 7), state);
});
