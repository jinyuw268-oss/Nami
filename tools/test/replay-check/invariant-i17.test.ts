// I-17 Key is not recorded (01 §10; 10)SR-52, SR-53;11 Section 6.2: With known false keys (testkit It's...fakeSecret ( ) Run again,
// The full text of the record, which is not retrieved in large sections of the text class; the same thing to be found between the two outputs... the false key is--secrets Here, no, no, no.not_checked I'm not sure I'm gonna make it.
// Good record: one message, three text clips at a time, two-way tool output, finished.I-02, I-22 Quite a bit.mutations/I-17.ts♪ I'm just gonna let you go ♪I-17 Report, the serial number is correct,
// And the report does not contain a false key itself (reports will be archived, logs will be entered, only the first key will be written, which field).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { EventEnvelope } from '@product/protocol';
import { fakeSecret } from '@product/testkit';
import { discoverInvariants, type InvariantCheck } from '../../replay-check/invariant.js';
import type { Mutation } from '../../replay-check/mutate.js';
import { loadRecord } from '../../replay-check/record.js';
import { parseSecretsFile, secretInvariant } from '../../replay-check/src/invariants/I-17.js';
import { runVerify } from '../../replay-check/verify.js';
import { blobOf, ident, sequence, wholeCall, writeBlobs, type DeltaSpec, type Item, type TestBlob } from './model-calls.js';
import { goodRecord, writeDataDir, writeExport } from './support.js';

const IDS = ['I-01', 'I-02', 'I-03', 'I-17', 'I-21', 'I-22'];
const SRC = new URL('../../replay-check/src/', import.meta.url);
const MAIN = fileURLToPath(new URL('../../replay-check/main.js', import.meta.url));
const checks = await discoverInvariants(fileURLToPath(new URL('invariants/', SRC)));
const SECRETS = [fakeSecret('model-key'), fakeSecret('mcp-token')];

const TOOL_CALL = ident('tcl', 7);
const DELTAS: DeltaSpec[] = [
  { channel: 'text', part: 0, text: 'a'.repeat(40) }, { channel: 'text', part: 0, text: 'b'.repeat(40) }, { channel: 'text', part: 0, text: 'c'.repeat(40) },
  { channel: 'reasoning', part: 1, text: 'r'.repeat(40) },
];

function message(): Item {
  return {
    type: 'message.sent', plugin: 'builtin.orchestrator', actor: { kind: 'system', module: 'orchestrator' }, scope: {},
    data: { messageId: ident('msg', 1), from: { kind: 'user' }, to: { kind: 'agent', agentId: ident('agt', 1) }, kind: 'notice', summary: '开工', body: '先读 README', route: 'next_call' },
  };
}

function toolDelta(stream: 'stdout' | 'stderr', offset: number, text: string): Item {
  return { type: 'tool.output_delta', plugin: 'builtin.runtime', corr: TOOL_CALL, data: { toolCallId: TOOL_CALL, stream, offset, text } };
}

function goodEvents(): { events: EventEnvelope[]; blobs: TestBlob[] } {
  const call = wholeCall(1, DELTAS);
  const tool = [toolDelta('stdout', 0, 'o'.repeat(40)), toolDelta('stdout', 40, 'p'.repeat(40)), toolDelta('stderr', 0, 'e'.repeat(40))];
  return { events: sequence([message(), ...call.items, ...tool]), blobs: call.blobs };
}

async function mutationsOf(): Promise<{ mutations: readonly Mutation[]; secrets: readonly string[] }> {
  return (await import(new URL('mutations/I-17.js', SRC).href)) as { mutations: readonly Mutation[]; secrets: readonly string[] };
}

function withSecrets(secrets: readonly string[]): ReadonlyMap<string, InvariantCheck> {
  return new Map([...checks, ['I-17', secretInvariant(secrets)]]);
}

test('[I-17] 好记录：I-02、I-22 等都通过，给了假密钥的 I-17 也通过，查了记录里的每一条', async () => {
  const { events } = goodEvents();
  const report = await runVerify({ source: { kind: 'export', path: writeExport(events) }, mode: 'final', selection: IDS }, withSecrets(SECRETS));
  assert.deepEqual(report.invariants.map((i) => [i.id, i.status]), IDS.map((id) => [id, 'pass']));
  assert.equal(report.invariants.find((i) => i.id === 'I-17')?.checked, events.length);
});

test('[I-17] 没给 --secrets：记 not_checked，验收算失败，命令行退出码 1 并写出 NOT_CHECKED I-17', async () => {
  const dir = writeExport(goodEvents().events);
  const report = await runVerify({ source: { kind: 'export', path: dir }, mode: 'final', selection: ['I-17'] }, checks);
  assert.deepEqual(report.invariants.map((i) => i.status), ['not_checked']);
  const run = spawnSync(process.execPath, [MAIN, 'verify', dir, '--invariants', 'I-17'], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /^NOT_CHECKED I-17$/m);
  const none = await runVerify({ source: { kind: 'export', path: dir }, mode: 'final', selection: ['I-17'] }, withSecrets([]));
  assert.deepEqual(none.invariants.map((i) => i.status), ['not_checked']);
});

test('[I-17] 每个变异只报 I-17，序号准确，报告里没有假密钥本身', async () => {
  const { mutations, secrets } = await mutationsOf();
  assert.ok(mutations.length >= 3, '整条写进字段、拆在两段模型输出之间、拆在两段工具输出之间都要有');
  for (const mutation of mutations) {
    const bad = mutation.apply(goodEvents().events);
    const report = await runVerify({ source: { kind: 'export', path: writeExport(bad.events) }, mode: 'final', selection: IDS }, withSecrets(secrets));
    const failing = report.invariants.filter((i) => i.status !== 'pass');
    assert.deepEqual(failing.map((i) => i.id), ['I-17'], mutation.name);
    assert.deepEqual(failing[0]?.violations.map((v) => v.seq), [bad.at], mutation.name);
    const text = JSON.stringify(report);
    for (const secret of secrets) assert.ok(!text.includes(secret) && !text.includes(secret.slice(0, 12)), `${mutation.name}：报告里不能出现假密钥`);
  }
});

test('[I-17] 不同部件、不同路的输出首尾相接不算拆开的密钥；同一部件隔着别的片段也照样接起来', () => {
  const secret = SECRETS[0] ?? '';
  const half = Math.floor(secret.length / 2);
  const crossed: DeltaSpec[] = [
    { channel: 'text', part: 0, text: `xx${secret.slice(0, half)}` }, { channel: 'reasoning', part: 1, text: `${secret.slice(half)}yy` },
  ];
  const record = (events: EventEnvelope[]) => {
    const loaded = loadRecord({ kind: 'export', path: writeExport(events) }, 'final');
    assert.ok(loaded.ok);
    return loaded.record;
  };
  assert.deepEqual(secretInvariant([secret]).check(record(sequence(wholeCall(1, crossed).items)))?.violations, []);
  const interleaved: DeltaSpec[] = [
    { channel: 'text', part: 0, text: `xx${secret.slice(0, half)}` }, { channel: 'reasoning', part: 1, text: 'mid' }, { channel: 'text', part: 0, text: `${secret.slice(half)}yy` },
  ];
  assert.deepEqual(secretInvariant([secret]).check(record(sequence(wholeCall(1, interleaved).items)))?.violations.map((v) => v.seq), [4]);
});

test('[I-17] 假密钥当对象的键、藏在 corr 之类信封字段里也查得到，报告里键换成固定的代称', () => {
  const secret = SECRETS[0] ?? '';
  const events = sequence([
    { ...message(), data: { ...(message().data as object), extra: { [secret]: 1 } } },
    { ...message(), corr: secret },
  ]);
  const loaded = loadRecord({ kind: 'export', path: writeExport(events) }, 'final');
  assert.ok(loaded.ok);
  const violations = secretInvariant([secret]).check(loaded.record)?.violations ?? [];
  assert.deepEqual(violations.map((v) => v.seq), [1, 2]);
  assert.ok(violations.every((v) => !v.message.includes(secret)));
});

test('[I-17] 文本类大块内容也查：文本、JSON 里有假密钥报在第一次引用它的事件上，图片之类不查；读不到文件的不报', async () => {
  const secret = SECRETS[0] ?? '';
  const leaked = blobOf(`日志：token=${secret}\n`, 'text/plain');
  const json = blobOf(JSON.stringify({ header: secret }), 'application/json');
  const png = blobOf(`PNG ${secret}`, 'image/png');
  const clean = blobOf('没有密钥', 'text/plain');
  const events = sequence([
    { ...message(), blobs: [clean.ref] }, { ...message(), blobs: [leaked.ref] }, { ...message(), blobs: [json.ref, png.ref] }, { ...message(), blobs: [leaked.ref] },
  ]);
  const dir = writeDataDir(events);
  writeBlobs(dir, [clean, leaked, json, png]);
  const loaded = loadRecord({ kind: 'data_dir', path: dir }, 'final');
  assert.ok(loaded.ok);
  const outcome = secretInvariant([secret]).check(loaded.record);
  assert.deepEqual(outcome?.violations.map((v) => v.seq), [2, 3]);
  const absent = loadRecord({ kind: 'data_dir', path: writeDataDir(events) }, 'final');
  assert.ok(absent.ok);
  assert.deepEqual(secretInvariant([secret]).check(absent.record)?.violations, []);
});

test('[I-17] 没有事件的记录：不适用；--secrets 文件一行一个密钥，空行和行尾的回车忽略', async () => {
  const loaded = loadRecord({ kind: 'export', path: writeExport(goodRecord(3)) }, 'final');
  assert.ok(loaded.ok);
  assert.deepEqual(secretInvariant(SECRETS).check({ ...loaded.record, events: [] }), { checked: 0, violations: [] });
  assert.deepEqual(parseSecretsFile('first-secret\r\n\r\nsecond secret\n'), ['first-secret', 'second secret']);
  assert.deepEqual(parseSecretsFile(''), []);
});
