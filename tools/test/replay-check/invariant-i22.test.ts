// I-22 Output segment complete (01 §10; 11 §6.2, 6.3): All called at once model.output_delta♪ Put it together by the widgets, with model.call_finished The complete answer is the same.
// Good record: two calls, first text, reasoning, three staggered parts of tool parameters to... mutation (in the first instance)mutations/I-22.ts♪ I'm just gonna let you go ♪I-22 (a) Reported, serial numbers are accurate;
// The full response is in the bulk of the content, the source of the data catalogue and the availability of blobs/The export directory reads, and if you can't read, it's just a serial number, length.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { EventEnvelope } from '@product/protocol';
import { discoverInvariants } from '../../replay-check/invariant.js';
import type { Mutation } from '../../replay-check/mutate.js';
import { runVerify } from '../../replay-check/verify.js';
import {
  FIRST_CALL, SECOND_CALL, sequence, twoCalls, wholeCall, writeBlobs, type DeltaSpec, type TestBlob,
} from './model-calls.js';
import { goodRecord, writeDataDir, writeExport } from './support.js';

const IDS = ['I-01', 'I-02', 'I-03', 'I-21', 'I-22'];
const SRC = new URL('../../replay-check/src/', import.meta.url);
const MAIN = fileURLToPath(new URL('../../replay-check/main.js', import.meta.url));
const checks = await discoverInvariants(fileURLToPath(new URL('invariants/', SRC)));

async function mutationsOf(): Promise<readonly Mutation[]> {
  const loaded = (await import(new URL('mutations/I-22.js', SRC).href)) as { mutations: readonly Mutation[] };
  return loaded.mutations;
}

async function verifyExport(events: readonly EventEnvelope[], selection = IDS) {
  return runVerify({ source: { kind: 'export', path: writeExport(events) }, mode: 'final', selection }, checks);
}

async function verifyDataDir(events: readonly EventEnvelope[], blobs: readonly TestBlob[]) {
  const dir = writeDataDir(events);
  writeBlobs(dir, blobs);
  return runVerify({ source: { kind: 'data_dir', path: dir }, mode: 'final', selection: ['I-22'] }, checks);
}

test('[I-22] 好记录：I-02、I-22 等都通过，I-22 查了两次调用；命令行退出码 0', async () => {
  const { events } = twoCalls();
  const report = await verifyExport(events);
  assert.deepEqual(report.invariants.map((i) => [i.id, i.status]), IDS.map((id) => [id, 'pass']));
  assert.equal(report.invariants.find((i) => i.id === 'I-22')?.checked, 2);
  const run = spawnSync(process.execPath, [MAIN, 'verify', writeExport(events), '--invariants', 'I-22'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /REPLAY-CHECK verify PASS invariants=1 pass=1/);
});

test('[I-22] 没有模型调用的记录：不适用，不算失败', async () => {
  const report = await verifyExport(goodRecord(5), ['I-22']);
  assert.deepEqual(report.invariants.map((i) => [i.status, i.checked]), [['not_applicable', 0]]);
});

test('[I-22] 每个变异只报 I-22，序号准确；命令行退出码 1', async () => {
  const mutations = await mutationsOf();
  assert.ok(mutations.length >= 4, '丢一段、截短、总长不符、偏移错位、重复一段都要有');
  for (const mutation of mutations) {
    const bad = mutation.apply(twoCalls().events);
    const dir = writeExport(bad.events);
    const report = await runVerify({ source: { kind: 'export', path: dir }, mode: 'final', selection: IDS }, checks);
    const failing = report.invariants.filter((i) => i.status !== 'pass');
    assert.deepEqual(failing.map((i) => i.id), ['I-22'], mutation.name);
    assert.deepEqual(failing[0]?.violations.map((v) => v.seq), [bad.at], mutation.name);
    const run = spawnSync(process.execPath, [MAIN, 'verify', dir, '--invariants', IDS.join(',')], { encoding: 'utf8' });
    assert.equal(run.status, 1, mutation.name);
  }
});

test('[I-22] 片段在 call_finished 之后、同一部件换了通道：各报在那条片段上', async () => {
  const call = wholeCall(1, SECOND_CALL);
  const [started, delta, finished] = call.items;
  assert.ok(started && delta && finished);
  const late = sequence([started, delta, finished, { ...delta, data: { ...(delta.data as object), offset: 5, text: { modelText: 'x' } } }]);
  const lateReport = await verifyExport(late, ['I-22']);
  assert.deepEqual(lateReport.invariants[0]?.violations.map((v) => v.seq), [4]);

  const swapped: DeltaSpec[] = [{ channel: 'text', part: 0, text: 'ab' }, { channel: 'reasoning', part: 0, text: 'cd' }];
  const swappedReport = await verifyExport(sequence(wholeCall(1, swapped).items), ['I-22']);
  assert.deepEqual(swappedReport.invariants[0]?.violations.map((v) => v.seq), [3]);
});

test('[I-22] 部分导出：开头在范围外的调用（没有 call_started）不查，范围内完整的照查', async () => {
  const { events } = twoCalls();
  const tail = events.slice(3);
  const report = await runVerify({
    source: { kind: 'export', path: writeExport(tail, { runs: [{ seqRange: [4, 11], prevHash: events[2]?.hash ?? '', lastHash: events.at(-1)?.hash ?? '' }] }) },
    mode: 'final', selection: ['I-22'],
  }, checks);
  assert.deepEqual(report.invariants.map((i) => [i.status, i.checked]), [['pass', 1]]);
});

test('[I-22] 数据目录：完整回复与片段一致就通过；读不到回复内容时只核序号和长度，不报', async () => {
  const { events, blobs } = twoCalls();
  const ok = await verifyDataDir(events, blobs);
  assert.deepEqual(ok.invariants.map((i) => [i.status, i.checked]), [['pass', 2]]);
  const missing = await verifyDataDir(events, []);
  assert.deepEqual(missing.invariants.map((i) => i.status), ['pass']);
});

test('[I-22] 数据目录：完整回复里某部件的内容、多出的部件、缺的部件都对不上，报在 call_finished 上', async () => {
  const wrongText = FIRST_CALL.map((d) => (d.part === 0 && d.text === 'world' ? { ...d, text: 'WORLD' } : d));
  const extra: DeltaSpec[] = [...FIRST_CALL, { channel: 'text', part: 3, text: 'more' }];
  const lacking = FIRST_CALL.filter((d) => d.part !== 1);
  const wrongArgs = FIRST_CALL.map((d) => (d.text === '1}' ? { ...d, text: '2}' } : d));
  for (const [name, response] of [['文字不同', wrongText], ['多出一个部件', extra], ['缺了推理部件', lacking], ['工具参数不同', wrongArgs]] as const) {
    const call = wholeCall(1, FIRST_CALL, { response });
    const events = sequence(call.items);
    const report = await verifyDataDir(events, call.blobs);
    assert.deepEqual(report.invariants[0]?.violations.map((v) => v.seq), [events.length], name);
  }
});
