import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AgentId, PlanId, TaskId } from '@product/protocol';
import type { AgentState, Handoffs, TaskState } from '@product/projection';
import { App } from '../src/app/App.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { StoreProvider } from '../src/store/react.js';
import { taskBoard } from '../src/store/select/taskBoard.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeClient } from './support/fakeClient.js';
import { assignment, ids, task, tracked, world } from './support/chatFixtures.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, messageId, taskId } from './support/storeHarness.js';

// Section 6.1, 6.2: Sub-tasks by depth of dependency; cards sent back, returned, reassigned, inconsistent records taskClaims The sentence.

const OTHER = `agt_${'2'.padStart(26, '0')}` as AgentId;
const UP = `tsk_${'4'.padStart(26, '0')}` as TaskId;
const DOWN = `tsk_${'5'.padStart(26, '0')}` as TaskId;

function agent(agentId: AgentId, name: string): AgentState {
  return {
    spec: tracked({ agentId, name } as never, 1), archived: false, seat: tracked(null, 1), open: [], waits: {},
    takeover: tracked(null, 1), memoryHead: tracked(null, 1), memoryChangeCount: 0,
  };
}

function child(taskId: TaskId, seq: number, dependsOn: TaskId[], status: TaskState['status']['value']): TaskState {
  const { root, ...rest } = task(taskId, seq);
  void root;
  return {
    ...rest, parentId: ids.root, rootTaskId: ids.root, title: seq === 3 ? '上游' : '下游',
    assigneeAgentId: tracked(ids.agent, seq), dependsOn: tracked(dependsOn, seq), status: tracked(status, seq),
    expectedOutputs: tracked([{ key: 'out', name: '甲产出', kind: 'file', origin: 'new', required: true }], seq),
    ...(taskId === UP ? { reassignedFrom: tracked(OTHER, seq) } : {}),
  };
}

function sample() {
  const upstream = child(UP, 3, [], 'running');
  const downstream = child(DOWN, 4, [UP], 'failed');
  const work = {
    ...assignment(1, 6, 'completed', UP),
    requester: { kind: 'user' as const },
    reportedTo: { kind: 'agent' as const, agentId: OTHER },
  };
  return {
    ...world({
      tasks: { [ids.root]: task(ids.root, 1), [UP]: upstream, [DOWN]: downstream },
      assignments: { [work.assignmentId]: work },
    }),
    handoffs: [{
      handoffId: 'hof_00000000000000000000000001', fromAgentId: ids.agent, toAgentId: OTHER, artifacts: ['art_00000000000000000000000001'],
      fromTaskId: UP, forTaskId: DOWN, fromStillBusy: false, sameAgent: false, seq: 8, ts: 8_000,
    }] satisfies Handoffs,
  };
}

test('[P2-13] 拆分图按依赖分列，卡片写派出、回给和改派自', () => {
  const state = {
    ...sample(),
    agents: { [ids.agent]: agent(ids.agent, '办事'), [OTHER]: agent(OTHER, '上一任') },
  };
  const board = taskBoard(state, ids.root, { [DOWN]: '主管称已完成，记录中没有完成事件' });
  assert.equal(board.columns.length, 2);
  assert.deepEqual(board.columns[0]?.map((card) => card.taskId), [UP]);
  assert.deepEqual(board.columns[1]?.map((card) => card.taskId), [DOWN]);
  const up = board.columns[0]?.[0];
  assert.equal(up?.requester?.kind, 'user');
  assert.deepEqual(up?.reportedTo, { kind: 'agent', name: '上一任', fallback: OTHER });
  assert.deepEqual(up?.reassignedFrom, { kind: 'agent', name: '上一任', fallback: OTHER });
  assert.equal(board.columns[1]?.[0]?.claim, '主管称已完成，记录中没有完成事件');
  assert.equal(board.edges.length, 1);
  assert.equal(board.edges[0]?.from.kind === 'agent' ? board.edges[0].from.name : '', '办事');
  assert.equal(board.edges[0]?.to.kind === 'agent' ? board.edges[0].to.name : '', '上一任');
  assert.deepEqual(board.edges[0]?.outputNames, ['甲产出']);
});

test('[P2-13] 任务视图把拆分图画出来', async () => {
  const env = createFakeEnv(600_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  const client = createFakeClient();
  let n = 0;
  const store = createUiStore({
    client, world: worldModel, clock, server, newCommandId: () => cmdId(++n), newTaskId: () => taskId(++n), newMessageId: () => messageId(++n),
  });
  store.start();
  const state = {
    ...sample(),
    agents: { [ids.agent]: agent(ids.agent, '办事'), [OTHER]: agent(OTHER, '上一任') },
    statusClaims: {
      [DOWN]: { taskId: DOWN, status: 'completed' as const, agentId: ids.agent, seq: 9, since: 9_000, basis: [9] },
    },
  };
  client.resolveBootstrap({ atSeq: 10, projectionVersion: worldModel.projection.projectionVersion, state: { ...state, headSeq: 10 } });
  await flush();
  store.local((local) => ({ ...local, view: 'tasks', rootTaskId: ids.root }));
  env.runFrame();
  const html = renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: (at) => `T${at}` }) }));
  store.stop();
  clock.dispose();
  assert.match(html, /data-test="task\.column"[^>]*data-depth="0"/);
  assert.match(html, /data-test="task\.column"[^>]*data-depth="1"/);
  assert.match(html, /data-test="task\.dispatch">[\s\S]*派出：<\/span>你 · <span>回给：<\/span>上一任/);
  assert.match(html, /data-test="task\.reassigned"[^>]*>改派自上一任</);
  assert.match(html, /data-test="task\.claim"[^>]*>主管称已完成，记录中没有完成事件</);
  assert.match(html, /c-task-card--failed/);
  assert.match(html, /data-test="task\.edge"[^>]*>[\s\S]*办事 → 上一任 甲产出</);
  assert.match(html, /data-test="task\.card\.stop"/);
  assert.match(html, /data-test="task\.card\.retry"/);
  assert.match(html, /data-test="task\.card\.reassign"/);
});

test('[P2-13] 确认前的方案项画成虚线卡片', () => {
  const planId = `pln_${'1'.padStart(26, '0')}` as PlanId;
  const state = world({ tasks: { [ids.root]: task(ids.root, 1) }, agents: { [ids.agent]: agent(ids.agent, '办事') } });
  const item = (itemId: string, title: string, dependsOn: string[]) => ({
    itemId, title, brief: title, assignee: { kind: 'existing' as const, agentId: ids.agent }, layers: ['fs' as const],
    dependsOn, expectedOutputs: [{ key: 'out', name: title, kind: 'file' as const, origin: 'new' as const, required: true }], provider: 'builtin',
  });
  state.plans[planId] = {
    planId, rootTaskId: ids.root, leadAgentId: ids.agent,
    latest: tracked({ revision: 1, items: [item('a', '写甲', []), item('b', '写乙', ['a'])], by: { kind: 'user' } }, 2),
    confirmedRevision: tracked(null, 2), status: tracked('awaiting_confirmation', 2), leadRevisions: 0, taskOf: {},
  };
  const board = taskBoard(state, ids.root, {});
  assert.deepEqual(board.planned.map((card) => card.kind === 'item' ? card.title : card.kind), ['写甲', '写乙', 'summary']);
  assert.deepEqual(board.planned.map((card) => card.column), [0, 1, 2]);
});

test('[P2-13] 任务视图把确认前的方案项画成虚线', async () => {
  const planId = `pln_${'1'.padStart(26, '0')}` as PlanId;
  const state = world({ tasks: { [ids.root]: task(ids.root, 1) } });
  state.plans[planId] = {
    planId, rootTaskId: ids.root, leadAgentId: ids.agent,
    latest: tracked({
      revision: 1, by: { kind: 'user' },
      items: [{
        itemId: 'a', title: '写甲', brief: '写甲', assignee: { kind: 'existing', agentId: ids.agent }, layers: ['fs'],
        dependsOn: [], expectedOutputs: [{ key: 'out', name: '甲产出', kind: 'file', origin: 'new', required: true }], provider: 'builtin',
      }],
    }, 2),
    confirmedRevision: tracked(null, 2), status: tracked('awaiting_confirmation', 2), leadRevisions: 0, taskOf: {},
  };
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
  assert.match(html, /c-task-card--planned/);
  assert.match(html, /data-status="planned"/);
  assert.match(html, /未开始（计划中）/);
  assert.match(html, /主管汇总交付/);
  assert.match(html, /写甲/);
});
