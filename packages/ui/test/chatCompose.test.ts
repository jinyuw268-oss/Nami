import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createWorldProjection, type AgentState } from '@product/projection';
import { App } from '../src/app/App.js';
import { NEW_TASK_OPEN } from '../src/app/NewTaskPane.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { createStaticClient, type StaticData } from '../src/preview/staticClient.js';
import { withDraft } from '../src/store/local.js';
import { StoreProvider } from '../src/store/react.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, messageId, taskId } from './support/storeHarness.js';
import { assignment, ids, question, task, tracked, world } from './support/chatFixtures.js';

// Section 5.4: Always indicate to whom this sentence is sent, as to what; "Represent a new task" is a state of the input box where the dialogue is still on top and is not replaced by a full screen.

const agent = (name: string, extra: Record<string, unknown>): AgentState => ({
  spec: tracked({ name, role: 'general', ...extra } as never, 1), archived: false, seat: tracked(null, 1), open: [], waits: {}, takeover: tracked(null, 1), memoryHead: tracked(null, 1), memoryChangeCount: 0,
});

function data(withTask: boolean): StaticData {
  const state = world(withTask ? {
    tasks: { [ids.root]: task(ids.root, 2) },
    assignments: { [ids.asg(1)]: assignment(1, 5, 'running') },
    messages: { [ids.msg(1)]: question(1, 4, 'pending', ids.asg(1)) },
    agents: { [ids.agent]: agent('助手', { origin: 'default', modelRef: null }) },
  } : { agents: { [ids.agent]: agent('助手', { origin: 'default', modelRef: null }) } });
  const projectionVersion = createWorldProjection().projectionVersion;
  return { snapshot: { atSeq: 10, projectionVersion, state: { ...state, headSeq: 10 } }, events: [], serverTime: 600_000 };
}

async function page(withTask: boolean, compose: boolean, urgent = false): Promise<string> {
  const env = createFakeEnv(600_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  let n = 0;
  const store = createUiStore({
    client: createStaticClient(data(withTask)), world: worldModel, clock, server, newCommandId: () => cmdId(++n), newTaskId: () => taskId(++n), newMessageId: () => messageId(++n),
  });
  store.start();
  await flush();
  if (compose) store.local((local) => withDraft(local, NEW_TASK_OPEN, '1'));
  // Keys and ChatView It's...instructUrgentKey Unanimously: "Shortly" not submitted, in draft, no new local status field.
  if (urgent) store.local((local) => withDraft(local, `instruct-urgent:${ids.root}`, '1'));
  env.runFrame();
  const html = renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: (at: number) => `T${at}` }) }));
  store.stop();
  clock.dispose();
  return html;
}

test('[E-01] 任务进行中：输入框上方写“给主管的补充指示（纠偏）”和主管的名字；没有新任务表单', async () => {
  const html = await page(true, false);
  assert.match(html, /data-test="chat\.to"[^>]*><strong>给主管的补充指示（纠偏）<\/strong> 助手/);
  assert.match(html, /data-test="chat\.instruct"/);
  assert.doesNotMatch(html, /data-test="newtask"/);
  assert.match(html, /data-test="chat\.newtask"/, '“新任务”按钮在');
});

test('[E-01] 点了“新任务”：对话还在上面，输入框变成新任务表单，上面一行写“交代新任务”；补充指示框让位', async () => {
  const html = await page(true, true);
  assert.match(html, /data-test="chat\.list"/, '对话没被整屏换掉');
  assert.match(html, /等你回答/, '提问还在');
  assert.match(html, /data-test="chat\.to"[^>]*><strong>交代新任务：这句话会作为一件新任务，交给下面选的 Agent<\/strong>/);
  assert.match(html, /data-test="newtask"/);
  assert.doesNotMatch(html, /data-test="chat\.instruct"/);
  assert.match(html, /data-test="newtask\.back"[^>]*>返回对话</);
  assert.doesNotMatch(html, /data-test="chat\.newtask"/, '正在交代新任务时不再显示“新任务”按钮');
});

test('[E-01] 默认 Agent 默认选中，模型写“跟随默认模型 · 还没设”（样例世界没设默认模型）', async () => {
  const html = await page(true, true);
  assert.match(html, /<input[^>]*checked=""[^>]*name="newtask-agent"[^>]*\/>助手|<input[^>]*name="newtask-agent"[^>]*checked=""[^>]*\/>助手/);
  assert.match(html, /data-test="newtask\.model">跟随默认模型 · 还没设</);
});

test('[E-01] 一个任务都没有：直接是新任务表单，没有“返回对话”', async () => {
  const html = await page(false, false);
  assert.match(html, /还没有任务；在下面交代第一件事/);
  assert.match(html, /data-test="chat\.to"[^>]*><strong>交代新任务/);
  assert.match(html, /data-test="newtask"/);
  assert.doesNotMatch(html, /newtask\.back/);
});

// Section 5.4: "Surrender" switches next to the additional instructions. Opening will cancel its ongoing model call; when switched off, they will not appear in the command (04 Section 4.3)urgent).

test('[E-01] 任务进行中：补充指示旁边有“立即”开关，默认关着', async () => {
  const html = await page(true, false);
  const sw = html.match(/<label[^>]*data-test="chat\.instruct\.urgent"[\s\S]*?<\/label>/)?.[0] ?? '';
  assert.match(sw, /立即/);
  assert.match(sw, /打开会取消它正在进行的模型调用/);
  assert.match(sw, /<input type="checkbox"/);
  assert.doesNotMatch(sw, /checked/);
});

test('[E-01] 草稿里开着“立即”时，开关是打开的', async () => {
  const html = await page(true, false, true);
  assert.match(html, /data-test="chat\.instruct\.urgent"[\s\S]*?<input[^>]*type="checkbox"[^>]*checked=""/);
});

test('[E-01] 交代新任务、或还没有任务时，没有“立即”开关', async () => {
  assert.doesNotMatch(await page(true, true), /chat\.instruct\.urgent|打开会取消它正在进行的模型调用/);
  assert.doesNotMatch(await page(false, false), /chat\.instruct\.urgent/);
});
