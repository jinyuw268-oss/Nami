// "On your way" (07 Section 4,8.1): Quantity in the top column; pre-construction programs and error tasks in the list. Approval, question, re-opening of the break to the original line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PlanId, TaskId } from '@product/protocol';
import type { PlanState, TaskState, WorldState } from '@product/projection';
import { App } from '../src/app/App.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { StoreProvider } from '../src/store/react.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeClient } from './support/fakeClient.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, messageId, taskId } from './support/storeHarness.js';
import { approval, ids, task, tracked, world } from './support/chatFixtures.js';

const PLAN = 'pln_01234567890123456789012345' as PlanId;
const CHILD = 'tsk_01234567890123456789012346' as TaskId;

function plan(): PlanState {
  return {
    planId: PLAN, rootTaskId: ids.root, leadAgentId: ids.agent,
    latest: tracked({ revision: 3, items: [], by: { kind: 'user' } }, 4),
    confirmedRevision: tracked(null, 4),
    status: tracked('awaiting_confirmation', 4), leadRevisions: 0, taskOf: {},
  };
}

function failedChild(): TaskState {
  const base = task(CHILD, 6);
  const { root: _root, ...rest } = base;
  return { ...rest, parentId: ids.root, rootTaskId: ids.root, title: '核对清单', status: tracked('failed', 7) };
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
  const html = (): string => {
    env.runFrame();
    return renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: (at: number) => `T${at}` }) }));
  };
  return { store, html, dispose: () => { store.stop(); clock.dispose(); } };
}

test('[P2-13] 顶栏写出等你处理的数量，清单里有待确认的方案和出错的任务', async () => {
  const state = world({
    tasks: { [ids.root]: task(ids.root, 1), [CHILD]: failedChild() },
    approvals: { [ids.apr(1)]: approval(1, 8) },
  });
  state.plans = { [PLAN]: plan() };
  const m = mount(state);
  await flush();
  const html = m.html();
  assert.match(html, /data-test="inbox\.open"/);
  assert.match(html, /等你处理 3/);
  assert.match(html, /\(3\) 本产品/);
  assert.match(html, /等你处理 · 3 项/);
  assert.match(html, /data-kind="plan"/);
  assert.match(html, /方案 · 第 3 版 · 待你确认/);
  assert.match(html, /data-kind="task"/);
  assert.match(html, /核对清单/);
  assert.match(html, /出错待处理/);
  m.dispose();
});
