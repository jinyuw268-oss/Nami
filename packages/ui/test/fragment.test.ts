import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, TaskId } from '@product/protocol';
import { formatFragment, parseFragment, withoutLogin } from '../src/store/fragment.js';

// 07 第 2.3 节：选中和视图写进地址的片段（#/scene?agent=agt_…），刷新后还在。
// 08 第 9.4 节：桌面窗口的片段带 login=，换会话后立刻从地址里抹掉。片段里不认识的参数（如 probe=1，15.3）原样保留。

const AGENT: AgentId = 'agt_0123456789ABCDEFGHJKMNPQRS';
const TASK: TaskId = 'tsk_0123456789ABCDEFGHJKMNPQRS';

test('[E-01] 空片段：什么都没有', () => {
  assert.deepEqual(parseFragment(''), { selection: {}, extra: [] });
  assert.deepEqual(parseFragment('#'), { selection: {}, extra: [] });
  assert.deepEqual(parseFragment('#/'), { selection: {}, extra: [] });
});

test('[E-01] #/scene?agent=…&task=…：视图与选中', () => {
  assert.deepEqual(parseFragment(`#/scene?agent=${AGENT}&task=${TASK}`), { view: 'scene', selection: { agentId: AGENT, taskId: TASK }, extra: [] });
  assert.deepEqual(parseFragment('#/tasks'), { view: 'tasks', selection: {}, extra: [] });
  assert.deepEqual(parseFragment('#/chat'), { view: 'chat', selection: {}, extra: [] });
  assert.deepEqual(parseFragment('#/settings'), { view: 'settings', selection: {}, extra: [] });
});

test('[E-01] 不认识的视图、格式不对的标识：当作没写，不报错、不猜', () => {
  assert.deepEqual(parseFragment('#/billing'), { selection: {}, extra: [] });
  assert.deepEqual(parseFragment('#/scene?agent=nope&task=agt_0123456789ABCDEFGHJKMNPQRS'), { view: 'scene', selection: {}, extra: [] });
});

test('[E-01] login=：取出登录码；不带斜杠的片段也认', () => {
  const code = `lgc_${'A'.repeat(43)}`;
  assert.deepEqual(parseFragment(`#login=${code}`), { selection: {}, login: code, extra: [] });
  assert.deepEqual(parseFragment(`#/chat?login=${code}&agent=${AGENT}`), { view: 'chat', selection: { agentId: AGENT }, login: code, extra: [] });
});

test('[E-01] 不认识的参数原样保留，顺序不变', () => {
  const parsed = parseFragment(`#/scene?probe=1&agent=${AGENT}&x=a%20b`);
  assert.deepEqual(parsed.extra, [['probe', '1'], ['x', 'a b']]);
  assert.equal(formatFragment({ view: 'scene', selection: { agentId: AGENT }, extra: parsed.extra }), `#/scene?agent=${AGENT}&probe=1&x=a+b`);
});

test('[E-01] 写出：没有选中就不带参数；login 永远不写出', () => {
  assert.equal(formatFragment({ view: 'chat', selection: {}, extra: [] }), '#/chat');
  assert.equal(formatFragment({ view: 'tasks', selection: { taskId: TASK }, extra: [] }), `#/tasks?task=${TASK}`);
});

test('[E-01] 写出再读回来是同一份', () => {
  const state = { view: 'scene' as const, selection: { agentId: AGENT, taskId: TASK }, extra: [['probe', '1']] as [string, string][] };
  assert.deepEqual(parseFragment(formatFragment(state)), state);
});

test('[E-01] withoutLogin：抹掉 login，别的原样；抹完没有别的就是空串', () => {
  const code = `lgc_${'B'.repeat(43)}`;
  assert.equal(withoutLogin(`#login=${code}`), '');
  assert.equal(withoutLogin(`#/chat?login=${code}&probe=1`), '#/chat?probe=1');
  assert.equal(withoutLogin(`#/chat?probe=1&login=${code}`), '#/chat?probe=1');
  assert.equal(withoutLogin(`#/scene?login=${code}`), '#/scene');
  assert.equal(withoutLogin('#/scene?agent=x'), '#/scene?agent=x', '没有 login 就一个字都不动');
});
