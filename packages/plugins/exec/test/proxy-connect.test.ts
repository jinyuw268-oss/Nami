import { test } from 'node:test';
import assert from 'node:assert/strict';
import { echoThrough, harness, openTunnel, rawExchange, resolverOf, startEcho } from './support/proxy-harness.js';
import { waitFor } from './support/proxy-fakes.js';

// Section 4.3: Filtering agents CONNECT processing -- identification, determination, release, rejection; see also hanging proxy-hold.test.ts, for the treatment of addresses see also proxy-resolve.test.ts.

const SITE = 'files.test';

test('[06-4.3] CONNECT 放行：隧道接通，数据双向通过；交给 05 的参数是（Agent、根任务、proxy 渠道、协议、主机、端口、解析到的地址）', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }) });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    const tunnel = await openTunnel(h.port, `${SITE}:${upstream.port}`);
    assert.equal(tunnel.status, 200);
    assert.ok(tunnel.socket);
    assert.equal(await echoThrough(tunnel.socket, 'hello through the tunnel'), 'hello through the tunnel');
    assert.deepEqual(h.policy.queries, [{
      agentId: h.agentId, rootTaskId: h.rootTaskId, channel: 'proxy', scheme: 'https', host: SITE, port: upstream.port, resolved: '127.0.0.1',
    }]);
    assert.deepEqual(await h.events('sandbox.denied'), [], '放行不写拦截事件');
    tunnel.socket.destroy();
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] CONNECT 放行：主机名计入这个主体每一次在跑的运行的联网记录（同一个 Agent 并行的几条命令各记一份）', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }) });
  try {
    h.policy.decide = () => 'allow';
    const first = h.begin();
    const second = h.begin();
    const other = h.runs.begin({ agentId: h.ids.next('agt'), rootTaskId: h.rootTaskId, runId: h.ids.next('run'), toolCallId: h.ids.next('tcl') });
    const tunnel = await openTunnel(h.port, `${SITE}:${upstream.port}`);
    assert.equal(tunnel.status, 200);
    assert.deepEqual(first.hosts(), [SITE]);
    assert.deepEqual(second.hosts(), [SITE]);
    assert.deepEqual(other.hosts(), [], '别的 Agent 的运行不记');
    tunnel.socket?.destroy();
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] CONNECT 拒绝：回 403、不去连上游，写 sandbox.denied（op=net、detectedBy=proxy、held=false，带解析到的地址），记录在回 403 之前就写好', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }) });
  try {
    h.policy.decide = () => 'deny';
    const run = h.begin();
    const refused = await openTunnel(h.port, `${SITE}:${upstream.port}`);
    assert.equal(refused.status, 403);
    assert.equal(refused.socket, undefined);
    assert.equal(upstream.connections(), 0, '被拒绝的连接一次也没有连到上游');
    const [event, ...rest] = await h.events('sandbox.denied');
    assert.equal(rest.length, 0);
    assert.ok(event);
    assert.deepEqual(event.scope, { rootTaskId: h.rootTaskId, agentId: h.agentId });
    assert.equal(event.corr, run.run.toolCallId);
    assert.deepEqual(event.actor, { kind: 'system', module: 'exec' });
    assert.deepEqual({ ...(event.data as object), denialId: undefined }, {
      denialId: undefined, runId: run.run.runId, subject: { kind: 'tool_call', toolCallId: run.run.toolCallId, agentId: h.agentId },
      op: 'net', target: `${SITE}:${upstream.port}`, resolved: '127.0.0.1', detectedBy: 'proxy', held: false,
    });
    assert.deepEqual(await h.events('sandbox.denial_resolved'), [], '没挂起就没有“结果”事件');
    assert.deepEqual(h.runs.ownerOf(h.agentId, h.rootTaskId).runs.length, 1);
    assert.deepEqual(run.hosts(), [], '被拒绝的主机不进联网记录');
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 并行的几次运行：被拒绝的拦截归最早开始的那次（事件只有一个 subject，记录里分不出是哪一条）', async () => {
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }) });
  try {
    h.policy.decide = () => 'deny';
    const first = h.begin();
    h.begin();
    assert.equal((await openTunnel(h.port, `${SITE}:9`)).status, 403);
    const [event] = await h.events('sandbox.denied');
    assert.equal((event?.data as { runId?: string } | undefined)?.runId, first.run.runId);
    assert.equal(event?.corr, first.run.toolCallId);
  } finally {
    await h.close();
  }
});

test('[06-4.3] decideSite 回 handover 当拒绝；它自己出错也按拒绝，不放行，日志里记一笔', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }) });
  try {
    h.begin();
    h.policy.decide = () => 'handover';
    assert.equal((await openTunnel(h.port, `${SITE}:${upstream.port}`)).status, 403);
    h.policy.failDecide = true;
    assert.equal((await openTunnel(h.port, `${SITE}:${upstream.port}`)).status, 403);
    assert.equal(upstream.connections(), 0);
    assert.equal(h.log.at('error').length, 1);
    assert.equal((await h.events('sandbox.denied')).length, 2);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[SR-17] 认不出是哪次运行的连接（端口没分给任何人）：直接 403，不问 05、不写事件、日志里警告一次', async () => {
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }) });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    const stranger = await h.proxy.listen();
    const refused = await openTunnel(stranger, `${SITE}:9`);
    assert.equal(refused.status, 403);
    assert.deepEqual(h.policy.queries, []);
    assert.deepEqual(await h.events('sandbox.denied'), []);
    assert.equal(h.log.at('warn').length, 1);
  } finally {
    await h.close();
  }
});

test('[06-4.3] 目标写得不对（缺端口、含糊的主机）回 400，不问 05；只认 CONNECT 和绝对地址的 http，别的方法和写法回 400', async () => {
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }) });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    for (const target of [SITE, `${SITE}:0`, 'user@files.test:443', '[::1:443']) {
      assert.equal((await openTunnel(h.port, target)).status, 400, target);
    }
    const garbage = await rawExchange(h.port, 'NOT HTTP AT ALL\r\n\r\n');
    assert.match(garbage, /^HTTP\/1\.1 400 /);
    assert.deepEqual(h.policy.queries, []);
  } finally {
    await h.close();
  }
});

test('[06-4.3] 域名解析失败回 502，不问 05、不写拦截事件', async () => {
  const resolve = resolverOf({});
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    const failed = await openTunnel(h.port, 'nowhere.test:443');
    assert.equal(failed.status, 502);
    assert.deepEqual(resolve.calls, ['nowhere.test']);
    assert.deepEqual(h.policy.queries, []);
    assert.deepEqual(await h.events('sandbox.denied'), []);
  } finally {
    await h.close();
  }
});

test('[06-4.3] 放行了但上游连不上：502，主机名仍记进联网记录（这次运行确实去连过它）', async () => {
  const upstream = await startEcho();
  const closedPort = upstream.port;
  await upstream.close();
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }) });
  try {
    h.policy.decide = () => 'allow';
    const run = h.begin();
    assert.equal((await openTunnel(h.port, `${SITE}:${closedPort}`)).status, 502);
    assert.deepEqual(run.hosts(), [SITE]);
  } finally {
    await h.close();
  }
});

test('[06-4.3] 没有正在运行的命令：拒绝的连接没有 subject 可写，不写 sandbox.denied，日志里记一笔', async () => {
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }) });
  try {
    h.policy.decide = () => 'deny';
    assert.equal((await openTunnel(h.port, `${SITE}:9`)).status, 403);
    assert.deepEqual(await h.events('sandbox.denied'), []);
    assert.equal(h.log.at('info').length, 1);
  } finally {
    await h.close();
  }
});

test('[06-4.3] 只在本机回环地址上监听（不监听局域网），每个监听端口各自一个；关掉一个监听端口，它上面的连接断开、别的不受影响', async () => {
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }) });
  try {
    const second = await h.listenFor();
    assert.deepEqual(h.proxy.listening(), [{ host: '127.0.0.1', port: h.port }, { host: '127.0.0.1', port: second }]);
    assert.notEqual(second, h.port);
    await h.proxy.closeListener(second);
    assert.deepEqual(h.proxy.listening().map((entry) => entry.port), [h.port]);
    await assert.rejects(openTunnel(second, `${SITE}:9`), /ECONNREFUSED/);
    h.begin();
    h.policy.decide = () => 'deny';
    assert.equal((await openTunnel(h.port, `${SITE}:9`)).status, 403, '没关的那个照常');
  } finally {
    await h.close();
  }
});

test('[06-4.3] 每个监听端口同时连着的连接数有上限，超过的直接断开', async () => {
  const h = await harness({ maxConnectionsPerPort: 2 });
  try {
    const net = await import('node:net');
    const open = (): Promise<InstanceType<typeof net.Socket>> => new Promise((resolve, reject) => {
      const socket = net.connect({ host: '127.0.0.1', port: h.port }, () => { resolve(socket); });
      socket.once('error', reject);
    });
    const kept = [await open(), await open()];
    const third = await open();
    await waitFor('第三条连接被断开', () => third.destroyed);
    assert.equal(kept.every((socket) => !socket.destroyed), true);
    for (const socket of [...kept, third]) socket.destroy();
  } finally {
    await h.close();
  }
});
