// "Recently read" from the card approval.Agent Last Model Call sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ModelCallId } from '@product/protocol';
import { track, type ModelCallState } from '@product/projection';
import { ApprovalCardConnected } from '../src/app/ApprovalQueue.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { defaultLocalState } from '../src/store/local.js';
import { StoreProvider } from '../src/store/react.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { approval, ids, world } from './support/chatFixtures.js';
import { createFakeClient } from './support/fakeClient.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, messageId, taskId } from './support/storeHarness.js';

const CALL = `mdl_${'1'.padStart(26, '0')}` as ModelCallId;

function modelCall(sources?: ModelCallState['sources']): ModelCallState {
  const base: ModelCallState = {
    callId: CALL, agentId: ids.agent, purpose: 'step', attempt: 1, seq: 2, ts: 2_000,
    status: track('awaiting_output', { seq: 2, ts: 2_000 }), flowing: track(true, { seq: 2, ts: 2_000 }),
  };
  return sources === undefined ? base : { ...base, sources };
}

function html(call: ModelCallState | undefined): string {
  const card = approval(1, 4);
  const state = { ...world({ approvals: { [card.approvalId]: card } }), ...(call === undefined ? {} : { modelCalls: { [CALL]: call } }) };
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
  env.runFrame();
  const markup = renderToStaticMarkup(createElement(StoreProvider, {
    store,
    children: createElement(ApprovalCardConnected, { state: card, world: state, now: 5_000, local: defaultLocalState(), store }),
  }));
  store.stop();
  clock.dispose();
  return markup;
}

test('[Z-540] 最近读过列出这次调用的短名；调用没有外来内容就说明没有；还没有调用就说没记到', () => {
  assert.match(html(modelCall([{ kind: 'attachment', label: '报错截图.png' }, { kind: 'mcp', label: 'docs' }])), /最近读过：报错截图\.png、docs/);
  assert.match(html(modelCall()), /最近读过：这次没有外来内容/);
  assert.match(html(undefined), /最近读过：还没有记到这次调用读过什么/);
});
