import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseVerifyArgs } from '../../replay-check/args.js';
import { INVARIANTS, INVARIANTS_VERSION } from '../../replay-check/invariants.js';
import { buildVerifyReport, exitCodeOf, formatVerifyReport, type VerifyInput } from '../../replay-check/verify-report.js';

const input: VerifyInput = {
  kind: 'export', path: 'out/tmp/x', manifestHash: 'a'.repeat(64), seqRange: [1, 40], events: 40, catalogVersion: 'c1', projectionVersion: 'p1',
};

test('[I-01] 不变量表：27 条，编号连续，起检阶段按 01 第 10 节，阶段 1 恰是 12 章 P1-11 列的 15 条', () => {
  assert.equal(INVARIANTS_VERSION, '4');
  assert.deepEqual(INVARIANTS.map((i) => i.id), Array.from({ length: 27 }, (_, k) => `I-${String(k + 1).padStart(2, '0')}`));
  const stage = (n: number): string[] => INVARIANTS.filter((i) => i.fromStage === n).map((i) => i.id);
  assert.deepEqual(stage(1), ['I-01', 'I-02', 'I-03', 'I-04', 'I-05', 'I-07', 'I-08', 'I-09', 'I-10', 'I-11', 'I-17', 'I-18', 'I-20', 'I-21', 'I-22']);
  assert.deepEqual(stage(2), ['I-06', 'I-14', 'I-15', 'I-19', 'I-25', 'I-26']);
  assert.deepEqual(stage(4), ['I-12', 'I-13', 'I-23', 'I-24']);
  assert.deepEqual(stage(8), ['I-16', 'I-27']);
});

test('[I-03] 报告：有违规记 fail，查了没碰到记 not_applicable，查过没问题记 pass；有 fail 整体 fail、退出码 1', () => {
  const report = buildVerifyReport({
    input, selection: ['I-03', 'I-12', 'I-21'],
    outcomes: {
      'I-03': { checked: 0, violations: [] },
      'I-12': { checked: 0, violations: [] },
      'I-21': { checked: 40, violations: [{ seq: 7, message: 'ts 倒退：6000 → 5000', basis: [6, 7] }] },
    },
  });
  assert.deepEqual(report.invariants.map((i) => [i.id, i.status, i.checked]), [['I-03', 'not_applicable', 0], ['I-12', 'not_applicable', 0], ['I-21', 'fail', 40]]);
  assert.equal(report.result, 'fail');
  assert.equal(exitCodeOf(report), 1);
  assert.deepEqual(
    { tool: report.tool, command: report.command, version: report.version, invariantsVersion: report.invariantsVersion, input: report.input },
    { tool: 'replay-check', command: 'verify', version: 1, invariantsVersion: '4', input },
  );
});

test('[I-17] 报告：没跑的记 not_checked，算失败；起检阶段晚于 --stage 的记 not_due，不算失败', () => {
  const report = buildVerifyReport({
    input, selection: ['I-06', 'I-17', 'I-21'], stage: 1,
    outcomes: { 'I-21': { checked: 40, violations: [] }, 'I-06': { checked: 3, violations: [{ seq: 9, message: 'x', basis: [] }] } },
  });
  assert.deepEqual(report.invariants.map((i) => [i.id, i.fromStage, i.status]), [['I-06', 2, 'not_due'], ['I-17', 1, 'not_checked'], ['I-21', 1, 'pass']]);
  assert.equal(report.result, 'fail');
  const ok = buildVerifyReport({ input, selection: ['I-06', 'I-21'], stage: 1, outcomes: { 'I-21': { checked: 40, violations: [] } } });
  assert.equal(ok.result, 'pass');
  assert.equal(exitCodeOf(ok), 0);
});

test('[I-01] 报告：工具出错记 error、退出码 2；给人看的输出每处违规一行，末行是总结', () => {
  const broken = buildVerifyReport({ input, selection: ['I-01'], outcomes: {}, error: '读不了 events.jsonl' });
  assert.equal(broken.result, 'error');
  assert.equal(exitCodeOf(broken), 2);
  const report = buildVerifyReport({
    input, selection: ['I-03', 'I-21'],
    outcomes: { 'I-03': { checked: 5, violations: [{ seq: 4, message: 'cause 9 不在本条之前', basis: [4] }] }, 'I-21': { checked: 40, violations: [] } },
  });
  assert.deepEqual(formatVerifyReport(report).split('\n'), [
    'FAIL I-03 seq=4 cause 9 不在本条之前',
    'REPLAY-CHECK verify FAIL invariants=2 pass=1 fail=1 not_applicable=0 not_checked=0 not_due=0 events=40 seq=1..40',
  ]);
});

test('[I-01] verify 的参数：来源二选一，默认 final 与全部不变量；--invariants、--stage 校验', () => {
  assert.deepEqual(parseVerifyArgs(['out/tmp/exp']), {
    ok: true, value: { source: { kind: 'export', path: 'out/tmp/exp' }, mode: 'final', selection: INVARIANTS.map((i) => i.id) },
  });
  assert.deepEqual(parseVerifyArgs(['--data-dir', 'out/tmp/d', '--mode', 'live', '--invariants', 'I-21,I-01', '--stage', '1', '--json', 'out/r.json']), {
    ok: true,
    value: { source: { kind: 'data_dir', path: 'out/tmp/d' }, mode: 'live', selection: ['I-01', 'I-21'], stage: 1, json: 'out/r.json' },
  });
  assert.deepEqual(parseVerifyArgs(['--secrets', 's.txt', '--helper-log', 'h', 'x']), {
    ok: true, value: { source: { kind: 'export', path: 'x' }, mode: 'final', selection: INVARIANTS.map((i) => i.id), secrets: 's.txt', helperLog: 'h' },
  });
  assert.equal(parseVerifyArgs([]).ok, false);
  assert.equal(parseVerifyArgs(['a', '--data-dir', 'b']).ok, false);
  assert.equal(parseVerifyArgs(['a', '--mode', 'sometimes']).ok, false);
  assert.equal(parseVerifyArgs(['a', '--invariants', 'I-01,I-99']).ok, false);
  assert.equal(parseVerifyArgs(['a', '--stage', '0']).ok, false);
  assert.equal(parseVerifyArgs(['a', '--bogus']).ok, false);
});

test('[I-01] 按根任务筛选的导出：给人看的输出写明只查了哪些根任务、段与段之间没核（Z-369）', () => {
  const filtered = { ...input, rootTaskIds: ['tsk_01ARYZ6S41TSV4RRFFQ69G5FR1', 'tsk_01ARYZ6S41TSV4RRFFQ69G5FR2'] };
  const report = buildVerifyReport({ input: filtered, selection: ['I-21'], outcomes: { 'I-21': { checked: 40, violations: [] } } });
  assert.deepEqual(report.input.rootTaskIds, filtered.rootTaskIds);
  assert.deepEqual(formatVerifyReport(report).split('\n').slice(0, -1), [
    'SCOPE 按根任务筛选的导出：只查了 tsk_01ARYZ6S41TSV4RRFFQ69G5FR1、tsk_01ARYZ6S41TSV4RRFFQ69G5FR2；I-01 只核各段，段与段之间不核',
  ]);
});
