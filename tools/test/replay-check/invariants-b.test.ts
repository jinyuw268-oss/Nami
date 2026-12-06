// I-01, I-03, I-21: good record is over; each variation is given only the one, the serial number is correct (11 § 6.3).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { discoverInvariants } from '../../replay-check/invariant.js';
import type { Mutation } from '../../replay-check/mutate.js';
import { loadRecord } from '../../replay-check/record.js';
import { runVerify } from '../../replay-check/verify.js';
import { goodRecord, runOf, writeDataDir, writeExport } from './support.js';

const IDS = ['I-01', 'I-03', 'I-21'];
const SRC = new URL('../../replay-check/src/', import.meta.url);
const MAIN = fileURLToPath(new URL('../../replay-check/main.js', import.meta.url));
const checks = await discoverInvariants(fileURLToPath(new URL('invariants/', SRC)));

async function mutationsOf(id: string): Promise<readonly Mutation[]> {
  const loaded = (await import(new URL(`mutations/${id}.js`, SRC).href)) as { mutations: readonly Mutation[] };
  return loaded.mutations;
}

test('[I-01] [I-03] [I-21] 好记录：命令行 verify 退出码 0，三条都是 pass', () => {
  const run = spawnSync(process.execPath, [MAIN, 'verify', writeExport(goodRecord(8)), '--invariants', IDS.join(',')], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /REPLAY-CHECK verify PASS invariants=3 pass=3/);
});

for (const id of IDS) {
  test(`[${id}] 每个变异只报 ${id}，序号准确；命令行退出码 1`, async () => {
    const mutations = await mutationsOf(id);
    assert.ok(mutations.length > 0);
    for (const mutation of mutations) {
      const bad = mutation.apply(goodRecord(8));
      const dir = writeExport(bad.events);
      const report = await runVerify({ source: { kind: 'export', path: dir }, mode: 'final', selection: IDS }, checks);
      const failing = report.invariants.filter((i) => i.status !== 'pass');
      assert.deepEqual(failing.map((i) => i.id), [id], mutation.name);
      assert.deepEqual(failing[0]?.violations.map((v) => v.seq), [bad.at], mutation.name);
      const run = spawnSync(process.execPath, [MAIN, 'verify', dir, '--invariants', IDS.join(',')], { encoding: 'utf8' });
      assert.equal(run.status, 1, mutation.name);
    }
  });
}

async function violations(dir: string): Promise<number[]> {
  const report = await runVerify({ source: { kind: 'export', path: dir }, mode: 'final', selection: ['I-01'] }, checks);
  return report.invariants[0]?.violations.map((v) => v.seq) ?? [];
}

test('[I-01] 尾部被截掉：链本身完整，但这一段的 lastHash 和序号范围对不上', async () => {
  const events = goodRecord(6);
  const dir = writeExport(events.slice(0, -1), { runs: [{ seqRange: [1, 6], prevHash: '', lastHash: events.at(-1)?.hash }] });
  assert.deepEqual(await violations(dir), [5]);
});

test('[I-01] 不从第 1 条开始的导出：按这一段的 prevHash 从第一条核起，照样过', async () => {
  const events = goodRecord(6);
  assert.deepEqual(await violations(writeExport(events.slice(3), { runs: [runOf(events.slice(3), events[2]?.hash)] })), []);
});

test('[I-01] prevHash：部分导出给错的报第一条，部分导出没给、从头导出却给了都报清单', async () => {
  const events = goodRecord(6);
  const tail = events.slice(3);
  assert.deepEqual(await violations(writeExport(tail, { runs: [runOf(tail, events[1]?.hash)] })), [4]);
  assert.deepEqual(await violations(writeExport(tail)), [4]);
  assert.deepEqual(await violations(writeExport(events, { runs: [runOf(events, events[0]?.hash)] })), [1]);
});

test('[I-01] 按根任务筛选的导出逐段核（Z-275）：段与段之间缺的记录不算违规，段内照样核链', async () => {
  const events = goodRecord(8);
  const first = events.slice(0, 3);
  const second = events.slice(5);
  const filtered = { rootTaskIds: [`tsk_${'1'.padStart(26, '0')}`], runs: [runOf(first), runOf(second, events[4]?.hash)] };
  assert.deepEqual(await violations(writeExport([...first, ...second], filtered)), []);
  const wrongPrev = { ...filtered, runs: [runOf(first), runOf(second, events[3]?.hash)] };
  assert.deepEqual(await violations(writeExport([...first, ...second], wrongPrev)), [6]);
});

test('[I-01] 段的清单本身：不筛选却有两段、段乱序（只报清单，不再逐段核）、中间一段的 lastHash 不符、有事件不在任何一段里，都报出', async () => {
  const events = goodRecord(8);
  const first = events.slice(0, 3);
  const second = events.slice(5);
  const both = [...first, ...second];
  assert.deepEqual(await violations(writeExport(both, { runs: [runOf(first), runOf(second, events[4]?.hash)] })), [6]);
  const root = [`tsk_${'1'.padStart(26, '0')}`];
  assert.deepEqual(await violations(writeExport(both, { rootTaskIds: root, runs: [runOf(second, events[4]?.hash), runOf(first)] })), [1]);
  const badLast = { ...runOf(first), lastHash: events[0]?.hash };
  assert.deepEqual(await violations(writeExport(both, { rootTaskIds: root, runs: [badLast, runOf(second, events[4]?.hash)] })), [3]);
  assert.deepEqual(await violations(writeExport(both, { rootTaskIds: root, runs: [runOf(first)] })), [6]);
});

test('[I-01] 数据目录来源：给人看的输出写明来源是数据目录、没有 manifest', () => {
  const run = spawnSync(process.execPath, [MAIN, 'verify', '--data-dir', writeDataDir(goodRecord(3)), '--invariants', 'I-01'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^SOURCE data_dir .*没有 manifest/m);
});

test('[I-01] 数据目录：缺触发器的分段报出来', () => {
  const loaded = loadRecord({ kind: 'data_dir', path: writeDataDir(goodRecord(3)) }, 'final');
  assert.ok(loaded.ok);
  const invariant = checks.get('I-01');
  assert.ok(invariant);
  assert.deepEqual(invariant.check(loaded.record)?.violations, []);
  const outcome = invariant.check({ ...loaded.record, missingTriggers: [{ segment: 'journal-000001.db', triggers: ['events_no_update'] }] });
  assert.match(outcome?.violations[0]?.message ?? '', /journal-000001\.db.*events_no_update/);
});
