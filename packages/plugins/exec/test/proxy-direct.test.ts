import http from 'node:http';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, rawExchange, resolverOf } from './support/proxy-harness.js';
import { startHttp } from './support/proxy-http-support.js';

// 06 第 4.3 节“上游连接不经过你系统里设置的代理服务器（首版不支持企业代理）”：转发 HTTP 用判过的 IP 连好的那条连接发出去，
// 不走任何 http.Agent。环境里的 HTTP_PROXY、NODE_USE_ENV_PROXY=1（Node 26 让全局 Agent 去走它们）因此管不到代理自己的上游。

test('[06-4.3] HTTP 转发一次也没碰全局的 http.Agent：请求照样到了上游', async () => {
  const upstream = await startHttp((_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('direct'); });
  const h = await harness({ resolve: resolverOf({ 'files.test': ['127.0.0.1'] }) });
  // Agent.addRequest 是 Node 内部的方法，类型里没有：用 Reflect 在全局 Agent 上套一层计数，测完拿掉。
  const original: unknown = Reflect.get(http.globalAgent, 'addRequest');
  if (typeof original !== 'function') throw new Error('这个 Node 的 Agent 上没有 addRequest');
  let touched = 0;
  Reflect.set(http.globalAgent, 'addRequest', (...args: unknown[]): unknown => {
    touched += 1;
    return Reflect.apply(original, http.globalAgent, args);
  });
  try {
    h.policy.decide = () => 'allow';
    h.begin();
    // 客户端用原始连接发请求，免得测试自己用的 http.request 去碰全局 Agent。
    const reply = await rawExchange(h.port, `GET http://files.test:${upstream.port}/x HTTP/1.1\r\nHost: files.test\r\nConnection: close\r\n\r\n`);
    assert.match(reply, /^HTTP\/1\.1 200 /);
    assert.ok(reply.includes('direct'));
    assert.equal(upstream.seen.length, 1);
    assert.equal(touched, 0, '代理转发时用到了全局的 http.Agent');
  } finally {
    Reflect.deleteProperty(http.globalAgent, 'addRequest');
    await h.close();
    await upstream.close();
  }
});
