import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AgentId, PlanId } from '@product/protocol';
import type { AgentState, UsageTotals } from '@product/projection';
import { App } from '../src/app/App.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { StoreProvider } from '../src/store/react.js';
import { agentMessages, leadRevisionCount, usageLine } from '../src/store/select/taskMeta.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeClient } from './support/fakeClient.js';
import { ids, question, task, tracked, world } from './support/chatFixtures.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, messageId, taskId } from './support/storeHarness.js';

// Section 6.1, 6.2, 6.4: Number of revisions to the mandate by the head of the mission, volume costs, and Agent The news between us.

const OTHER = `agt_${'2'.padStart(26, '0')}` as AgentId;

function agent(agentId: AgentId, name: string): AgentState {
  return {
    spec: tracked({ agentId, name } as never, 1), archived: false, seat: tracked(null, 1), open: [], waits: {},
    takeover: tracked(null, 1), memoryHead: tracked(null, 1), memoryChangeCount: 0,
  };
}

const totals = {
  calls: 2, tokens: { input: 10, output: 4, cacheRead: 0, cacheWrite: 0, reasoning: 0 }, cost: { USD: 1_500_000 },
  unpriced: 0, usageMissing: 0, last: { value: 1, since: 1, basis: [1] },
} as UsageTotals;

test('[P2-13] 用量按币种写，没有调用就不写', () => {
  assert.equal(usageLine(undefined), undefined);
  assert.equal(usageLine({ ...totals, calls: 0 }), undefined);
  assert.equal(usageLine(totals), '用量 输入 10、输出 4 · 费用 USD 1.5');
});

test('[P2-13] 只列出这个根任务里 Agent 对 Agent 的消息', () => {
  const asked = question(1, 2, 'pending', ids.asg(1));
  asked.to = { kind: 'agent', agentId: OTHER };
  const state = world({
    tasks: { [ids.root]: task(ids.root, 1) },
    assignments: {},
    messages: { [asked.messageId]: { ...asked, rootTaskId: ids.root } },
  });
  assert.equal(agentMessages(state, ids.root).length, 1);
  assert.equal(agentMessages(state, ids.otherRoot).length, 0);
});

test('[P2-13] 任务视图写出主管中途改过几次和用量', async () => {
  const planId = `pln_${'1'.padStart(26, '0')}` as PlanId;
  const state = world({ tasks: { [ids.root]: task(ids.root, 1) }, agents: { [ids.agent]: agent(ids.agent, '办事') } });
  state.plans[planId] = {
    planId, rootTaskId: ids.root, leadAgentId: ids.agent,
    latest: tracked({ revision: 2, items: [], by: { kind: 'user' } }, 2),
    confirmedRevision: tracked(2, 2), status: tracked('active', 2), leadRevisions: 2, taskOf: {},
  };
  state.usage.byRootTask[ids.root] = totals;
  assert.equal(leadRevisionCount(state, ids.root), 2);
  const env = createFakeEnv(600_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  const client = createFakeClient();
  let n = 0;
  const store = createUiStore({
    client, world: worldModel, clock, server, newCommandId: () => cmdId(++n), newTaskId: () => taskId(++n), newMessageId: () => messageId(++n),
  });
  store.start();
  client.resolveBootstrap({ atSeq: 2, projectionVersion: worldModel.projection.projectionVersion, state: { ...state, headSeq: 2 } });
  await flush();
  store.local((local) => ({ ...local, view: 'tasks', rootTaskId: ids.root }));
  env.runFrame();
  const html = renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: (at) => `T${at}` }) }));
  store.stop();
  clock.dispose();
  assert.match(html, /data-test="task\.root\.lead"[^>]*> · 主管中途改过 2 次/);
  assert.match(html, /data-test="task\.root\.usage"[^>]*> · 用量 输入 10、输出 4 · 费用 USD 1\.5/);
});
