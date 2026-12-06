import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Admitter, type Admission } from '../src/proxy/admission.js';
import { DenialLog } from '../src/proxy/events.js';
import { HoldTable } from '../src/proxy/hold.js';
import { ProxyRuns } from '../src/proxy/runs.js';
import type { HostResolver } from '../src/proxy/types.js';
import { eventsOf, fakeCore, must, resolvedOf, waitFor } from './support/proxy-fakes.js';

// Section 4.3, 10 SR-18: Can a connection be connected, or which address? This layer is netless: the function of the infusion, the determination and approval of the false, or even the failure to go above.

function setup(options: { resolve?: HostResolver; netAllowAll?: boolean } = {}): ReturnType<typeof fakeCore> & {
  admitter: Admitter; runs: ProxyRuns; begin(): ReturnType<ProxyRuns['begin']>; owner(): ReturnType<ProxyRuns['ownerOf']>; table: HoldTable;
} {
  const core = fakeCore();
  const background: Promise<void>[] = [];
  const runs = new ProxyRuns();
  const agentId = core.ids.next('agt');
  const rootTaskId = core.ids.next('tsk');
  const denials = new DenialLog({ ids: core.ids, journal: core.journal, log: core.log });
  const table = new HoldTable({ denials, policy: core.policy, log: core.log, spawn: (task) => { background.push(task); } });
  const deps = {
    ids: core.ids, journal: core.journal, policy: core.policy, identify: () => undefined, log: core.log,
    ...(options.resolve === undefined ? {} : { resolve: options.resolve }),
    ...(options.netAllowAll === true ? { netAllowAll: () => true } : {}),
  };
  return {
    ...core, runs, table, admitter: new Admitter({ deps, denials, holds: table }),
    begin: () => runs.begin({ agentId, rootTaskId, runId: core.ids.next('run'), toolCallId: core.ids.next('tcl') }),
    owner: () => runs.ownerOf(agentId, rootTaskId),
  };
}

const table = (answers: Record<string, readonly string[]>): HostResolver & { calls: string[] } => {
  const calls: string[] = [];
  return Object.assign((host: string) => { calls.push(host); const found = answers[host]; return found === undefined ? Promise.reject(new Error('ENOTFOUND')) : Promise.resolve(found); }, { calls });
};

const attempt = (s: ReturnType<typeof setup>, host: string, port = 443, gone: AbortSignal = new AbortController().signal): Parameters<Admitter['admit']>[0] =>
  ({ owner: s.owner(), scheme: 'https', host, port, gone });
const go = (addresses: string[]): Admission => ({ verdict: 'go', addresses });

test('[SR-18] Admitter：域名只解析一次，候选地址规范化、去重后逐个交给 05；放行的地址留作回退，主机名计入每次运行的联网记录', async () => {
  const resolve = table({ 'files.test': ['::ffff:127.0.0.1', '127.0.0.1', '::1'] });
  const s = setup({ resolve });
  s.policy.decide = (query) => (query.resolved === '::1' ? 'deny' : 'allow');
  const first = s.begin();
  const second = s.begin();
  assert.deepEqual(await s.admitter.admit(attempt(s, 'files.test')), go(['127.0.0.1']));
  assert.deepEqual(resolve.calls, ['files.test']);
  assert.deepEqual(s.policy.queries.map((query) => query.resolved), ['127.0.0.1', '::1']);
  assert.deepEqual([first.hosts(), second.hosts()], [['files.test'], ['files.test']]);
  assert.deepEqual(s.policy.queries[0], {
    agentId: s.owner().agentId, rootTaskId: s.owner().rootTaskId, channel: 'proxy', scheme: 'https', host: 'files.test', port: 443, resolved: '127.0.0.1',
  });
});

test('[SR-18] Admitter：IP 字面量不经解析器；第一个地址被拒绝就拒绝，不看后面的；写 sandbox.denied（held=false）', async () => {
  const resolve = table({ 'dual.test': ['127.0.0.1', '::1'] });
  const s = setup({ resolve });
  s.policy.decide = (query) => (query.resolved === '127.0.0.1' ? 'deny' : 'allow');
  const run = s.begin();
  assert.deepEqual(await s.admitter.admit(attempt(s, '203.0.113.5')), go(['203.0.113.5']));
  assert.deepEqual(resolve.calls, []);
  assert.deepEqual(await s.admitter.admit(attempt(s, 'dual.test')), { verdict: 'refuse', reason: 'denied' });
  assert.deepEqual(s.policy.queries.slice(1).map((query) => query.resolved), ['127.0.0.1']);
  const [event] = await eventsOf(s.journal, 'sandbox.denied');
  assert.equal(must(event, '拦截事件').corr, run.run.toolCallId);
  assert.deepEqual(run.hosts(), ['203.0.113.5']);
});

test('[06-4.3] Admitter：解析失败、解析结果一个能用的也没有、解析的时候客户端走了：都不问 05', async () => {
  const s = setup({ resolve: table({ junk: ['not-an-address', 'fe80::1%en0'] }) });
  s.begin();
  assert.deepEqual(await s.admitter.admit(attempt(s, 'nowhere.test')), { verdict: 'refuse', reason: 'dns' });
  assert.deepEqual(await s.admitter.admit(attempt(s, 'junk')), { verdict: 'refuse', reason: 'dns' });
  const gone = new AbortController();
  const pending = s.admitter.admit(attempt(s, 'junk', 443, gone.signal));
  gone.abort();
  await pending;
  assert.deepEqual(s.policy.queries, []);
  assert.equal(s.log.at('info').length >= 2, true);
});

test('[06-4.3] Admitter：先问 → 挂起，批准后只连判过的那一个地址；同站的后续连接并进同一条记录，只发一次审批', async () => {
  const resolve = table({ 'files.test': ['203.0.113.7'] });
  const s = setup({ resolve });
  s.policy.decide = () => 'ask';
  const run = s.begin();
  const first = s.admitter.admit(attempt(s, 'files.test'));
  const asked = await s.policy.intercepted();
  const second = s.admitter.admit(attempt(s, 'files.test'));
  await waitFor('第二条并进来', () => s.table.list()[0]?.connections === 2);
  assert.deepEqual(resolve.calls, ['files.test'], '并进去的连接不再解析');
  assert.equal(s.policy.interceptions.length, 1);
  assert.deepEqual(run.hosts(), [], '批准之前不记');
  s.policy.approve(asked);
  assert.deepEqual(await Promise.all([first, second]), [go(['203.0.113.7']), go(['203.0.113.7'])]);
  assert.deepEqual(run.hosts(), ['files.test']);
  assert.deepEqual((await eventsOf(s.journal, 'sandbox.denial_resolved')).map((event) => resolvedOf(event).outcome), ['allowed']);
});

test('[06-4.3] Admitter：先问被拒绝 → 拒绝（declined）；没有正在运行的命令，拒绝和先问都没有地方可归，按拒绝（no_run），不写事件、不发审批', async () => {
  const s = setup({ resolve: table({ 'files.test': ['203.0.113.7'] }) });
  s.policy.decide = () => 'ask';
  assert.deepEqual(await s.admitter.admit(attempt(s, 'files.test')), { verdict: 'refuse', reason: 'no_run' });
  s.policy.decide = () => 'deny';
  assert.deepEqual(await s.admitter.admit(attempt(s, 'files.test')), { verdict: 'refuse', reason: 'no_run' });
  assert.deepEqual(s.policy.interceptions, []);
  assert.deepEqual(await eventsOf(s.journal, 'sandbox.denied'), []);
  s.begin();
  s.policy.decide = () => 'ask';
  const pending = s.admitter.admit(attempt(s, 'files.test'));
  s.policy.decline(await s.policy.intercepted());
  assert.deepEqual(await pending, { verdict: 'refuse', reason: 'declined' });
});

test('[06-4.3] Admitter：“命令访问公网网站不再逐个问”打开时，公网地址上的“先问”当放行；本机和内网地址照旧先问；“拒绝”照拒', async () => {
  const s = setup({ netAllowAll: true, resolve: table({ pub: ['203.0.113.7'], 'public.test': ['93.184.216.34'], lan: ['10.1.2.3'], me: ['127.0.0.1'] }) });
  s.begin();
  s.policy.decide = () => 'ask';
  assert.deepEqual(await s.admitter.admit(attempt(s, 'public.test')), go(['93.184.216.34']));
  const waiting = s.admitter.admit(attempt(s, 'lan'));
  const askedLan = await s.policy.intercepted();
  s.policy.decline(askedLan);
  assert.deepEqual(await waiting, { verdict: 'refuse', reason: 'declined' });
  const local = s.admitter.admit(attempt(s, 'me'));
  s.policy.decline(await s.policy.intercepted(2));
  assert.deepEqual(await local, { verdict: 'refuse', reason: 'declined' });
  s.policy.decide = () => 'deny';
  assert.deepEqual(await s.admitter.admit(attempt(s, 'public.test')), { verdict: 'refuse', reason: 'denied' });
});

test('[06-4.3] Admitter：decideSite 出错、回 handover，都按拒绝，不放行', async () => {
  const s = setup({ resolve: table({ 'files.test': ['203.0.113.7'] }) });
  const run = s.begin();
  s.policy.failDecide = true;
  assert.deepEqual(await s.admitter.admit(attempt(s, 'files.test')), { verdict: 'refuse', reason: 'denied' });
  assert.equal(s.log.at('error').length, 1);
  s.policy.failDecide = false;
  s.policy.decide = () => 'handover';
  assert.deepEqual(await s.admitter.admit(attempt(s, 'files.test')), { verdict: 'refuse', reason: 'denied' });
  assert.equal((await eventsOf(s.journal, 'sandbox.denied')).length, 2);
  assert.deepEqual(run.hosts(), []);
});
