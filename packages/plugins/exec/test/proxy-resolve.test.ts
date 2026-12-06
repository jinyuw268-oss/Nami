import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relaxForPublic } from '../src/proxy/address.js';
import { systemResolver } from '../src/proxy/resolver.js';
import { echoThrough, harness, openTunnel, resolverOf, startEcho } from './support/proxy-harness.js';
import { waitFor } from './support/proxy-fakes.js';

// 10 SR-18 Section 4.3 "Discussion first, then another address": the determination is only done once in the agent; the standard address to be awarded is the one to be awarded;
// Anonyms to this machine (0.0.0.0,:)IPv4 The cost machine addresses are returned to the adjudicator level before they can be released as a public net.

const SITE = 'files.test';

test('[SR-18] 一个连接只解析一次，只连交给 05 判过的那个地址：解析器之后再给别的答案也没用（防域名重绑定）', async () => {
  const upstream = await startEcho();
  const answers = [['127.0.0.1'], ['127.0.0.2']];
  const calls: string[] = [];
  const h = await harness({ resolve: (host) => { calls.push(host); return Promise.resolve(answers[Math.min(calls.length - 1, 1)] ?? []); } });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    const tunnel = await openTunnel(h.port, `${SITE}:${upstream.port}`);
    assert.equal(tunnel.status, 200);
    assert.ok(tunnel.socket);
    assert.equal(await echoThrough(tunnel.socket, 'ping'), 'ping');
    assert.deepEqual(calls, [SITE], '连上之前、连的时候都没有再解析');
    assert.deepEqual(h.policy.queries.map((query) => query.resolved), ['127.0.0.1']);
    assert.equal(upstream.connections(), 1);
    tunnel.socket.destroy();
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[SR-18] 解析到的本机别名先还原：IPv4 映射的 IPv6 和 0.0.0.0 交给 05 的是 127.0.0.1，:: 是 ::1，实际连的也是还原后的本机地址', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve: resolverOf({ mapped: ['::ffff:127.0.0.1'], hexmapped: ['::ffff:7f00:1'], anyaddr: ['0.0.0.0'] }) });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    for (const host of ['mapped', 'hexmapped', 'anyaddr']) {
      const tunnel = await openTunnel(h.port, `${host}:${upstream.port}`);
      assert.equal(tunnel.status, 200, host);
      tunnel.socket?.destroy();
    }
    assert.deepEqual(h.policy.queries.map((query) => query.resolved), ['127.0.0.1', '127.0.0.1', '127.0.0.1']);
    await waitFor('上游收到三条连接', () => upstream.connections() === 3);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[SR-18] 本机别名按本机地址判：判定层对 127.0.0.1 回拒绝时，映射写法、0.0.0.0、十进制整数写的 IP 都一样被拒，一次也没连上去', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve: resolverOf({ mapped: ['::ffff:127.0.0.1'], anyaddr: ['0.0.0.0'] }) });
  try {
    h.policy.decide = (query) => (query.resolved === '127.0.0.1' ? 'deny' : 'allow');
    h.begin();
    for (const authority of [`mapped:${upstream.port}`, `anyaddr:${upstream.port}`, `2130706433:${upstream.port}`, `0.0.0.0:${upstream.port}`, `[::ffff:7f00:1]:${upstream.port}`]) {
      assert.equal((await openTunnel(h.port, authority)).status, 403, authority);
    }
    assert.equal(upstream.connections(), 0);
    assert.equal((await h.events('sandbox.denied')).length, 5);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[SR-18] IP 字面量不经解析器，resolved 就是它自己；写成十进制整数的 IP 先还原成规范写法', async () => {
  const upstream = await startEcho();
  const resolve = resolverOf({});
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    for (const authority of [`127.0.0.1:${upstream.port}`, `2130706433:${upstream.port}`]) {
      const tunnel = await openTunnel(h.port, authority);
      assert.equal(tunnel.status, 200, authority);
      tunnel.socket?.destroy();
    }
    assert.deepEqual(resolve.calls, []);
    assert.deepEqual(h.policy.queries.map((query) => [query.host, query.resolved]), [['127.0.0.1', '127.0.0.1'], ['127.0.0.1', '127.0.0.1']]);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[SR-18] 解析出几个地址：第一个决定放行、先问还是拒绝；放行时第一个连不上，才依次试后面同样被判放行的，判拒绝的不连', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve: resolverOf({ dual: ['::1', '127.0.0.1'] }) });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    const tunnel = await openTunnel(h.port, `dual:${upstream.port}`);
    assert.equal(tunnel.status, 200, '::1 上没有人听，退到 127.0.0.1');
    assert.deepEqual(h.policy.queries.map((query) => query.resolved), ['::1', '127.0.0.1'], '每个候选地址都交给 05 判过');
    tunnel.socket?.destroy();
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[SR-18] 后面的候选地址被判拒绝就不连：第一个连不上、第二个是被拒绝的，回 502，被拒绝的地址上的服务一次也没被连', async () => {
  const onV6 = await startEcho('::1');
  const h = await harness({ resolve: resolverOf({ dual: ['127.0.0.1', '::1'] }) });
  try {
    h.policy.decide = (query) => (query.resolved === '::1' ? 'deny' : 'allow');
    h.begin();
    assert.equal((await openTunnel(h.port, `dual:${onV6.port}`)).status, 502);
    assert.equal(onV6.connections(), 0);
  } finally {
    await h.close();
    await onV6.close();
  }
});

test('[SR-18] 第一个地址被拒绝就拒绝：哪怕后面的地址会被放行，也不绕过去连；只判了第一个', async () => {
  const onV6 = await startEcho('::1');
  const h = await harness({ resolve: resolverOf({ sneaky: ['127.0.0.1', '::1'] }) });
  try {
    h.policy.decide = (query) => (query.resolved === '127.0.0.1' ? 'deny' : 'allow');
    h.begin();
    assert.equal((await openTunnel(h.port, `sneaky:${onV6.port}`)).status, 403);
    assert.equal(onV6.connections(), 0);
    assert.deepEqual(h.policy.queries.map((query) => query.resolved), ['127.0.0.1']);
  } finally {
    await h.close();
    await onV6.close();
  }
});

test('[06-4.3] “命令访问公网网站不再逐个问”打开时：回环地址上的“先问”照旧挂起，不当放行；回拒绝的照旧拒绝', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve: resolverOf({ [SITE]: ['127.0.0.1'] }), netAllowAll: () => true });
  try {
    h.begin();
    h.policy.decide = () => 'ask';
    const pending = openTunnel(h.port, `${SITE}:${upstream.port}`);
    const asked = await h.policy.intercepted();
    await waitFor('挂着', () => h.proxy.held().length === 1);
    assert.equal(upstream.connections(), 0);
    h.policy.decline(asked);
    assert.equal((await pending).status, 403);
    h.policy.decide = () => 'deny';
    assert.equal((await openTunnel(h.port, `${SITE}:${upstream.port}`)).status, 403);
    assert.equal(upstream.connections(), 0);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] relaxForPublic：只有公网地址上的“先问”当放行；本机、内网、链路本地、映射到内网的照旧；“拒绝”“放行”原样', () => {
  assert.equal(relaxForPublic('ask', '93.184.216.34'), 'allow');
  assert.equal(relaxForPublic('ask', '2606:4700:4700::1111'), 'allow');
  for (const address of ['127.0.0.1', '::1', '10.0.0.5', '192.168.1.5', '172.16.0.9', '169.254.169.254', 'fe80::1', 'fd00::1', '::ffff:10.0.0.5']) {
    assert.equal(relaxForPublic('ask', address), 'ask', address);
  }
  assert.equal(relaxForPublic('deny', '93.184.216.34'), 'deny');
  assert.equal(relaxForPublic('allow', '10.0.0.5'), 'allow');
  assert.equal(relaxForPublic('handover', '93.184.216.34'), 'handover');
});

test('[06-4.3] 默认的域名解析是系统解析（含 /etc/hosts），IPv4 排在前面', async () => {
  const found = await systemResolver('localhost');
  assert.equal(found[0], '127.0.0.1');
  assert.ok(found.every((address) => address === '127.0.0.1' || address === '::1'));
});
