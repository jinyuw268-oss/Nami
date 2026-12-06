import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RATE_LIMITS, tokenDigest, type ApiResponse, type Outcome } from '../src/index.js';
import { fakeSecret } from '@product/testkit';
import { dispatchHarness, request, type DispatchHarness } from './fake-host.js';

const KEY = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV';
const DEVICE = `dvt_${'d'.repeat(43)}`;
const DEVICE_ID = 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV';
const RESOLVED = { resolution: { decision: 'denied', by: 'user', deviceId: DEVICE_ID, at: 1_700_000_000_000, seq: 7 } };

function response(outcome: Outcome): ApiResponse {
  if (outcome.kind !== 'response') throw new Error(`应是普通响应，实际是 ${outcome.kind}`);
  return outcome.response;
}

function code(outcome: Outcome): string {
  const body = response(outcome).body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return '';
  const error = body['error'];
  return error !== null && typeof error === 'object' && !Array.isArray(error) && typeof error['code'] === 'string' ? error['code'] : '';
}

async function login(h: DispatchHarness): Promise<string> {
  const minted = h.auth.mintLoginCode('window', 60_000);
  const body = response(await h.dispatcher.handle(request('POST', '/api/v1/session', {}, { loginCode: minted.code }))).body;
  if (body === null || typeof body !== 'object' || Array.isArray(body) || typeof body['token'] !== 'string') throw new Error('登录失败');
  return body['token'];
}

function withDevice(h: DispatchHarness): void {
  h.devices.known.set(tokenDigest(DEVICE), { kind: 'device', deviceId: DEVICE_ID, scope: 'device' });
}

test('[E-14] 1.1 第 2、4 步：Host 不在白名单 403 bad_host；Origin 不是自己 403 bad_origin；OPTIONS 一律 405；响应都带 08 第 2.2 节的头', async () => {
  const h = dispatchHarness();
  assert.equal(code(await h.dispatcher.handle(request('GET', '/api/v1/whoami', { host: 'evil.example:4100' }))), 'bad_host');
  assert.equal(code(await h.dispatcher.handle(request('GET', '/api/v1/whoami', { origin: 'http://evil.example' }))), 'bad_origin');
  const options = response(await h.dispatcher.handle(request('OPTIONS', '/api/v1/whoami')));
  assert.equal(options.status, 405);
  assert.deepEqual([options.headers['X-Api-Version'], options.headers['Cache-Control'], options.headers['X-Content-Type-Options'], options.headers['Referrer-Policy']], ['1', 'no-store', 'nosniff', 'no-referrer']);
  assert.equal(Object.keys(options.headers).some((name) => name.toLowerCase().startsWith('access-control-')), false);
});

test('[E-14] 1.1 第 5 步：没登记的路径没凭据 401、有凭据 404；方法不对 405 带 Allow；401 带 WWW-Authenticate 和 reason', async () => {
  const h = dispatchHarness();
  const anonymous = response(await h.dispatcher.handle(request('GET', '/api/v1/nope')));
  assert.deepEqual([anonymous.status, anonymous.headers['WWW-Authenticate']], [401, 'Bearer']);
  assert.deepEqual(anonymous.body, { error: { code: 'unauthenticated', message: '没有有效的凭据', retryable: false, details: { reason: 'missing' } } });
  const token = await login(h);
  const auth = { authorization: `Bearer ${token}` };
  assert.equal(code(await h.dispatcher.handle(request('GET', '/api/v1/nope', auth))), 'not_found');
  const wrong = response(await h.dispatcher.handle(request('POST', '/api/v1/whoami', auth, {})));
  assert.deepEqual([wrong.status, wrong.headers['Allow']], [405, 'GET']);
  assert.equal(code(await h.dispatcher.handle(request('GET', '/api/v1/whoami', { authorization: 'Bearer ses_nope' }))), 'unauthenticated');
});

test('[E-14] 换会话、whoami、登出、再铸登录码：都在 gateway 里做；登出后旧令牌 401 revoked', async () => {
  const h = dispatchHarness();
  const token = await login(h);
  const auth = { authorization: `Bearer ${token}` };
  const who = response(await h.dispatcher.handle(request('GET', '/api/v1/whoami', auth))).body;
  assert.deepEqual(who, { scope: 'desktop', sessionId: h.recorder.drafts[0]?.data && (h.recorder.drafts[0].data as { sessionId: string }).sessionId, holder: 'window', listener: 'loopback', serverTime: h.clock.now(), apiVersion: 1 });
  const minted = response(await h.dispatcher.handle(request('POST', '/api/v1/session/login-codes', { ...auth, 'idempotency-key': KEY }, {}))).body;
  assert.match(JSON.stringify(minted), /"code":"lgc_[A-Za-z0-9_-]{43}"/);
  const ended = response(await h.dispatcher.handle(request('DELETE', '/api/v1/session', { ...auth, 'idempotency-key': 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAW' })));
  assert.deepEqual([ended.status, ended.body], [200, { commandId: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAW', status: 'applied' }]);
  const after = response(await h.dispatcher.handle(request('GET', '/api/v1/whoami', auth)));
  assert.deepEqual(after.body, { error: { code: 'unauthenticated', message: '没有有效的凭据', retryable: false, details: { reason: 'revoked' } } });
  assert.equal(code(await h.dispatcher.handle(request('POST', '/api/v1/session', {}, { loginCode: `lgc_${'z'.repeat(43)}` }))), 'invalid_login_code');
  assert.deepEqual(h.host.calls, [], '这几条不经宿主');
});

test('[E-14] 1.1 第 6 步：设备令牌调桌面路由 403 insufficient_scope；调设备路由交给宿主，actor 带 deviceId 和 commandId', async () => {
  const h = dispatchHarness();
  withDevice(h);
  const device = { authorization: `Bearer ${DEVICE}`, 'idempotency-key': KEY };
  assert.equal(code(await h.dispatcher.handle(request('GET', '/api/v1/devices', device))), 'insufficient_scope');
  const resolved = response(await h.dispatcher.handle(request('POST', '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve', device, { answer: { kind: 'deny' } })));
  assert.deepEqual([resolved.status, resolved.body], [200, { commandId: KEY, status: 'applied', seq: 7, events: [7] }]);
  assert.deepEqual(h.host.calls, [{
    kind: 'command', name: 'approval.resolve', params: { answer: { kind: 'deny' }, approvalId: 'apr_01ARYZ6S41TSV4RRFFQ69G5FAV' }, actor: { kind: 'user', deviceId: DEVICE_ID, commandId: KEY },
  }]);
});

test('[E-14] 1.1 第 9 步：写请求缺幂等键 400；同键重试回放、宿主只调一次；同键换内容 422；领域拒绝 409 照样回放；accepted 回 202', async () => {
  const h = dispatchHarness();
  const auth = { authorization: `Bearer ${await login(h)}` };
  const path = '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve';
  assert.equal(code(await h.dispatcher.handle(request('POST', path, auth, { answer: { kind: 'deny' } }))), 'idempotency_key_required');
  const keyed = { ...auth, 'idempotency-key': KEY };
  h.host.commands.set('approval.resolve', { ok: false, rejection: { code: 'approval.already_resolved', kind: 'guard', message: '已经处理过了', details: RESOLVED } });
  const first = response(await h.dispatcher.handle(request('POST', path, keyed, { answer: { kind: 'deny' } })));
  assert.deepEqual([first.status, first.body], [409, { error: { code: 'approval.already_resolved', message: '已经处理过了', retryable: false, details: RESOLVED } }]);
  assert.deepEqual(response(await h.dispatcher.handle(request('POST', path, keyed, { answer: { kind: 'deny' } }))).body, first.body);
  assert.equal(h.host.calls.length, 1);
  assert.equal(code(await h.dispatcher.handle(request('POST', path, keyed, { answer: { kind: 'deny', note: '换了内容' } }))), 'idempotency_key_reused');
  h.host.commands.set('task.create', { ok: true, value: { status: 'accepted' } });
  const accepted = response(await h.dispatcher.handle(request('POST', '/api/v1/tasks', { ...auth, 'idempotency-key': 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAX' }, { taskId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', request: '整理发票', workspace: 'out/tmp/run-1/work', mode: { kind: 'adhoc' } })));
  assert.deepEqual([accepted.status, accepted.body], [202, { commandId: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAX', status: 'accepted' }]);
});

test('[E-14] 1.1 第 7 步：超了请求率 429 rate_limited 带 Retry-After；认证失败一分钟 30 次后这个地址 60 秒内都 429', async () => {
  const h = dispatchHarness();
  for (let i = 0; i < RATE_LIMITS.authFailuresPerMinute; i += 1) await h.dispatcher.handle(request('GET', '/api/v1/whoami', { authorization: 'Bearer ses_bad' }));
  const blocked = response(await h.dispatcher.handle(request('GET', '/api/v1/whoami')));
  assert.deepEqual([blocked.status, blocked.headers['Retry-After'], code({ kind: 'response', response: blocked })], [429, '60', 'rate_limited']);
  const fresh = dispatchHarness();
  const auth = { authorization: `Bearer ${await login(fresh)}` };
  let last: ApiResponse | undefined;
  for (let i = 0; i <= RATE_LIMITS.desktop.burst; i += 1) last = response(await fresh.dispatcher.handle(request('GET', '/api/v1/whoami', auth)));
  assert.deepEqual([last?.status, last?.headers['Retry-After']], [429, '1']);
});

test('[E-14] 推送路由交给推送流那一块（带 Principal 和参数）；还没接上的 08 路由回 501', async () => {
  const h = dispatchHarness();
  const auth = { authorization: `Bearer ${await login(h)}` };
  const stream = await h.dispatcher.handle(request('GET', '/api/v1/stream?after=3', { ...auth, 'last-event-id': '9' }));
  assert.equal(stream.kind, 'stream');
  if (stream.kind === 'stream') assert.deepEqual([stream.route.name, stream.principal.kind, stream.query.get('after'), stream.lastEventId], ['stream.open', 'desktop', '3', '9']);
  assert.equal(response(await h.dispatcher.handle(request('GET', '/api/v1/pairing', auth))).status, 501);
  assert.equal(code(await h.dispatcher.handle(request('GET', '/api/v1/ws', auth))), 'not_found');
});

function details(outcome: Outcome): unknown {
  const body = response(outcome).body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const error = body['error'];
  return error !== null && typeof error === 'object' && !Array.isArray(error) ? error['details'] : undefined;
}

test('[E-14] 08 第 6.5 节：设备调“管”的路由 403 insufficient_scope（reason: route）；“用”的路由里只给桌面的取值 reason: value 带 field', async () => {
  const h = dispatchHarness();
  withDevice(h);
  const device = { authorization: `Bearer ${DEVICE}`, 'idempotency-key': KEY };
  const settings = await h.dispatcher.handle(request('PUT', '/api/v1/settings/lan.port', device, { value: 4200 }));
  assert.deepEqual([code(settings), details(settings)], ['insufficient_scope', { reason: 'route' }]);
  const full = await h.dispatcher.handle(request('PUT', '/api/v1/policy/mode', device, { mode: 'full_access' }));
  assert.deepEqual([response(full).status, code(full), details(full)], [403, 'insufficient_scope', { reason: 'value', field: 'mode' }]);
  const unlimited = await h.dispatcher.handle(request('POST', '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve', device, { answer: { kind: 'budget', unlimited: true } }));
  assert.deepEqual([code(unlimited), details(unlimited)], ['answer_not_allowed_for_device', { reason: 'answer_kind' }]);
  const budget = await h.dispatcher.handle(request('PUT', '/api/v1/budgets/tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', device, { budget: 'unlimited' }));
  assert.deepEqual([code(budget), details(budget)], ['insufficient_scope', { reason: 'value', field: 'budget' }]);
  assert.equal(h.host.calls.length, 0, '被拒的都没到宿主');
  const strict = response(await h.dispatcher.handle(request('PUT', '/api/v1/policy/mode', device, { mode: 'read_only' })));
  assert.equal(strict.status, 200);
  const raise = response(await h.dispatcher.handle(request('POST', '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve', { ...device, 'idempotency-key': 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAX' }, { answer: { kind: 'budget', raiseToMicros: 9_000_000 } })));
  assert.equal(raise.status, 200);
  assert.deepEqual(h.host.calls.map((call) => call.name), ['policy.setMode', 'approval.resolve']);
});

test('[P2-12][Z-535] 设备令牌可以读 plan.preview，请求交给宿主', async () => {
  const h = dispatchHarness();
  withDevice(h);
  const planId = 'pln_01ARYZ6S41TSV4RRFFQ69G5FAV';
  const preview = { sites: [], problems: [], clipped: [] };
  h.host.queries.set('plan.preview', { ok: true, value: preview });
  const got = response(await h.dispatcher.handle(request('GET', `/api/v1/plans/${planId}/preview?revision=2`, { authorization: `Bearer ${DEVICE}` })));
  assert.equal(got.status, 200);
  assert.deepEqual(got.body, preview);
  assert.deepEqual(h.host.calls, [{
    kind: 'query', name: 'plan.preview', params: { planId, revision: 2 }, actor: { kind: 'user', deviceId: DEVICE_ID },
  }]);
});

test('[E-14] 同样的取值桌面会话可以发：限制只对设备令牌', async () => {
  const h = dispatchHarness();
  const desktop = { authorization: `Bearer ${await login(h)}`, 'idempotency-key': KEY };
  assert.equal(response(await h.dispatcher.handle(request('PUT', '/api/v1/policy/mode', desktop, { mode: 'full_access' }))).status, 200);
});

test('[E-14] 08 第 6.5 节：设备发 task.create，workspace 要在 workspace.listUsed 里（原样比）；budget.set 只看 budget，设一个数可以（Z-342、Z-362）', async () => {
  const h = dispatchHarness();
  withDevice(h);
  const device = { authorization: `Bearer ${DEVICE}`, 'idempotency-key': KEY };
  h.host.queries.set('workspace.listUsed', { ok: true, value: [{ path: 'out/tmp/run-1/work', lastUsedAt: 5, lastRootTaskId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAW', rootTaskCount: 1 }] });
  const base = { taskId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', request: '整理发票', mode: { kind: 'adhoc' } };
  const elsewhere = await h.dispatcher.handle(request('POST', '/api/v1/tasks', device, { ...base, workspace: 'out/tmp/run-1/work/' }));
  assert.deepEqual([code(elsewhere), details(elsewhere)], ['insufficient_scope', { reason: 'value', field: 'workspace' }]);
  const unlimited = await h.dispatcher.handle(request('POST', '/api/v1/tasks', device, { ...base, workspace: 'out/tmp/run-1/work', budget: 'unlimited' }));
  assert.deepEqual([code(unlimited), details(unlimited)], ['insufficient_scope', { reason: 'value', field: 'budget' }]);
  assert.deepEqual(h.host.calls.map((call) => [call.kind, call.name, call.actor]), [['query', 'workspace.listUsed', { kind: 'user', deviceId: DEVICE_ID }]]);
  const created = response(await h.dispatcher.handle(request('POST', '/api/v1/tasks', device, { ...base, workspace: 'out/tmp/run-1/work', budget: { limitMicros: 1, currency: 'CNY' } })));
  assert.equal(created.status, 200);
  const set = response(await h.dispatcher.handle(request('PUT', '/api/v1/budgets/tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', { ...device, 'idempotency-key': 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAX' }, { budget: { limitMicros: 2, currency: 'CNY' } })));
  assert.equal(set.status, 200);
  assert.deepEqual(h.host.calls.map((call) => call.name), ['workspace.listUsed', 'workspace.listUsed', 'task.create', 'budget.set']);
});

test('[E-14] 宿主拿不出用过的工作文件夹时，设备的 task.create 照宿主的拒绝回，不交给 04b；桌面会话不查这份清单', async () => {
  const h = dispatchHarness();
  withDevice(h);
  h.host.queries.set('workspace.listUsed', { ok: false, rejection: { code: 'service.not_wired', kind: 'not_found', message: '还没接上' } });
  const body = { taskId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', request: '整理发票', workspace: 'out/tmp/run-1/work', mode: { kind: 'adhoc' } };
  const refused = await h.dispatcher.handle(request('POST', '/api/v1/tasks', { authorization: `Bearer ${DEVICE}`, 'idempotency-key': KEY }, body));
  assert.equal(code(refused), 'service.not_wired');
  const desktop = { authorization: `Bearer ${await login(h)}`, 'idempotency-key': 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAX' };
  assert.equal(response(await h.dispatcher.handle(request('POST', '/api/v1/tasks', desktop, { ...body, budget: 'unlimited' }))).status, 200);
  assert.deepEqual(h.host.calls.map((call) => call.name), ['workspace.listUsed', 'task.create']);
});

test('[E-14] 宿主回 policy.unknown_call 不原样给界面：按 500 internal 回，带 errorId（08 第 2.3 节，07:20 的两层错误码）', async () => {
  const h = dispatchHarness();
  const desktop = { authorization: `Bearer ${await login(h)}`, 'idempotency-key': KEY };
  h.host.commands.set('approval.resolve', { ok: false, rejection: { code: 'policy.unknown_call', kind: 'not_found', message: '找不到这次调用' } });
  const failed = response(await h.dispatcher.handle(request('POST', '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve', desktop, { answer: { kind: 'deny' } })));
  assert.deepEqual([failed.status, code({ kind: 'response', response: failed })], [500, 'internal']);
  assert.match(JSON.stringify(failed.body), /"errorId":"err-\d+"/);
  assert.doesNotMatch(JSON.stringify(failed.body), /unknown_call/);
});

test('[E-14] 08 的四个本人确认错误码不带点（Z-280、Z-411）：照通用码回 409、不可重试，details 原样带上；别的不带点的码仍是缺陷', async () => {
  for (const owner of ['owner_declined', 'owner_confirm_expired', 'owner_confirm_busy', 'owner_confirm_unavailable']) {
    const h = dispatchHarness();
    const desktop = { authorization: `Bearer ${await login(h)}`, 'idempotency-key': KEY };
    h.host.commands.set('approval.resolve', { ok: false, rejection: { code: owner, kind: 'guard', message: '没有确认', details: { op: 'journal_clear_all' } } });
    const refused = response(await h.dispatcher.handle(request('POST', '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve', desktop, { answer: { kind: 'deny' } })));
    assert.deepEqual([refused.status, refused.body], [409, { error: { code: owner, message: '没有确认', retryable: false, details: { op: 'journal_clear_all' } } }]);
  }
  const h = dispatchHarness();
  const desktop = { authorization: `Bearer ${await login(h)}`, 'idempotency-key': KEY };
  h.host.commands.set('approval.resolve', { ok: false, rejection: { code: 'owner_unknown', kind: 'guard', message: '不认识' } });
  const unknown = response(await h.dispatcher.handle(request('POST', '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve', desktop, { answer: { kind: 'deny' } })));
  assert.deepEqual([unknown.status, code({ kind: 'response', response: unknown })], [500, 'internal'], '错误码表里没登记、又不是“领域.原因”的码是宿主的缺陷（Z-432）');
  assert.doesNotMatch(JSON.stringify(unknown.body), /owner_unknown/);
});

test('[Z-432] 宿主回错误码表里登记过的码一律放行，照表里的状态码和能否重试回，message、details 原样带上；表里的 internal 也补 errorId', async () => {
  const cases: [string, number, boolean][] = [['root_tasks_running', 409, false], ['insufficient_scope', 403, false], ['not_implemented', 501, false], ['service_unavailable', 503, true]];
  for (const [registered, status, retryable] of cases) {
    const h = dispatchHarness();
    const desktop = { authorization: `Bearer ${await login(h)}`, 'idempotency-key': KEY };
    h.host.commands.set('approval.resolve', { ok: false, rejection: { code: registered, kind: 'guard', message: '有任务在跑', details: { running: 2 } } });
    const refused = response(await h.dispatcher.handle(request('POST', '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve', desktop, { answer: { kind: 'deny' } })));
    assert.deepEqual([refused.status, refused.body], [status, { error: { code: registered, message: '有任务在跑', retryable, details: { running: 2 } } }], registered);
  }
  const h = dispatchHarness();
  const desktop = { authorization: `Bearer ${await login(h)}`, 'idempotency-key': KEY };
  h.host.commands.set('approval.resolve', { ok: false, rejection: { code: 'internal', kind: 'guard', message: '坏了' } });
  const failed = response(await h.dispatcher.handle(request('POST', '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve', desktop, { answer: { kind: 'deny' } })));
  assert.equal(failed.status, 500);
  assert.match(JSON.stringify(failed.body), /"errorId":"err-\d+"/);
});

test('[E-14] 配置被拒（ConfigRejected，宿主按 invalid 回）是参数内容不合格：422（Z-411 第 4 条）', async () => {
  const h = dispatchHarness();
  const desktop = { authorization: `Bearer ${await login(h)}`, 'idempotency-key': KEY };
  h.host.commands.set('approval.resolve', { ok: false, rejection: { code: 'config.rejected', kind: 'invalid', message: '配置不合格', details: { field: 'limits.tokens' } } });
  const refused = response(await h.dispatcher.handle(request('POST', '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve', desktop, { answer: { kind: 'deny' } })));
  assert.deepEqual([refused.status, code({ kind: 'response', response: refused })], [422, 'config.rejected']);
});

test('[E-14] approval.already_resolved 的 details 要是 protocol 的 AlreadyResolvedDetails（08 第 7.3 节，Z-398）：不合格是宿主的缺陷，按 500 internal 回', async () => {
  const h = dispatchHarness();
  const desktop = { authorization: `Bearer ${await login(h)}`, 'idempotency-key': KEY };
  h.host.commands.set('approval.resolve', { ok: false, rejection: { code: 'approval.already_resolved', kind: 'guard', message: '已经处理过了', details: { resolution: { decision: 'deny' } } } });
  const failed = response(await h.dispatcher.handle(request('POST', '/api/v1/approvals/apr_01ARYZ6S41TSV4RRFFQ69G5FAV/resolve', desktop, { answer: { kind: 'deny' } })));
  assert.deepEqual([failed.status, code({ kind: 'response', response: failed })], [500, 'internal']);
  assert.match(JSON.stringify(failed.body), /"errorId":"err-\d+"/);
});

const SAVED = fakeSecret('saved');
const SAVED_SLOT = 'provider:deepseek' as const;
const savedOnly = { check: (text: string) => {
  const start = text.indexOf(SAVED);
  return start < 0 ? [] : [{ kind: 'stored' as const, slot: SAVED_SLOT, match: 'full' as const, start, end: start + SAVED.length }];
} };

test('[ST-1.5] 1.1 第 8 步：你写的文字里有已保存的密钥整条拒收，422 secret_in_text 只说字段；不交给宿主、不占幂等键；一分钟内合并成一条 secret.leak_blocked，不含值；存密钥本身不拦', async () => {
  const h = dispatchHarness({ secrets: savedOnly });
  const token = await login(h);
  const auth = (key: string) => ({ authorization: `Bearer ${token}`, 'idempotency-key': key });
  const task = (text: string) => ({ taskId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', request: text, workspace: 'ws', mode: { kind: 'adhoc' } });
  const first = response(await h.dispatcher.handle(request('POST', '/api/v1/tasks', auth(KEY), task(`用这个登录：${SAVED}`))));
  assert.deepEqual([first.status, code({ kind: 'response', response: first })], [422, 'secret_in_text']);
  assert.deepEqual((first.body as { error: { details?: unknown } }).error.details, { field: 'request' });
  const nested = response(await h.dispatcher.handle(request('POST', '/api/v1/agents/agt_01ARYZ6S41TSV4RRFFQ69G5FAV/instructions', auth('cmd_01ARYZ6S41TSV4RRFFQ69G5FAX'), { text: `改用 ${SAVED}` })));
  assert.deepEqual([nested.status, (nested.body as { error: { details?: unknown } }).error.details], [422, { field: 'text' }]);
  assert.equal(JSON.stringify([first.body, nested.body]).includes(SAVED), false, '错误体里不带值');
  const clean = response(await h.dispatcher.handle(request('POST', '/api/v1/tasks', auth(KEY), task('整理一下目录'))));
  assert.equal(clean.status, 200, '被拒的那次不占幂等键，同一个键换成干净的文字照常受理');
  const stored = response(await h.dispatcher.handle(request('PUT', `/api/v1/secrets/${SAVED_SLOT}`, auth('cmd_01ARYZ6S41TSV4RRFFQ69G5FAY'), { value: SAVED })));
  assert.equal(stored.status, 200, '存密钥本身不是“你写的文字”');
  assert.deepEqual(h.host.calls.map((call) => call.name), ['task.create', 'secret.set']);
  h.userText?.flush();
  const leaks = h.recorder.drafts.filter((draft) => draft.type === 'secret.leak_blocked');
  assert.deepEqual(leaks.map((draft) => [draft.actor, draft.data]), [[{ kind: 'system', module: 'gateway' }, { outlet: 'user_text', kind: 'stored', slot: SAVED_SLOT, producer: 'gateway', fieldPath: 'request', count: 2, firstAt: h.clock.now() }]]);
  assert.equal(JSON.stringify(h.recorder.drafts).includes(SAVED), false, '事件里不带值');
});
