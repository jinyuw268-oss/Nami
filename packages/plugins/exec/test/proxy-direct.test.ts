import http from 'node:http';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, rawExchange, resolverOf } from './support/proxy-harness.js';
import { startHttp } from './support/proxy-http-support.js';

// 06 Section 4.3 "Upstream connection to proxy server (first edition does not support business agent) set up in your system": forward HTTP I've been through it.IP The link that was connected to the link was sent out.
// No, I'm not.http.Agent...in the environment HTTP_PROXY, NODE_USE_ENV_PROXY=1(Node 26 Let the whole world go.Agent So it doesn't control the agent's own upstream.

test('[06-4.3] HTTP 转发一次也没碰全局的 http.Agent：请求照样到了上游', async () => {
  const upstream = await startHttp((_req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('direct'); });
  const h = await harness({ resolve: resolverOf({ 'files.test': ['127.0.0.1'] }) });
  // Agent.addRequest Yes.Node Internal method, not available in type: used Reflect It's all over the place.Agent Set up the count and take it off.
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
    // Clients send requests with original connection, so they don't test for their own use http.request To touch the whole thing.Agent.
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
