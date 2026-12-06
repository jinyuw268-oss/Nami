import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { FakeClock, processRegistry } from '../../src/core/index.js';
import { killWhen, type FactsSource } from '../../src/journal/index.js';

interface Ev { seq: number; type: string }

function growingSource(): { source: FactsSource<Ev>; push(type: string): void; closed: () => boolean } {
  const rows: Ev[] = [];
  let closed = false;
  return {
    source: {
      read: ({ afterSeq, limit }) => rows.filter((row) => row.seq > afterSeq).slice(0, limit).map((row) => ({ seq: row.seq, event: { ok: true as const, value: row } })),
      close: () => { closed = true; },
    },
    push: (type) => { rows.push({ seq: rows.length + 1, type }); },
    closed: () => closed,
  };
}

function recordingTarget(): { kill(signal: NodeJS.Signals): boolean; signals: NodeJS.Signals[] } {
  const signals: NodeJS.Signals[] = [];
  return { signals, kill: (signal) => { signals.push(signal); return true; } };
}

test('[1-8] killWhen：盯着事实库，看到匹配的那条才发 SIGKILL，交回那条事件并关掉读取器', async () => {
  const clock = new FakeClock();
  const facts = growingSource();
  const target = recordingTarget();
  facts.push('service.started');
  const done = killWhen('tool.call_started', target, { open: () => facts.source, clock });
  await clock.advance(50);
  assert.deepEqual(target.signals, []);
  facts.push('model.call_started');
  facts.push('tool.call_started');
  await clock.advance(50);
  assert.deepEqual(await done, { seq: 3, type: 'tool.call_started' });
  assert.deepEqual(target.signals, ['SIGKILL']);
  assert.equal(facts.closed(), true);
});

test('[1-8] killWhen：事实文件还没建出来时下一轮再打开；可以用函数匹配、改发 SIGTERM、跳过 afterSeq 之前的', async () => {
  const clock = new FakeClock();
  const facts = growingSource();
  const target = recordingTarget();
  let tries = 0;
  const open = (): FactsSource<Ev> => {
    tries += 1;
    if (tries === 1) throw new Error('数据目录里没有事实文件');
    return facts.source;
  };
  facts.push('approval.requested');
  const done = killWhen((e) => e.type === 'approval.requested', target, { open, clock, signal: 'SIGTERM', afterSeq: 1 });
  await clock.advance(50);
  await clock.advance(50);
  assert.deepEqual(target.signals, []);
  facts.push('approval.requested');
  await clock.advance(50);
  assert.deepEqual(await done, { seq: 2, type: 'approval.requested' });
  assert.deepEqual(target.signals, ['SIGTERM']);
  assert.ok(tries >= 2);
});

test('[1-8] killWhen：事实文件在、表还没建好时第一次读抛错，关掉读取器下一轮重开；读通过一次以后再抛就照抛', async () => {
  const clock = new FakeClock();
  const facts = growingSource();
  const target = recordingTarget();
  let opened = 0;
  let closed = 0;
  const open = (): FactsSource<Ev> => {
    opened += 1;
    const notYet = opened === 1;
    return {
      read: (range) => { if (notYet) throw new Error('no such table: events'); return facts.source.read(range); },
      close: () => { closed += 1; },
    };
  };
  facts.push('tool.call_started');
  const done = killWhen('tool.call_started', target, { open, clock });
  await clock.advance(50);
  assert.deepEqual(await done, { seq: 1, type: 'tool.call_started' });
  assert.equal(opened, 2);
  assert.equal(closed, 2, '没建好的那个也关了');

  let reads = 0;
  const flaky: FactsSource<Ev> = {
    read: (range) => { reads += 1; if (reads > 1) throw new Error('磁盘读坏了'); return facts.source.read({ ...range, afterSeq: 1 }); },
    close: () => undefined,
  };
  const broken = assert.rejects(killWhen('x', target, { open: () => flaky, clock }), /磁盘读坏了/);
  await clock.advance(50);
  await broken;
});

test('[1-8] killWhen：取消后不再发信号，以取消原因拒绝；读到还原不成的行直接报错', async () => {
  const clock = new FakeClock();
  const facts = growingSource();
  const target = recordingTarget();
  const abort = new AbortController();
  const done = killWhen('x', target, { open: () => facts.source, clock, abort: abort.signal });
  abort.abort(new Error('测试结束'));
  await assert.rejects(done, /测试结束/);
  assert.deepEqual(target.signals, []);
  assert.equal(facts.closed(), true);

  const broken: FactsSource<Ev> = { read: () => [{ seq: 1, event: { ok: false, issues: [{ path: 'type', message: '缺' }] } }], close: () => undefined };
  await assert.rejects(killWhen('x', target, { open: () => broken, clock }), /第 1 条.*type：缺/);
});

test('[1-8] killWhen：真进程收到 SIGKILL 退出', async () => {
  const clock = new FakeClock();
  const facts = growingSource();
  const child = processRegistry.add(spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }), '闲着的子进程');
  const exited = once(child, 'exit');
  facts.push('tool.call_started');
  const done = killWhen('tool.call_started', child, { open: () => facts.source, clock });
  await clock.advance(50);
  await done;
  const [code, signal] = await exited;
  assert.deepEqual([code, signal], [null, 'SIGKILL']);
  processRegistry.assertAllExited();
});
