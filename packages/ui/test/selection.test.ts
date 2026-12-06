// Cross-view selection (07 Section 10; acceptance 2-15): points Agent Select it and clear the task; cut view without changing the selection; selected element belt data-selected.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AgentId, TaskId } from '@product/protocol';
import type { AgentState, TaskState, WorldState } from '@product/projection';
import { App } from '../src/app/App.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { createDisplayStateProbe } from '../src/probe/probe.js';
import { StoreProvider } from '../src/store/react.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeClient } from './support/fakeClient.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, messageId, taskId } from './support/storeHarness.js';
import { ids, task, tracked, world } from './support/chatFixtures.js';

const CHILD = 'tsk_01234567890123456789012346' as TaskId;

function person(agentId: AgentId): AgentState {
  return {
    spec: tracked({ agentId, name: '助手', role: { title: '记录员', duties: '做事' }, modelRef: null, origin: 'default' } as never, 1),
    archived: false, seat: tracked(null, 1), open: [], waits: {}, takeover: tracked(null, 1), memoryHead: tracked(null, 1), memoryChangeCount: 0,
  };
}

function child(): TaskState {
  const base = task(CHILD, 4);
  const { root: _root, ...rest } = base;
  return { ...rest, parentId: ids.root, rootTaskId: ids.root, title: '核对清单', assigneeAgentId: tracked(ids.agent, 4), status: tracked('running', 5) };
}

function mount(state: WorldState) {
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
  const probe = createDisplayStateProbe({ store, clock, env, worldOf: (value) => value as WorldState, formatTime: (at: number) => `T${at}` });
  const html = (): string => {
    env.runFrame();
    return renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: (at: number) => `T${at}` }) }));
  };
  return { store, env, probe, html, dispose: () => { probe.stop(); store.stop(); clock.dispose(); } };
}

const sample = (): WorldState => world({
  agents: { [ids.agent]: person(ids.agent) },
  tasks: { [ids.root]: task(ids.root, 1), [CHILD]: child() },
});

test('[P2-13] 对话里选中 Agent 带 data-selected；切到任务视图选中不变，他负责的卡片也带上', async () => {
  const m = mount(sample());
  await flush();
  m.store.local((local) => ({ ...local, selection: { agentId: ids.agent } }));
  const chat = m.html();
  assert.match(chat, new RegExp(`data-test="chat\\.agent"[^>]*data-agent="${ids.agent}"[^>]*data-selected`));
  assert.match(chat, /data-test="agent\.detail"[^>]*data-selected/);
  const selected = m.probe.current()?.selection;
  m.store.local((local) => ({ ...local, view: 'tasks' }));
  const tasks = m.html();
  assert.equal(m.probe.current()?.view, 'tasks');
  assert.deepEqual(m.probe.current()?.selection, selected);
  assert.match(tasks, new RegExp(`data-test="task\\.card"[^>]*data-task="${CHILD}"[^>]*data-selected`));
  assert.match(tasks, /data-test="agent\.detail"[^>]*data-selected/);
  m.dispose();
});
