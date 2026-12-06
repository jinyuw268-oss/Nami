// builtin.exec Incidents written (Section 4.4, 10): sandbox.denied The map, the back-tracking, back-stage process.started The process number in it is taken from the "started" mark.exited No before started.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Journal, ToolExecContext } from '@product/contracts';
import type { BlobRef, PluginId } from '@product/protocol';
import { FakeClock } from '@product/testkit';
import { ExecEvents } from '../src/plugin/events.js';
import { runDirectory } from '../src/sandbox/marker.js';
import { tempDir } from './support/fixtures.js';
import { deniedOf, eventsOf, fakeCore } from './support/proxy-fakes.js';

const REF: BlobRef = { hash: 'a'.repeat(64), size: 0, mime: 'text/plain' };

function rig(journal?: Pick<Journal, 'append'>, markerTries = 1) {
  const core = fakeCore();
  const data = tempDir('evt-data');
  const events = new ExecEvents({ journal: journal ?? core.journal, ids: core.ids, clock: new FakeClock(), log: core.log, dataDir: data.dir, markerTries });
  const agentId = core.ids.next('agt');
  const rootTaskId = core.ids.next('tsk');
  const toolCallId = core.ids.next('tcl');
  const assignmentId = core.ids.next('asg');
  const ctx = { agentId, rootTaskId, toolCallId, assignmentId } as ToolExecContext;
  return { core, events, data, ctx, agentId, toolCallId };
}

test('[06-4.4] reportDenials：每条记录一个 sandbox.denied，来源 os_log 记 os_report、inferred 记 exit_status，目标为空写 unknown；返回各条序号', async () => {
  const { core, events, data, ctx, agentId, toolCallId } = rig();
  try {
    const seqs = await events.reportDenials(ctx, [
      { op: 'write', target: '/some/where', via: 'os_log', at: 1 }, { op: 'read', target: '', via: 'inferred', at: 2 },
    ]);
    const written = await eventsOf(core.journal, 'sandbox.denied');
    assert.deepEqual(written.map((event) => event.seq), seqs);
    const [first, second] = written.map(deniedOf);
    assert.deepEqual([first?.op, first?.target, first?.detectedBy, second?.target, second?.detectedBy], ['write', '/some/where', 'os_report', 'unknown', 'exit_status']);
    assert.deepEqual(first?.subject, { kind: 'tool_call', toolCallId, agentId });
    assert.equal(written[0]?.corr, toolCallId);
    assert.deepEqual(await events.reportDenials(ctx, []), []);
  } finally { data.cleanup(); }
});

test('[06-4.4][Z-410] reportLate：结果定下以后才到的记录写成 sandbox.denied 并标 late: true，别的字段和及时的一样；写不成只记日志', async () => {
  const { core, events, data, ctx, toolCallId } = rig();
  try {
    events.reportLate(ctx, [{ op: 'read', target: '/late/one', via: 'os_log', at: 1 }]);
    events.reportLate(ctx, []);
    await events.idle();
    const written = (await eventsOf(core.journal, 'sandbox.denied')).map((event) => ({ event, data: deniedOf(event) }));
    assert.equal(written.length, 1);
    assert.deepEqual([written[0]?.data.late, written[0]?.data.target, written[0]?.data.detectedBy, written[0]?.event.corr], [true, '/late/one', 'os_report', toolCallId]);
    await events.reportDenials(ctx, [{ op: 'write', target: '/on/time', via: 'os_log', at: 2 }]);
    const onTime = (await eventsOf(core.journal, 'sandbox.denied')).map(deniedOf).find((entry) => entry.target === '/on/time');
    assert.equal(onTime?.late, undefined, '及时的不带 late');
  } finally { data.cleanup(); }
  const refusing: Pick<Journal, 'append'> = { append: () => Promise.reject(new Error('执行记录拒绝了')) };
  const failing = rig(refusing);
  try {
    failing.events.reportLate(failing.ctx, [{ op: 'write', target: '/x', via: 'os_log', at: 1 }]);
    await failing.events.idle();
  } finally { failing.data.cleanup(); }
  assert.equal(failing.core.log.at('error').length, 1);
});

test('[ST-1.7][Z-450] 被拦的读落在 exec.denyRead 的某一条里：sandbox.denied 带 denyReadEntry（设置里的原样）；写、读别处的不带；迟到的同样', async () => {
  const core = fakeCore();
  const data = tempDir('evt-deny');
  const asked: string[] = [];
  const events = new ExecEvents({
    journal: core.journal, ids: core.ids, clock: new FakeClock(), log: core.log, dataDir: data.dir, markerTries: 1,
    denyReadEntry: (target) => { asked.push(target); return target.startsWith('/h/.ssh/') ? '/h/.ssh' : undefined; },
  });
  const ctx = { agentId: core.ids.next('agt'), rootTaskId: core.ids.next('tsk'), toolCallId: core.ids.next('tcl') };
  try {
    await events.reportDenials(ctx, [
      { op: 'read', target: '/h/.ssh/id_ed25519', via: 'os_log', at: 1 },
      { op: 'write', target: '/h/.ssh/known_hosts', via: 'os_log', at: 2 },
      { op: 'read', target: '/h/notes.txt', via: 'os_log', at: 3 },
    ]);
    events.reportLate(ctx, [{ op: 'read', target: '/h/.ssh/config', via: 'os_log', at: 4 }]);
    await events.idle();
    const written = (await eventsOf(core.journal, 'sandbox.denied')).map(deniedOf);
    assert.deepEqual(written.map((denied) => [denied.target, denied.denyReadEntry]), [
      ['/h/.ssh/id_ed25519', '/h/.ssh'], ['/h/.ssh/known_hosts', undefined], ['/h/notes.txt', undefined], ['/h/.ssh/config', '/h/.ssh'],
    ]);
    assert.equal(written.filter((denied) => 'denyReadEntry' in denied).length, 2, '没命中就没有这一项');
    assert.deepEqual(asked, ['/h/.ssh/id_ed25519', '/h/notes.txt', '/h/.ssh/config'], '只拿读去比');
  } finally { data.cleanup(); }
});

test('[ST-1.8][Z-290] reportLeak：扫到本产品令牌的每一处写一条 secret.leak_blocked（child_env、product_token、producer exec），只写位置不写值，挂在那次调用上', async () => {
  const { core, events, data, agentId, toolCallId } = rig();
  try {
    await events.reportLeak({ kind: 'tool_call', toolCallId, agentId }, [{ kind: 'env', name: 'LEAKED' }, { kind: 'argv', index: 2 }]);
    const written = await eventsOf(core.journal, 'secret.leak_blocked');
    assert.deepEqual(written.map((event) => {
      const { firstAt: _firstAt, ...rest } = event.data as { firstAt: number };
      return [event.corr, event.scope.agentId, rest];
    }), [
      [toolCallId, agentId, { outlet: 'child_env', kind: 'product_token', producer: 'exec', fieldPath: 'env.LEAKED', count: 1 }],
      [toolCallId, agentId, { outlet: 'child_env', kind: 'product_token', producer: 'exec', fieldPath: 'argv[2]', count: 1 }],
    ]);
  } finally { data.cleanup(); }
  const refusing: Pick<Journal, 'append'> = { append: () => Promise.reject(new Error('执行记录拒绝了')) };
  const failing = rig(refusing);
  try {
    await failing.events.reportLeak({ kind: 'plugin', pluginId: 'ext.demo' as PluginId }, [{ kind: 'env', name: 'X' }]);
  } finally { failing.data.cleanup(); }
  assert.equal(failing.core.log.at('error').length, 1, '写不成只记日志，不挡“不启动”');
});

test('[06-4.4] 执行记录拒绝写入时：只记日志、返回空，命令的结果照常交回（没有记录就没有申请可发）', async () => {
  const refusing: Pick<Journal, 'append'> = { append: () => Promise.reject(new Error('执行记录拒绝了')) };
  const { core, events, data, ctx } = rig(refusing);
  try {
    assert.deepEqual(await events.reportDenials(ctx, [{ op: 'write', target: '/x', via: 'os_log', at: 1 }]), []);
  } finally { data.cleanup(); }
  assert.deepEqual(core.log.at('error').map((entry) => entry.msg), ['没能写下 sandbox.denied，这次拦截不转成申请']);
});

test('[06-3.3] 后台进程：started 里的 pid 取自“已启动”标记；exited 排在 started 之后，带 reason、output、reaped、leftovers', async () => {
  const { core, events, data, agentId, toolCallId } = rig();
  try {
    const runId = core.ids.next('run');
    const processId = core.ids.next('prc');
    fs.mkdirSync(runDirectory(data.dir, runId), { recursive: true });
    fs.writeFileSync(path.join(runDirectory(data.dir, runId), 'started.json'), JSON.stringify({ v: 1, runId, pid: 4242, startedAt: 1 }));
    events.reporter.started({ processId, agentId, toolCallId, runId, name: 'watcher', command: 'node watch.js', sandbox: 'enforce' });
    events.reporter.exited({ processId, exitCode: null, signal: 'SIGTERM', reason: 'stopped', output: REF, leftovers: [{ pid: 9, command: 'child' }], reaped: 2 });
    await events.idle();
    const written = (await eventsOf(core.journal, 'computer.process_started')).concat(await eventsOf(core.journal, 'computer.process_exited')).sort((a, b) => a.seq - b.seq);
    assert.deepEqual(written.map((event) => event.type), ['computer.process_started', 'computer.process_exited']);
    const [started, exited] = written;
    const began = started?.data as { pid: number; sandbox: string };
    assert.deepEqual([began.pid, began.sandbox], [4242, 'enforce']);
    const ended = exited?.data as { reason: string; reaped: number; leftovers: unknown[]; output: BlobRef };
    assert.deepEqual([ended.reason, ended.reaped, ended.leftovers.length], ['stopped', 2, 1]);
    assert.equal(exited?.corr, toolCallId);
  } finally { data.cleanup(); }
});

test('[06-3.3] 标记等不到（进程已结束、运行目录已清）：pid 填 0，事件照写，不拖住后面的 exited', async () => {
  const { core, events, data, agentId, toolCallId } = rig();
  try {
    const processId = core.ids.next('prc');
    events.reporter.started({ processId, agentId, toolCallId, runId: core.ids.next('run'), name: 'quick', command: 'true', sandbox: 'none' });
    events.reporter.exited({ processId, exitCode: 0, signal: null, reason: 'exited', output: REF, leftovers: [], reaped: 0 });
    await events.idle();
    const [started] = await eventsOf(core.journal, 'computer.process_started');
    assert.equal((started?.data as { pid: number }).pid, 0);
    assert.equal((await eventsOf(core.journal, 'computer.process_exited')).length, 1);
  } finally { data.cleanup(); }
});
