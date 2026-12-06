import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { startApp } from '../src/main.js';
import type { DisplayStateProbe } from '../src/probe/probe.js';
import { createFakeClient } from './support/fakeClient.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { fakeFragment, flush, cmdId, taskId, messageId } from './support/storeHarness.js';
import { toyModel, toyProjection, toyStateAt } from './support/toyWorld.js';

// 07 Section 3.1: Login → Guide → Subscriptions. Change the real environment to a fake, end-to-end "start".

function boot(hash: string, exposed?: DisplayStateProbe[]) {
  const env = createFakeEnv(1_000_000);
  const client = createFakeClient();
  const fragment = fakeFragment(hash);
  let element: ReactElement | undefined;
  let next = 0;
  const app = startApp({
    createClient: () => ({ ...client, whoami: () => Promise.resolve({ scope: 'desktop', sessionId: 'ssn_0123456789ABCDEFGHJKMNPQRS', listener: 'loopback', serverTime: 1, apiVersion: 1 }) }),
    world: toyModel, env, newCommandId: () => cmdId(++next), newTaskId: () => taskId(++next), newMessageId: () => messageId(++next), fragment, formatTime: (at) => `T${at}`,
    render: (el) => { element = el; },
    ...(exposed === undefined ? {} : { probe: { expose: (probe: DisplayStateProbe) => { exposed.push(probe); }, worldOf: () => { throw new TypeError('玩具世界没有探针要的世界'); } } }),
  });
  const html = (): string => renderToStaticMarkup(element ?? (() => { throw new TypeError('还没有画'); })());
  return { env, client, app, html };
}

test('[E-01] 起点：先画“正在登录”，登录弄清之前不取快照', () => {
  const h = boot('');
  assert.match(h.html(), /data-test="page\.login"/);
  assert.match(h.html(), /正在登录…/);
  assert.equal(h.client.bootstrapCalls, 0);
});

test('[E-01] 登录通了：才开始取快照；快照到了画面时钟画一帧，页面换成骨架', async () => {
  const h = boot('');
  await flush();
  assert.equal(h.client.bootstrapCalls, 1);
  h.client.resolveBootstrap({ atSeq: 1, projectionVersion: toyProjection.projectionVersion, state: toyStateAt(1) });
  await flush();
  h.env.runFrame();
  assert.match(h.html(), /data-test="app"/);
  h.app.stop();
});

test('[E-01] 回到前台：已经开始的连接交给 client 检查；页面不可见时不排帧', async () => {
  const h = boot('');
  await flush();
  const stream = h.client.resolveBootstrap({ atSeq: 0, projectionVersion: toyProjection.projectionVersion, state: toyStateAt(0) });
  await flush();
  h.env.runFrame();
  h.env.setVisible(false);
  h.env.setVisible(true);
  assert.equal(stream.wakeCalls, 1);
  h.app.stop();
});

test('[E-01] stop：连接关掉，画面时钟不再排帧', async () => {
  const h = boot('');
  await flush();
  const stream = h.client.resolveBootstrap({ atSeq: 0, projectionVersion: toyProjection.projectionVersion, state: toyStateAt(0) });
  await flush();
  h.app.stop();
  assert.equal(stream.closed, true);
  assert.equal(h.env.pendingFrames, 0);
});

// 07 Section 15.3: probes only in address segment probe= 1 time before hanging out; no time without making a single one.

test('[E-01] 地址片段带 probe=1：造出探针交给 expose（版本 1）；stop 以后探针不再记帧', () => {
  const exposed: DisplayStateProbe[] = [];
  const h = boot('#/chat?probe=1', exposed);
  assert.equal(exposed.length, 1);
  assert.equal(exposed[0]?.version, 1);
  assert.deepEqual(Object.keys(exposed[0] ?? {}).sort(), ['chatEntries', 'current', 'motions', 'next', 'settled', 'version'], '页面上只有读的方法');
  assert.equal(exposed[0]?.current(), null, '还没有画过帧');
  h.app.stop();
});

test('[E-01] 地址片段不带 probe=1：不造探针，expose 一次都不调', () => {
  for (const hash of ['', '#/chat', '#/chat?probe=0']) {
    const exposed: DisplayStateProbe[] = [];
    const h = boot(hash, exposed);
    assert.equal(exposed.length, 0, hash);
    h.app.stop();
  }
});
