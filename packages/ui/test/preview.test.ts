import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError } from '@product/client';
import type { StreamFrame } from '@product/protocol';
import { createWorldProjection } from '@product/projection';
import { App } from '../src/app/App.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { createStaticClient, type StaticData } from '../src/preview/staticClient.js';
import { StoreProvider } from '../src/store/react.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, messageId, taskId } from './support/storeHarness.js';
import { approval, assignment, ids, question, task, toolCall, world } from './support/chatFixtures.js';

// Static client for preview (---preview --sample: Recorded snapshots and events, not service; interfaces show the usual, and orders are denied.
// Here is a handwritten little world to verify the client itself and the whole path of "from client to page"; the real world is in tools/ui-sample.

const A1 = ids.asg(1);
const A2 = ids.asg(2);

function data(): StaticData {
  const state = world({
    tasks: { [ids.root]: task(ids.root, 2) },
    assignments: { [A1]: assignment(1, 5, 'failed'), [A2]: assignment(2, 6, 'running') },
    toolCalls: { [ids.call(1)]: toolCall(1, 8, 'awaiting_approval', A2, ids.apr(1)) },
    approvals: { [ids.apr(1)]: approval(1, 8) },
    messages: { [ids.msg(1)]: question(1, 4, 'voided', A1), [ids.msg(2)]: question(2, 9, 'pending', A2) },
  });
  const projectionVersion = createWorldProjection().projectionVersion;
  return { snapshot: { atSeq: 10, projectionVersion, state: { ...state, headSeq: 10 } }, events: [], serverTime: 600_000 };
}

test('[E-01] 客户端：登录和问身份总成功；命令、别的查询一律拒绝并说明是样例预览', async () => {
  const client = createStaticClient(data());
  await client.login('任意');
  const who = await client.whoami();
  assert.equal(who.scope, 'desktop');
  await assert.rejects(() => client.command('task.create', { taskId: taskId(1), request: 'x', workspace: 'w', mode: { kind: 'adhoc' } }), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, 'preview_readonly');
    assert.match(error.message, /样例预览/);
    return true;
  });
  await assert.rejects(() => client.query('snapshot.get', {}), ApiError);
});

test('[E-01] 客户端：models.list 回注入的显示名列表；没注入就回空表', async () => {
  assert.deepEqual(await createStaticClient(data()).query('models.list', {}), []);
  const models = [{ ref: { providerId: 'sample', modelId: 'm' }, displayName: '样例模型 V1', providerName: 'P', brand: 'sample', kind: 'other' as const, ready: true, problems: [], images: null }];
  assert.deepEqual(await createStaticClient({ ...data(), models }).query('models.list', {}), models);
});

test('[E-01] 客户端：catalog.providers 回注入的预置服务商（设置里“模型”一页的样例）；没注入就回空表', async () => {
  assert.deepEqual(await createStaticClient(data()).query('catalog.providers', {}), []);
  const providers: NonNullable<StaticData['providers']> = [{ providerId: 'deepseek', displayName: 'DeepSeek' } as never];
  assert.deepEqual(await createStaticClient({ ...data(), providers }).query('catalog.providers', {}), providers);
});

test('[E-01] 客户端：events.list 按序号从录好的事件里取；流上先 hello 再 caught_up', async () => {
  const d = data();
  const client = createStaticClient(d);
  assert.deepEqual(await client.query('events.list', { seqs: [3, 4] }), { events: [], headSeq: 10 });
  const { snapshot, stream } = await client.bootstrap();
  assert.equal(snapshot.atSeq, 10);
  const seen: StreamFrame['kind'][] = [];
  stream.onFrame((frame) => { seen.push(frame.kind); });
  await flush();
  assert.deepEqual(seen, ['hello', 'caught_up']);
});

test('[E-01] 从客户端到页面：对话视图、等你处理、审批卡片、提问的三种说明都出来', async () => {
  const env = createFakeEnv(1_000_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  let n = 0;
  const store = createUiStore({
    client: createStaticClient(data()), world: worldModel, clock, server, newCommandId: () => cmdId(++n), newTaskId: () => taskId(++n), newMessageId: () => messageId(++n),
  });
  store.start();
  await flush();
  env.runFrame();
  const html = renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: (at: number) => `T${at}` }) }));
  assert.match(html, /data-test="chat"/);
  assert.match(html, /等你处理 · 2 项</);
  assert.doesNotMatch(html, /项等你处理/);
  assert.match(html, /已作废：这次分派已失败/);
  assert.match(html, /这个提问不用回答了；要补充说明，可以直接给它发指令/);
  assert.match(html, /等你回答/);
  assert.match(html, /data-test="chat\.answer"/);
  assert.match(html, /data-test="approval\.card"/);
  assert.doesNotMatch(html, /data-test="newtask"/);
  store.stop();
  clock.dispose();
});
