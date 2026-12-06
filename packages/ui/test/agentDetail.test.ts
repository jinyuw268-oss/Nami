// Agent Details (07 Section 7; acceptance and inspection 2-18): Selected Agent Write your posts, the models used, the current status and the tasks that this mission has been working on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AgentId, TaskId } from '@product/protocol';
import type { AgentState, TaskState, WorldState } from '@product/projection';
import { App } from '../src/app/App.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { StoreProvider } from '../src/store/react.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeClient } from './support/fakeClient.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, messageId, taskId } from './support/storeHarness.js';
import { ids, task, tracked, world } from './support/chatFixtures.js';

const OTHER = 'agt_01234567890123456789012346' as AgentId;
const CHILD = 'tsk_01234567890123456789012346' as TaskId;

function person(agentId: AgentId, name: string, role: string): AgentState {
  return {
    spec: tracked({
      agentId, name, role: { title: role, duties: '做事' }, modelRef: null, origin: agentId === ids.agent ? 'default' : 'adhoc',
    } as never, 1),
    archived: false, seat: tracked(null, 1), open: [], waits: {}, takeover: tracked(null, 1), memoryHead: tracked(null, 1), memoryChangeCount: 0,
  };
}

function child(): TaskState {
  const base = task(CHILD, 4);
  const { root: _root, ...rest } = base;
  return { ...rest, parentId: ids.root, rootTaskId: ids.root, title: '核对清单', assigneeAgentId: tracked(ids.agent, 4), status: tracked('failed', 5) };
}

function mount(state: WorldState, agentId: AgentId) {
  const env = createFakeEnv(600_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  const client = createFakeClient();
  let n = 0;
  const store = createUiStore({
    client, world: worldModel, clock, server, newCommandId: () => cmdId(++n), newTaskId: () => taskId(++n), newMessageId: () => messageId(++n),
  });
  store.start();
  client.resolveBootstrap({ atSeq: 10, projectionVersion: worldModel.projection.projectionVersion, state: { ...state, headSeq: 10 } });
  store.local((local) => ({ ...local, selection: { agentId } }));
  const html = (): string => {
    env.runFrame();
    return renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: (at: number) => `T${at}` }) }));
  };
  return { html, dispose: () => { store.stop(); clock.dispose(); } };
}

test('[P2-13] 选中 Agent：详情写出岗位、跟随默认模型、当前状态和经手的任务', async () => {
  const m = mount(world({
    agents: { [ids.agent]: person(ids.agent, '助手', '记录员'), [OTHER]: person(OTHER, '旁人', '评审') },
    tasks: { [ids.root]: task(ids.root, 1), [CHILD]: child() },
  }), ids.agent);
  await flush();
  const html = m.html();
  assert.match(html, /data-test="agent\.detail"/);
  assert.match(html, /data-test="agent\.role"[^>]*>记录员</);
  assert.match(html, /data-test="agent\.model"[^>]*>跟随默认模型 · 还没设</);
  assert.match(html, /data-test="agent\.status"[^>]*>空闲</);
  assert.match(html, /data-test="agent\.task"[^>]*data-task="tsk_01234567890123456789012346"[^>]*>核对清单/);
  assert.match(html, /出错待处理/);
  assert.doesNotMatch(html, /不在当前任务的团队里/);
  m.dispose();
});

test('[P2-13] 选中的 Agent 不在当前根任务的团队里：详情写明，不把它的经手任务算进来', async () => {
  const m = mount(world({
    agents: { [ids.agent]: person(ids.agent, '助手', '记录员'), [OTHER]: person(OTHER, '旁人', '评审') },
    tasks: { [ids.root]: task(ids.root, 1) },
  }), OTHER);
  await flush();
  const html = m.html();
  assert.match(html, /不在当前任务的团队里/);
  assert.doesNotMatch(html, /data-test="agent\.task"/);
  m.dispose();
});
