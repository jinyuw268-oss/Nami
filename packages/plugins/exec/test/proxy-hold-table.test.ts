import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DenialLog } from '../src/proxy/events.js';
import { HoldTable, type HoldVerdict } from '../src/proxy/hold.js';
import { ProxyRuns } from '../src/proxy/runs.js';
import { deniedOf, eventsOf, fakeCore, must, resolvedOf, waitFor } from './support/proxy-fakes.js';

// Section 4.3: Hanging up the life of the record -- 05, answering (Lay, Refuse, Disable), hanging up the connection, leaving the running behind, starting with the running, ending each.

function setup(): ReturnType<typeof fakeCore> & {
  table: HoldTable; runs: ProxyRuns; agentId: ReturnType<ProxyRuns['ownerOf']>['agentId']; rootTaskId: ReturnType<ProxyRuns['ownerOf']>['rootTaskId']; settled(): Promise<unknown>;
  start(): ReturnType<ProxyRuns['begin']>;
} {
  const core = fakeCore();
  const background = new Set<Promise<void>>();
  const denials = new DenialLog({ ids: core.ids, journal: core.journal, log: core.log });
  const table = new HoldTable({ denials, policy: core.policy, log: core.log, spawn: (task) => { background.add(task); } });
  const runs = new ProxyRuns();
  const agentId = core.ids.next('agt');
  const rootTaskId = core.ids.next('tsk');
  return {
    ...core, table, runs, agentId, rootTaskId, settled: () => Promise.allSettled([...background]),
    start: () => runs.begin({ agentId, rootTaskId, runId: core.ids.next('run'), toolCallId: core.ids.next('tcl') }),
  };
}

const open = (s: ReturnType<typeof setup>, run: ReturnType<ReturnType<typeof setup>['start']>): ReturnType<HoldTable['open']> =>
  s.table.open({ owner: s.runs.ownerOf(s.agentId, s.rootTaskId), host: 'files.test', port: 443, address: '203.0.113.7' }, run.run);
const waitingOn = (verdict: Promise<HoldVerdict>): { settled(): boolean; verdict: Promise<HoldVerdict> } => {
  let done = false;
  return { settled: () => done, verdict: verdict.then((value) => { done = true; return value; }) };
};

test('[06-4.3] HoldTable：开一条记录，写 sandbox.denied（held=true）、把拦截交给 05；批准后连接得到“放行”，记 allowed 并带审批号；记录随之清掉', async () => {
  const s = setup();
  const run = s.start();
  const hold = open(s, run);
  const waiter = waitingOn(s.table.join(hold, new AbortController().signal));
  const asked = await s.policy.intercepted();
  const [event] = await eventsOf(s.journal, 'sandbox.denied');
  assert.equal(asked.record.kind === 'sandbox' ? asked.record.seq : 0, must(event, '拦截事件').seq);
  assert.equal(deniedOf(must(event, '拦截事件')).held, true);
  assert.deepEqual(s.table.list(), [{ host: 'files.test', port: 443, address: '203.0.113.7', connections: 1 }]);
  assert.equal(waiter.settled(), false);
  s.policy.approve(asked);
  assert.deepEqual(await waiter.verdict, { kind: 'allowed' });
  const [resolved] = await eventsOf(s.journal, 'sandbox.denial_resolved');
  assert.deepEqual(resolvedOf(must(resolved, '结果事件')), { denialId: deniedOf(must(event, '拦截事件')).denialId, outcome: 'allowed', approvalId: asked.approvalId });
  assert.deepEqual(s.table.list(), []);
});

test('[06-4.3] HoldTable：拒绝 → 拒绝（declined，记 denied）；05 作废（aborted）→ abandoned，不再通知 05；放行类的直接回话也认', async () => {
  const s = setup();
  const run = s.start();
  const declined = open(s, run);
  const waitDeclined = s.table.join(declined, new AbortController().signal);
  s.policy.decline(await s.policy.intercepted(1));
  assert.deepEqual(await waitDeclined, { kind: 'refused', reason: 'declined' });
  const aborted = s.table.open({ owner: s.runs.ownerOf(s.agentId, s.rootTaskId), host: 'other.test', port: 443, address: '203.0.113.8' }, run.run);
  const waitAborted = s.table.join(aborted, new AbortController().signal);
  s.policy.abort(await s.policy.intercepted(2));
  assert.deepEqual(await waitAborted, { kind: 'refused', reason: 'abandoned' });
  assert.deepEqual(s.policy.abandoned, []);
  s.policy.immediate = 'allow';
  const direct = s.table.open({ owner: s.runs.ownerOf(s.agentId, s.rootTaskId), host: 'third.test', port: 443, address: '203.0.113.9' }, run.run);
  assert.deepEqual(await s.table.join(direct, new AbortController().signal), { kind: 'allowed' });
  assert.deepEqual((await eventsOf(s.journal, 'sandbox.denial_resolved')).map((event) => resolvedOf(event).outcome), ['denied', 'abandoned', 'allowed']);
});

test('[06-4.3] HoldTable：挂着的连接一条条走，最后一条走了才记 abandoned 并通知 05 作废；没走完时记录留着', async () => {
  const s = setup();
  const run = s.start();
  const hold = open(s, run);
  const first = new AbortController();
  const second = new AbortController();
  void s.table.join(hold, first.signal); // This one after the connection.Promise No one's waiting: when the record is scrapped, it ends with a "no"
  void s.table.join(hold, second.signal); // Ibid.
  const asked = await s.policy.intercepted();
  first.abort();
  assert.equal(s.table.list()[0]?.connections, 1);
  assert.deepEqual(s.policy.abandoned, []);
  second.abort();
  await waitFor('通知 05 作废', () => s.policy.abandoned.length === 1);
  const [event] = await eventsOf(s.journal, 'sandbox.denied');
  assert.deepEqual(s.policy.abandoned, [{ denialId: deniedOf(must(event, '拦截事件')).denialId }]);
  assert.deepEqual((await eventsOf(s.journal, 'sandbox.denial_resolved')).map((event) => resolvedOf(event).outcome), ['abandoned']);
  assert.equal(asked.approvalId.startsWith('apr_'), true);
  assert.deepEqual(s.table.list(), []);
  await s.settled();
});

test('[06-4.3] HoldTable：开始时在跑的几次运行都结束了才记 abandoned；只结束一部分不动', async () => {
  const s = setup();
  const first = s.start();
  const second = s.start();
  const hold = open(s, first);
  const waiter = s.table.join(hold, new AbortController().signal);
  await s.policy.intercepted();
  first.end();
  for (let turn = 0; turn < 50; turn += 1) await new Promise<void>((next) => { setImmediate(next); });
  assert.equal(s.table.list().length, 1, '还有一次在跑');
  second.end();
  assert.deepEqual(await waiter, { kind: 'refused', reason: 'abandoned' });
  assert.equal(s.policy.abandoned.length, 1);
});

test('[06-4.3] HoldTable：写 sandbox.denied 的时候连接就走光了：等记录写好再记 abandoned，05 一次也没被打扰', async () => {
  const s = setup();
  const run = s.start();
  const writing = s.journal.hold('sandbox.denied');
  const hold = open(s, run);
  const gone = new AbortController();
  const waiter = s.table.join(hold, gone.signal);
  await writing;
  gone.abort();
  s.journal.release();
  assert.deepEqual(await waiter, { kind: 'refused', reason: 'abandoned' });
  await s.settled();
  assert.deepEqual(s.policy.interceptions, []);
  assert.deepEqual(s.policy.abandoned, []);
  assert.deepEqual((await eventsOf(s.journal, 'sandbox.denial_resolved')).map((event) => resolvedOf(event).outcome), ['abandoned']);
});

test('[06-4.3] HoldTable：05 处理拦截时出错，或 sandbox.denied 写不成，都按拒绝处理（failed）、日志记一笔', async () => {
  const s = setup();
  const run = s.start();
  s.policy.failIntercept = true;
  assert.deepEqual(await s.table.join(open(s, run), new AbortController().signal), { kind: 'refused', reason: 'failed' });
  assert.equal(s.log.at('error').length, 1);
  s.policy.failIntercept = false;
  s.journal.failNext(new Error('写不进去'));
  const hold = s.table.open({ owner: s.runs.ownerOf(s.agentId, s.rootTaskId), host: 'again.test', port: 443, address: '203.0.113.9' }, run.run);
  assert.deepEqual(await s.table.join(hold, new AbortController().signal), { kind: 'refused', reason: 'failed' });
  assert.deepEqual(s.policy.interceptions, []);
});

test('[06-4.3] HoldTable.join：这条连接已经断了就不计数、直接 abandoned；abandonAll 把还挂着的都作废', async () => {
  const s = setup();
  const run = s.start();
  const hold = open(s, run);
  const gone = AbortSignal.abort();
  assert.deepEqual(await s.table.join(hold, gone), { kind: 'refused', reason: 'abandoned' });
  assert.equal(hold.connections, 0);
  const waiter = s.table.join(hold, new AbortController().signal);
  await s.policy.intercepted();
  await s.table.abandonAll();
  assert.deepEqual(await waiter, { kind: 'refused', reason: 'abandoned' });
  assert.equal(s.policy.abandoned.length, 1);
});
