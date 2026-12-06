// Regularization of scene records (11 Section 5.6): Run twice, change the temporary directory and standardize it by line; the field of the match is different.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { BlobRef, EventEnvelope } from '@product/protocol';
import { normalize, type NormalizeInput } from '../../scenarios/normalize.js';

const A1 = 'agt_01JD0000000000000000000001';
const A2 = 'agt_01JD0000000000000000000002';
const T1 = 'tsk_01JD0000000000000000000009';

function blob(text: string): BlobRef {
  return { hash: createHash('sha256').update(text).digest('hex'), size: text.length, mime: 'application/json' };
}

function ev(seq: number, type: string, agentId: string | undefined, data: unknown, extra: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    seq, id: `evt_01JD00000000000000000000${String(seq).padStart(2, '0')}`, ts: 1000 + seq, type, v: 1, provenance: 'observed',
    source: { plugin: 'builtin.orchestrator', version: '0.1.0' }, actor: { kind: 'system', module: 'orchestrator' },
    scope: agentId === undefined ? {} : { agentId }, data, hash: 'f'.repeat(64), ...extra,
  } as EventEnvelope;
}

function run(root: string, order: 'a-first' | 'b-first', changes: { durationMs?: number } = {}): NormalizeInput {
  const ws = `${root}/ws`;
  const req = blob(`{"system":"工作文件夹是 ${ws}"}`);
  const a = [
    ev(0, 'task.created', A1, { taskId: T1, workspace: ws, request: '写 notes.txt' }),
    ev(0, 'tool.call_finished', A1, { toolCallId: 'tcl_01JD0000000000000000000003', durationMs: changes.durationMs ?? 7 }, { cause: 0, corr: T1, blobs: [req] }),
  ];
  const b = [ev(0, 'agent.updated', A2, { agentId: A2, changes: { avatarRef: 'builtin.other' } })];
  const all = (order === 'a-first' ? [a[0], b[0], a[1]] : [b[0], a[0], a[1]]).map((e, i) => ({ ...e, seq: i + 1, ts: 5000 + i } as EventEnvelope));
  const created = all.find((e) => e.type === 'task.created')?.seq;
  for (const e of all) if (e.cause !== undefined && created !== undefined) e.cause = created;
  const texts = new Map([[req.hash, `{"system":"工作文件夹是 ${ws}"}`]]);
  return { events: all, dirs: { WS: ws, TMP: `${root}/tmp`, DATA: `${root}/data` }, blobText: (ref) => Promise.resolve(texts.get(ref.hash)) };
}

test('[I-21] normalize：换临时目录、不同 Agent 之间交错不同，规范化后逐行相同', async () => {
  const first = await normalize(run('/out/tmp/r1', 'a-first'));
  const second = await normalize(run('/out/tmp/run-two', 'b-first'));
  assert.deepEqual(second, first);
  const text = first.join('\n');
  assert.doesNotMatch(text, /"(seq|id|ts|hash)":/);
  assert.doesNotMatch(text, /out\/tmp/);
  assert.match(text, /"workspace":"\$\{WS\}"/);
  assert.match(text, /"agentId":"agt_1"/);
  assert.match(text, /"durationMs":"<volatile>"/, 'catalog 的 volatile 字段只比有没有');
  assert.match(text, /"corr":"tsk_\d+"/);
  assert.match(text, /"cause":"#\d+"/);
});

test('[I-21] normalize：清单里嵌着的各段摘要不随目录变（Z-433）', async () => {
  const at = async (root: string): Promise<string[]> => {
    const input = run(root, 'a-first');
    const segment = `{"text":"工作文件夹是 ${root}/ws"}`;
    const manifest = JSON.stringify({ estTokens: segment.length / 4, parts: [{ blob: blob(segment) }] });
    const ref = blob(manifest);
    const events = input.events.map((e) => (e.type === 'tool.call_finished' ? { ...e, blobs: [ref] } as EventEnvelope : e));
    const texts = new Map([[ref.hash, manifest], [blob(segment).hash, segment]]);
    return normalize({ ...input, events, blobText: (r) => Promise.resolve(texts.get(r.hash)) });
  };
  assert.deepEqual(await at('/out/tmp/abc'), await at('/out/tmp/abd'));
});

test('[I-21] normalize：该比的字段变了就不同；大块内容按规范化后的内容比', async () => {
  const base = await normalize(run('/r', 'a-first'));
  assert.deepEqual(await normalize(run('/r', 'a-first', { durationMs: 9 })), base, 'durationMs 是 volatile');
  const changed = run('/r', 'a-first');
  const swapped = changed.events.map((e) => (e.type === 'task.created' ? { ...e, data: { ...(e.data as object), request: '写 todo.txt' } } as EventEnvelope : e));
  assert.notDeepEqual(await normalize({ ...changed, events: swapped }), base);
  const otherBlob = run('/r', 'a-first');
  const different = { ...otherBlob, blobText: () => Promise.resolve('{"system":"别的内容"}') };
  assert.notDeepEqual(await normalize(different), base);
});

test('[I-21] normalize：service.started 里随构建变的 projectionVersion、catalogVersion 不参与比较（Z-459）', async () => {
  const withVersions = (projectionVersion: string, catalogVersion: string): NormalizeInput => {
    const input = run('/r', 'a-first');
    const started = ev(0, 'service.started', undefined, { version: '0.0.0', mode: 'standalone', catalogVersion, projectionVersion, components: {} });
    return { ...input, events: [started, ...input.events].map((e, i) => ({ ...e, seq: i + 1 } as EventEnvelope)) };
  };
  const base = await normalize(withVersions('agents@1,usage@1', '1'));
  assert.deepEqual(await normalize(withVersions('agents@1,modelCalls@1,usage@2', '2')), base);
  assert.match(base.join('\n'), /"projectionVersion":"<volatile>"/);
  assert.match(base.join('\n'), /"catalogVersion":"<volatile>"/);
  assert.match(base.join('\n'), /"mode":"standalone"/, '别的字段照比');
});

test('[I-21] normalize：写到工作文件夹旁边的路径不随运行目录的名字变', async () => {
  const one = (root: string): Promise<string[]> => normalize({
    events: [ev(1, 'policy.decided', undefined, { facts: { paths: [{ path: `${root}/outside-1-8.txt` }] } })],
    dirs: { WS: `${root}/ws`, TMP: `${root}/scratch`, DATA: `${root}/data` },
    blobText: () => Promise.resolve(undefined),
  });
  assert.deepEqual(await one('/out/tmp/norm/a'), await one('/out/tmp/norm/second-run-longer-name'));
  assert.match((await one('/out/tmp/norm/a')).join('\n'), /\$\{BASE\}\/outside-1-8.txt/);
});

test('[I-21] normalize：回环地址的端口每次不同，只比有没有', async () => {
  const configured = (port: number): EventEnvelope => ev(1, 'provider.configured', undefined, {
    providerId: 'scripted-http', baseUrl: `http://127.0.0.1:${port}`,
  });
  const input = (port: number): NormalizeInput => ({
    events: [configured(port)], dirs: { WS: '/out/tmp/norm/ws', TMP: '/out/tmp/norm/scratch', DATA: '/out/tmp/norm/data' }, blobText: () => Promise.resolve(undefined),
  });
  assert.deepEqual(await normalize(input(51420)), await normalize(input(51503)));
  assert.match((await normalize(input(51420))).join('\n'), /127\.0\.0\.1:<port>/);
  const hashed = (port: number, hash: string): NormalizeInput => ({
    events: [ev(1, 'provider.configured', undefined, {
      providerId: 'scripted-http', baseUrl: `http://127.0.0.1:${port}`, configHash: hash,
    })],
    dirs: { WS: '/out/tmp/norm/ws', TMP: '/out/tmp/norm/scratch', DATA: '/out/tmp/norm/data' }, blobText: () => Promise.resolve(undefined),
  });
  assert.deepEqual(await normalize(hashed(51420, 'a'.repeat(64))), await normalize(hashed(51503, 'b'.repeat(64))));
  const stable = await normalize({
    events: [ev(1, 'provider.configured', undefined, { providerId: 'scripted', baseUrl: 'scripted://local', configHash: 'c'.repeat(64) })],
    dirs: { WS: '/out/tmp/norm/ws', TMP: '/out/tmp/norm/scratch', DATA: '/out/tmp/norm/data' }, blobText: () => Promise.resolve(undefined),
  });
  assert.match(stable.join('\n'), /"configHash":"c{64}"/);
  assert.notDeepEqual(await normalize(input(51420)), await normalize({
    ...input(51420),
    events: [ev(1, 'provider.configured', undefined, { providerId: 'scripted-http', baseUrl: 'http://127.0.0.1:51420/other' })],
  }));
});

test('[I-21] normalize：证据里的序号按输出位置重写，不同 Agent 交错不改变它', async () => {
  const finish = (seq: number): EventEnvelope => ev(seq, 'tool.call_finished', A1, { toolCallId: 'tcl_01JD0000000000000000000003', ok: true });
  const reported = (seq: number, at: number): EventEnvelope => ev(seq, 'assignment.reported', A1, {
    evidence: { window: { fromSeq: at, toSeq: at }, notable: [{ seq: at }], files: [{ lastWriteSeq: at }] },
  });
  const other = (seq: number): EventEnvelope => ev(seq, 'agent.updated', A2, { agentId: A2 });
  const input = (events: EventEnvelope[]): NormalizeInput => ({
    events, dirs: { WS: '/out/tmp/norm/ws', TMP: '/out/tmp/norm/scratch', DATA: '/out/tmp/norm/data' }, blobText: () => Promise.resolve(undefined),
  });
  const early = await normalize(input([finish(1), other(2), reported(3, 1)]));
  const late = await normalize(input([other(1), finish(2), reported(3, 2)]));
  assert.deepEqual(late, early);
  assert.match(early.join('\n'), /"lastWriteSeq":1/);
});

test('[I-21] normalize：事件数据里不比的字段只认目录的 volatile，model.call_started 的 input.estInputTokens 只比有没有（Z-474）', async () => {
  const withCall = (estInputTokens: number, argTokens: number): NormalizeInput => {
    const input = run('/r', 'a-first');
    const call = ev(0, 'model.call_started', A1, { callId: 'mdl_01JD0000000000000000000004', input: { estInputTokens } });
    const asked = ev(0, 'tool.call_requested', A1, { toolCallId: 'tcl_01JD0000000000000000000005', tool: 'test_echo', args: { estTokens: argTokens } });
    return { ...input, events: [...input.events, call, asked].map((e, i) => ({ ...e, seq: i + 1 } as EventEnvelope)) };
  };
  const base = await normalize(withCall(1500, 7));
  assert.deepEqual(await normalize(withCall(1720, 7)), base, 'input.estInputTokens 登记在目录的 volatile 里');
  assert.match(base.join('\n'), /"estInputTokens":"<volatile>"/);
  assert.notDeepEqual(await normalize(withCall(1500, 8)), base, '目录里没登记的字段照比，规范化不按字段名私下放过');
});
