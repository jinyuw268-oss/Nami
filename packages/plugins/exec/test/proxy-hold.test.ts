import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { echoThrough, harness, openTunnel, resolverOf, startEcho } from './support/proxy-harness.js';
import { deniedOf, must, resolvedOf, waitFor } from './support/proxy-fakes.js';
import { startHttp, viaProxy } from './support/proxy-http-support.js';

// Section 4.3: Finds that the "first question" connection is not responding, goes off the line, waits for approval; only the address that was passed after approval; no answer is given and is hung.

const SITE = 'files.test';
const resolve = resolverOf({ [SITE]: ['127.0.0.1'] });

/** - Put it on.CONNECT Sending out but not waiting for results: return one Promise I'll give it to you when the tunnel is cleared or rejected.*/
const connectLater = (port: number, authority: string): ReturnType<typeof openTunnel> => openTunnel(port, authority);

test('[06-4.3] 先问：挂起，上游没有任何连接；写 sandbox.denied（held=true、带解析到的地址）并交给 05 的 intercept；批准后才连，只连判过的地址', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    const run = h.begin();
    const pending = connectLater(h.port, `${SITE}:${upstream.port}`);
    const asked = await h.policy.intercepted();
    assert.equal(upstream.connections(), 0, '批准之前一次也没有连');
    assert.equal(asked.record.kind, 'sandbox');
    const event = must((await h.events('sandbox.denied'))[0], '拦截事件');
    assert.equal(asked.record.kind === 'sandbox' ? asked.record.seq : -1, event.seq, 'intercept 收到的序号就是 sandbox.denied 的序号');
    const denial = deniedOf(event);
    assert.deepEqual(
      { ...denial, denialId: undefined },
      { denialId: undefined, runId: run.run.runId, subject: { kind: 'tool_call', toolCallId: run.run.toolCallId, agentId: h.agentId },
        op: 'net', target: `${SITE}:${upstream.port}`, resolved: '127.0.0.1', detectedBy: 'proxy', held: true },
    );
    assert.deepEqual(asked.record.kind === 'sandbox' ? asked.record.denial : undefined, denial);
    h.policy.approve(asked);
    const tunnel = await pending;
    assert.equal(tunnel.status, 200);
    assert.ok(tunnel.socket);
    assert.equal(await echoThrough(tunnel.socket, 'after approval'), 'after approval');
    assert.deepEqual(h.policy.queries.map((query) => query.resolved), ['127.0.0.1']);
    const [resolved, ...rest] = await h.events('sandbox.denial_resolved');
    assert.equal(rest.length, 0);
    assert.deepEqual(resolvedOf(must(resolved, '结果事件')), { denialId: denial.denialId, outcome: 'allowed', approvalId: asked.approvalId });
    assert.equal(must(resolved, '结果事件').cause, event.seq, '结果事件的 cause 指向那条拦截');
    assert.equal(must(resolved, '结果事件').corr, run.run.toolCallId);
    assert.deepEqual(run.hosts(), [SITE], '批准后主机名才计入联网记录');
    assert.deepEqual(h.policy.abandoned, []);
    tunnel.socket.destroy();
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 先问：拒绝后回 403、记 denied，上游一直没连上；没写成功的“批准”不会让连接漏过去', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    const run = h.begin();
    const pending = connectLater(h.port, `${SITE}:${upstream.port}`);
    const asked = await h.policy.intercepted();
    h.policy.decline(asked);
    const refused = await pending;
    assert.equal(refused.status, 403);
    const [resolved] = await h.events('sandbox.denial_resolved');
    assert.equal(resolvedOf(must(resolved, '结果事件')).outcome, 'denied');
    assert.equal(upstream.connections(), 0);
    assert.deepEqual(run.hosts(), []);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 没人回答就一直挂着：连接既不被放行也不被拒绝，直到 05 回话', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    h.begin();
    let settled = false;
    const pending = connectLater(h.port, `${SITE}:${upstream.port}`).then((tunnel) => { settled = true; return tunnel; });
    const asked = await h.policy.intercepted();
    for (let turn = 0; turn < 200; turn += 1) await new Promise<void>((next) => { setImmediate(next); });
    assert.equal(settled, false);
    assert.deepEqual(h.proxy.held(), [{ host: SITE, port: upstream.port, address: '127.0.0.1', connections: 1 }]);
    h.policy.approve(asked);
    assert.equal((await pending).status, 200);
    (await pending).socket?.destroy();
    assert.deepEqual(h.proxy.held(), []);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 同一个运行对同一个站点的后续连接并入同一条挂起记录：只写一条 sandbox.denied、只发一次审批，批准后几条一起放行', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    h.begin();
    const authority = `${SITE}:${upstream.port}`;
    const first = connectLater(h.port, authority);
    const asked = await h.policy.intercepted();
    const second = connectLater(h.port, authority);
    const third = connectLater(h.port, authority);
    await waitFor('三条连接都并进了记录', () => h.proxy.held()[0]?.connections === 3);
    assert.equal(h.policy.interceptions.length, 1);
    assert.equal((await h.events('sandbox.denied')).length, 1);
    h.policy.approve(asked);
    const tunnels = await Promise.all([first, second, third]);
    assert.deepEqual(tunnels.map((tunnel) => tunnel.status), [200, 200, 200]);
    assert.equal((await h.events('sandbox.denial_resolved')).length, 1);
    await waitFor('上游收到三条连接', () => upstream.connections() === 3);
    for (const tunnel of tunnels) tunnel.socket?.destroy();
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 不同端口是不同的站点：各挂各的、各发各的审批', async () => {
  const one = await startEcho();
  const two = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    h.begin();
    const first = connectLater(h.port, `${SITE}:${one.port}`);
    const askedFirst = await h.policy.intercepted(1);
    const second = connectLater(h.port, `${SITE}:${two.port}`);
    const askedSecond = await h.policy.intercepted(2);
    h.policy.approve(askedFirst);
    h.policy.decline(askedSecond);
    assert.equal((await first).status, 200);
    assert.equal((await second).status, 403);
    (await first).socket?.destroy();
  } finally {
    await h.close();
    await one.close();
    await two.close();
  }
});

test('[06-4.3] 并入的连接批准后也只连记录里那个判过的地址（后来的连接自己解析到别的地址也不改）', async () => {
  const upstream = await startEcho();
  const answers = [['127.0.0.1'], ['127.0.0.2']];
  let calls = 0;
  const h = await harness({ resolve: () => Promise.resolve(answers[Math.min(calls++, 1)] ?? []) });
  try {
    h.policy.decide = () => 'ask';
    h.begin();
    const authority = `${SITE}:${upstream.port}`;
    const first = connectLater(h.port, authority);
    const asked = await h.policy.intercepted();
    const second = connectLater(h.port, authority);
    await waitFor('第二条连接并进了记录', () => h.proxy.held()[0]?.connections === 2);
    assert.equal(calls, 1, '并进去的连接不再自己解析');
    h.policy.approve(asked);
    const tunnels = await Promise.all([first, second]);
    assert.deepEqual(tunnels.map((tunnel) => tunnel.status), [200, 200]);
    await waitFor('上游收到两条连接', () => upstream.connections() === 2);
    for (const tunnel of tunnels) tunnel.socket?.destroy();
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 客户端先断开：这条挂起记录记为 abandoned，通知 05 作废那条审批；还有别的连接挂着时记录留着', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    h.begin();
    const authority = `${SITE}:${upstream.port}`;
    const keep = connectLater(h.port, authority);
    const asked = await h.policy.intercepted();
    const leaving = http.request({ host: '127.0.0.1', port: h.port, method: 'CONNECT', path: authority });
    leaving.once('error', () => undefined);
    leaving.end();
    await waitFor('第二条连接并进了记录', () => h.proxy.held()[0]?.connections === 2);
    leaving.destroy();
    await waitFor('少了一条连接', () => h.proxy.held()[0]?.connections === 1);
    assert.deepEqual(h.policy.abandoned, [], '还有一条连接在等，不作废');
    h.policy.approve(asked);
    const tunnel = await keep;
    assert.equal(tunnel.status, 200);
    tunnel.socket?.destroy();
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 挂着的连接全走了：记为 abandoned，通知 05 作废（denialId 对得上），之后同一站点再来是一条全新的记录', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    h.begin();
    const request = http.request({ host: '127.0.0.1', port: h.port, method: 'CONNECT', path: `${SITE}:${upstream.port}` });
    request.once('error', () => undefined);
    request.end();
    const asked = await h.policy.intercepted();
    request.destroy();
    await waitFor('通知 05 作废', () => h.policy.abandoned.length === 1);
    const [event] = await h.events('sandbox.denied');
    assert.deepEqual(h.policy.abandoned, [{ denialId: deniedOf(must(event, '拦截事件')).denialId }]);
    const [resolved] = await h.events('sandbox.denial_resolved');
    assert.equal(resolvedOf(must(resolved, '结果事件')).outcome, 'abandoned');
    assert.deepEqual(h.proxy.held(), []);
    const again = connectLater(h.port, `${SITE}:${upstream.port}`);
    const askedAgain = await h.policy.intercepted(2);
    assert.notEqual(askedAgain.approvalId, asked.approvalId);
    h.policy.decline(askedAgain);
    assert.equal((await again).status, 403);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 这个主体开始时在跑的几次运行都结束了：挂着的连接记为 abandoned 并断开；只结束一部分时不作废', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    const first = h.begin();
    const second = h.begin();
    const pending = connectLater(h.port, `${SITE}:${upstream.port}`);
    await h.policy.intercepted();
    const [event] = await h.events('sandbox.denied');
    assert.equal(deniedOf(must(event, '拦截事件')).runId, first.run.runId, '挂起的审批绑最早开始的那次');
    first.end();
    for (let turn = 0; turn < 100; turn += 1) await new Promise<void>((next) => { setImmediate(next); });
    assert.deepEqual(h.policy.abandoned, [], '还有一次运行在跑，不作废');
    second.end();
    await waitFor('通知 05 作废', () => h.policy.abandoned.length === 1);
    assert.equal((await pending).status, 403);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 05 把审批作废了（aborted）：连接断开，结果记 abandoned', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    h.begin();
    const pending = connectLater(h.port, `${SITE}:${upstream.port}`);
    const asked = await h.policy.intercepted();
    h.policy.abort(asked);
    assert.equal((await pending).status, 403);
    const [resolved] = await h.events('sandbox.denial_resolved');
    assert.equal(resolvedOf(must(resolved, '结果事件')).outcome, 'abandoned');
    assert.deepEqual(h.policy.abandoned, [], '审批是 05 自己作废的，不用再通知它');
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] intercept 直接回放行（已有授权盖住了）：不用等，连起来；回拒绝：403；intercept 出错：按拒绝，日志记一笔', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    h.begin();
    h.policy.immediate = 'allow';
    const allowed = await openTunnel(h.port, `${SITE}:${upstream.port}`);
    assert.equal(allowed.status, 200);
    allowed.socket?.destroy();
    h.policy.immediate = 'deny';
    assert.equal((await openTunnel(h.port, `${SITE}:${upstream.port}`)).status, 403);
    h.policy.immediate = undefined;
    h.policy.failIntercept = true;
    assert.equal((await openTunnel(h.port, `${SITE}:${upstream.port}`)).status, 500);
    assert.equal(h.log.at('error').length, 1);
    const outcomes = (await h.events('sandbox.denial_resolved')).map((event) => resolvedOf(event).outcome);
    assert.deepEqual(outcomes, ['allowed', 'denied', 'denied']);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 没有正在运行的命令：要问的连接没地方可问，按拒绝处理，不挂起、不发审批', async () => {
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    assert.equal((await openTunnel(h.port, `${SITE}:9`)).status, 403);
    assert.deepEqual(h.policy.interceptions, []);
    assert.deepEqual(await h.events('sandbox.denied'), []);
  } finally {
    await h.close();
  }
});

test('[06-4.3] HTTP 请求同样挂起：批准后转发、拒绝后 403', async () => {
  const upstream = await startHttp((_req, res) => { res.writeHead(200); res.end('through approval'); });
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    h.begin();
    const url = `http://${SITE}:${upstream.port}/x`;
    const approved = viaProxy(h.port, url);
    const asked = await h.policy.intercepted();
    assert.equal(upstream.seen.length, 0);
    h.policy.approve(asked);
    assert.equal((await approved).body, 'through approval');
    const declined = viaProxy(h.port, url);
    h.policy.decline(await h.policy.intercepted(2));
    assert.equal((await declined).status, 403);
    assert.equal(upstream.seen.length, 1);
  } finally {
    await h.close();
    await upstream.close();
  }
});

test('[06-4.3] 代理关闭时还挂着的连接记为 abandoned 并通知 05', async () => {
  const upstream = await startEcho();
  const h = await harness({ resolve });
  try {
    h.policy.decide = () => 'ask';
    h.begin();
    const pending = connectLater(h.port, `${SITE}:${upstream.port}`).catch((error: unknown) => error);
    await h.policy.intercepted();
    await h.proxy.close();
    await pending;
    assert.equal(h.policy.abandoned.length, 1);
    const [resolved] = await h.events('sandbox.denial_resolved');
    assert.equal(resolvedOf(must(resolved, '结果事件')).outcome, 'abandoned');
  } finally {
    await h.close();
    await upstream.close();
  }
});
