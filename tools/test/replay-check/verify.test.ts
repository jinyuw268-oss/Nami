import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { discoverInvariants, type InvariantCheck } from '../../replay-check/invariant.js';
import { loadRecord } from '../../replay-check/record.js';
import { runVerify } from '../../replay-check/verify.js';
import { makeTempDir } from '../support.js';
import { draft, goodRecord, reseal, runOf, writeDataDir, writeExport } from './support.js';

test('[I-01] 读导出目录：信封、manifest 的五个键（Z-275）、manifest 的摘要；从第 1 条开始的一段从空串核起', () => {
  const events = goodRecord(3);
  const dir = writeExport(events);
  const loaded = loadRecord({ kind: 'export', path: dir }, 'final');
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.message);
  assert.deepEqual(loaded.record.events, events);
  assert.deepEqual(loaded.record.runs, [{ seqRange: [1, 3], start: { seq: 0, hash: '' }, lastHash: events[2]?.hash }]);
  assert.deepEqual(loaded.record.manifest?.rootTaskIds, []);
  assert.deepEqual(loaded.input, {
    kind: 'export', path: dir, manifestHash: createHash('sha256').update(fs.readFileSync(path.join(dir, 'manifest.json'))).digest('hex'),
    seqRange: [1, 3], events: 3, catalogVersion: 'catalog@1', projectionVersion: 'projection@1',
  });
});

test('[I-03] 读导出目录：cause 指向后面的信封照样读进来（留给 I-03 报），不当成工具出错', () => {
  const events = reseal([draft(1), draft(2, { cause: 3 }), draft(3)]);
  const loaded = loadRecord({ kind: 'export', path: writeExport(events) }, 'final');
  assert.ok(loaded.ok);
  assert.equal(loaded.record.events[1]?.cause, 3);
});

test('[I-01] 读导出目录：坏行报出行号；manifest 缺键或多键、没有 events.jsonl 都是工具出错', () => {
  const dir = writeExport(goodRecord(2));
  fs.appendFileSync(path.join(dir, 'events.jsonl'), '{"seq": "x"}\n');
  const bad = loadRecord({ kind: 'export', path: dir }, 'final');
  assert.equal(bad.ok, false);
  assert.match(bad.ok ? '' : bad.message, /events\.jsonl 第 3 行/);
  assert.equal(loadRecord({ kind: 'export', path: writeExport(goodRecord(2), { runs: undefined }) }, 'final').ok, false);
  assert.equal(loadRecord({ kind: 'export', path: writeExport(goodRecord(2), { firstHash: '' }) }, 'final').ok, false, '旧的顶层键并进了 runs，多出来算不合格式');
  assert.equal(loadRecord({ kind: 'export', path: writeExport(goodRecord(2), { runs: [{ seqRange: [1, 2], prevHash: '' }] }) }, 'final').ok, false);
  assert.equal(loadRecord({ kind: 'export', path: makeTempDir('nothing') }, 'final').ok, false);
});

test('[I-01] 读导出目录：不从第 1 条开始的一段，prevHash 是空串时第一条之前的 hash 不知道，start 为 undefined', () => {
  const events = goodRecord(4).slice(2);
  const loaded = loadRecord({ kind: 'export', path: writeExport(events) }, 'final');
  assert.ok(loaded.ok);
  assert.equal(loaded.record.runs[0]?.start, undefined);
  const withPrev = loadRecord({ kind: 'export', path: writeExport(events, { runs: [runOf(events, 'b'.repeat(64))] }) }, 'final');
  assert.ok(withPrev.ok);
  assert.deepEqual(withPrev.record.runs[0]?.start, { seq: 2, hash: 'b'.repeat(64) });
  assert.deepEqual(withPrev.input.seqRange, [3, 4]);
});

test('[I-01] 读数据目录：经 journal 的只读读取器读出全部信封和缺的触发器；没有 manifest 的几项写空串', () => {
  const events = goodRecord(4);
  const dir = writeDataDir(events);
  const loaded = loadRecord({ kind: 'data_dir', path: dir }, 'live');
  assert.ok(loaded.ok, loaded.ok ? '' : loaded.message);
  assert.deepEqual(loaded.record.events, events);
  assert.deepEqual(loaded.record.missingTriggers, []);
  assert.deepEqual(loaded.record.runs, [{ seqRange: [1, 4], start: { seq: 0, hash: '' }, lastHash: undefined }]);
  assert.equal(loaded.record.mode, 'live');
  assert.deepEqual(loaded.input, { kind: 'data_dir', path: dir, manifestHash: '', seqRange: [1, 4], events: 4, catalogVersion: '', projectionVersion: '' });
});

test('[I-01] 按目录发现不变量：只认 I-xx.js，编号必须与文件名一致', async () => {
  const dir = makeTempDir('invariants');
  fs.writeFileSync(path.join(dir, 'I-21.js'), "export const invariant = { id: 'I-21', check: () => ({ checked: 1, violations: [] }) };\n");
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignored');
  const found = await discoverInvariants(dir);
  assert.deepEqual([...found.keys()], ['I-21']);
  fs.writeFileSync(path.join(dir, 'I-03.js'), "export const invariant = { id: 'I-04', check: () => undefined };\n");
  await assert.rejects(discoverInvariants(dir), /I-03\.js/);
  assert.deepEqual([...(await discoverInvariants(path.join(dir, 'missing'))).keys()], []);
});

test('[I-21] runVerify：选中的跑，没有模块或返回 undefined 的记 not_checked，读不了来源记 error', async () => {
  const checks = new Map<string, InvariantCheck>([
    ['I-21', { id: 'I-21', check: (record) => ({ checked: record.events.length, violations: [] }) }],
    ['I-17', { id: 'I-17', check: () => undefined }],
  ]);
  const source = { kind: 'export' as const, path: writeExport(goodRecord(3)) };
  const report = await runVerify({ source, mode: 'final', selection: ['I-03', 'I-17', 'I-21'] }, checks);
  assert.deepEqual(report.invariants.map((i) => [i.id, i.status]), [['I-03', 'not_checked'], ['I-17', 'not_checked'], ['I-21', 'pass']]);
  const broken = await runVerify({ source: { kind: 'export', path: makeTempDir('none') }, mode: 'final', selection: ['I-21'] }, checks);
  assert.equal(broken.result, 'error');
});

test('[I-01] 读导出目录：按根任务筛选的，报告的 input 带 rootTaskIds；不筛选的不带（Z-369）', () => {
  const roots = ['tsk_01ARYZ6S41TSV4RRFFQ69G5FR1'];
  const filtered = loadRecord({ kind: 'export', path: writeExport(goodRecord(2), { rootTaskIds: roots }) }, 'final');
  assert.ok(filtered.ok, filtered.ok ? '' : filtered.message);
  assert.deepEqual(filtered.input.rootTaskIds, roots);
  const whole = loadRecord({ kind: 'export', path: writeExport(goodRecord(2)) }, 'final');
  assert.ok(whole.ok);
  assert.equal('rootTaskIds' in whole.input, false);
});

test('[I-17] runVerify：--secrets 的文件一行一个，读进 record.secrets；没给就没有；读不了是工具出错', async () => {
  const seen: (readonly string[] | undefined)[] = [];
  const checks = new Map<string, InvariantCheck>([['I-17', { id: 'I-17', check: (record) => { seen.push(record.secrets); return { checked: 1, violations: [] }; } }]]);
  const source = { kind: 'export' as const, path: writeExport(goodRecord(2)) };
  const file = path.join(makeTempDir('secrets'), 'secrets.txt');
  fs.writeFileSync(file, 'sk-fake-one\r\n\nsk-fake-two\n');
  const report = await runVerify({ source, mode: 'final', selection: ['I-17'], secrets: file }, checks);
  assert.equal(report.result, 'pass');
  await runVerify({ source, mode: 'final', selection: ['I-17'] }, checks);
  assert.deepEqual(seen, [['sk-fake-one', 'sk-fake-two'], undefined]);
  const missing = await runVerify({ source, mode: 'final', selection: ['I-17'], secrets: `${file}.none` }, checks);
  assert.equal(missing.result, 'error');
  assert.match(missing.error ?? '', /--secrets/);
});
