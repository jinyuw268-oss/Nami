import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@product/client';
import type { ApiClient } from '@product/client';
import { beginSession, createAuthState, type AuthPhase } from '../src/auth/session.js';
import { fakeFragment } from './support/storeHarness.js';
import { createFakeClient } from './support/fakeClient.js';

// 07 Section 3.1 Article 1: Snippet of desktop window login= Time used client.login Change desktop sessions and then erase them from the address;
// You can ask them with the evidence you already have without the login code.whoami- I can't.

const CODE = `lgc_${'A'.repeat(43)}`;
const unexpected = (): Promise<never> => Promise.reject(new Error('不该被调用'));

function setup(overrides: Partial<ApiClient>, hash: string) {
  const fragment = fakeFragment(hash);
  const phases: AuthPhase[] = [];
  const auth = createAuthState();
  auth.subscribe(() => { phases.push(auth.get()); });
  const calls: string[] = [];
  const client: ApiClient = { ...createFakeClient(), login: unexpected, whoami: unexpected, ...overrides };
  return { fragment, phases, auth, calls, client };
}
const rejected = (status: number, code: string, details?: Record<string, unknown>): Promise<never> =>
  Promise.reject(new ApiError(details === undefined ? { code, status, message: '', retryable: false } : { code, status, message: '', retryable: false, details }));

test('[E-01] 起点：状态是“登录中”还是“需要登录”由 beginSession 决定，之前是 logging_in', () => {
  assert.deepEqual(createAuthState().get(), { kind: 'logging_in' });
});

test('[E-01] 片段里有登录码：换会话，抹掉登录码（别的参数留着），然后就绪', async () => {
  const s = setup({ login: (code) => { s.calls.push(code); return Promise.resolve(); } }, `#/chat?login=${CODE}&probe=1`);
  await beginSession({ client: s.client, fragment: s.fragment, auth: s.auth });
  assert.deepEqual(s.calls, [CODE]);
  assert.deepEqual(s.fragment.writes, ['#/chat?probe=1']);
  assert.deepEqual(s.auth.get(), { kind: 'ready' });
});

test('[E-01] 不带斜杠的 #login=… 抹完什么也不剩：写空串', async () => {
  const s = setup({ login: () => Promise.resolve() }, `#login=${CODE}`);
  await beginSession({ client: s.client, fragment: s.fragment, auth: s.auth });
  assert.deepEqual(s.fragment.writes, ['']);
});

test('[E-01] 登录码用不了：照样抹掉（一次性的），进“需要登录”并写原因', async () => {
  const s = setup({ login: () => rejected(401, 'invalid_login_code') }, `#login=${CODE}`);
  await beginSession({ client: s.client, fragment: s.fragment, auth: s.auth });
  assert.deepEqual(s.fragment.writes, ['']);
  assert.deepEqual(s.auth.get(), { kind: 'needs_login', failure: '登录码无效、已过期或已用过' });
});

test('[E-01] 没有登录码：用已有的凭据问 whoami，通了就就绪，不调 login', async () => {
  const s = setup({ whoami: () => Promise.resolve({ scope: 'desktop', sessionId: 'ssn_0123456789ABCDEFGHJKMNPQRS', listener: 'loopback', serverTime: 1, apiVersion: 1 }) }, '#/chat');
  await beginSession({ client: s.client, fragment: s.fragment, auth: s.auth });
  assert.deepEqual(s.auth.get(), { kind: 'ready' });
  assert.deepEqual(s.fragment.writes, []);
});

test('[E-01] whoami 回 401：进“需要登录”，不写原因（还没有登录过）', async () => {
  const s = setup({ whoami: () => rejected(401, 'unauthenticated', { reason: 'missing' }) }, '');
  await beginSession({ client: s.client, fragment: s.fragment, auth: s.auth });
  assert.deepEqual(s.auth.get(), { kind: 'needs_login' });
});

test('[E-01] whoami 连不上：先就绪，让状态容器去显示“已断开”并按退避重连', async () => {
  const s = setup({ whoami: () => rejected(0, 'network_error') }, '');
  await beginSession({ client: s.client, fragment: s.fragment, auth: s.auth });
  assert.deepEqual(s.auth.get(), { kind: 'ready' });
});

test('[E-01] 状态依次是 logging_in → ready；订阅者每次变化只通知一次', async () => {
  const s = setup({ login: () => Promise.resolve() }, `#login=${CODE}`);
  await beginSession({ client: s.client, fragment: s.fragment, auth: s.auth });
  assert.deepEqual(s.phases, [{ kind: 'ready' }]);
});

test('[E-01] 登录抛的不是 ApiError：是缺陷，照常抛出', async () => {
  const s = setup({ login: () => Promise.reject(new TypeError('bug')) }, `#login=${CODE}`);
  await assert.rejects(beginSession({ client: s.client, fragment: s.fragment, auth: s.auth }), TypeError);
});
