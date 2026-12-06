import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  actorRef, blobRef, eventDraft, eventEnvelope, makeId, modelText, parseJson, provenance, scope, sourceRef,
  type ActorRef, type BlobRef, type EventDraft, type EventEnvelope, type EventType, type Provenance, type SchemaIssue,
} from '../src/index.js';
import { jsonValue, rng, type Rng } from './support/random.js';

const HASH = '0123456789abcdef'.repeat(4);

const full: EventEnvelope = {
  seq: 12, id: 'evt_01ARYZ6S41TSV4RRFFQ69G5FAV', ts: 1469918176385, type: 'tool.call_started', v: 1, provenance: 'observed',
  source: { plugin: 'builtin.runtime', version: '0.1.0' },
  actor: { kind: 'agent', agentId: 'agt_01ARYZ6S41TSV4RRFFQ69G5FAV' },
  scope: {
    rootTaskId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', taskId: 'tsk_01ARYZ6S42TSV4RRFFQ69G5FAV',
    agentId: 'agt_01ARYZ6S41TSV4RRFFQ69G5FAV', assignmentId: 'asg_01ARYZ6S41TSV4RRFFQ69G5FAV',
  },
  corr: 'tcl_01ARYZ6S41TSV4RRFFQ69G5FAV', cause: 11, data: { name: 'fs_read', args: { path: 'a.txt' } },
  blobs: [{ hash: HASH, size: 10, mime: 'text/plain', name: 'a.txt' }], via: { plugin: 'com.example.crm', trust: 'third_party' }, hash: HASH,
};

const minimal: EventEnvelope = {
  seq: 1, id: 'evt_01ARYZ6S41TSV4RRFFQ69G5FAV', ts: 0, type: 'service.started', v: 1, provenance: 'observed',
  source: { plugin: 'builtin.service', version: '0.1.0' }, actor: { kind: 'system', module: 'service' }, scope: {}, data: {}, hash: HASH,
};

function issues(result: { ok: boolean; issues?: readonly SchemaIssue[] }): readonly SchemaIssue[] {
  return result.ok ? [] : result.issues ?? [];
}

test('[CR-03] 信封：01 第 2.1 节的字段全写的、只写必填的都合格，原样返回', () => {
  assert.deepEqual(eventEnvelope.check(full), { ok: true, value: full });
  assert.deepEqual(eventEnvelope.check(minimal), { ok: true, value: minimal });
  assert.equal(eventEnvelope.name, 'EventEnvelope');
});

test('[CR-03] 发起者：六种写法都合格；未知的 kind 只报一条', () => {
  const actors: ActorRef[] = [
    { kind: 'user' }, { kind: 'user', deviceId: 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV', commandId: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV' },
    { kind: 'agent', agentId: 'agt_01ARYZ6S41TSV4RRFFQ69G5FAV' }, { kind: 'system', module: 'policy' },
    { kind: 'schedule', scheduleId: 'sch_01ARYZ6S41TSV4RRFFQ69G5FAV' }, { kind: 'plugin', pluginId: 'com.example.crm' },
    { kind: 'external', provider: 'mcp:github' },
  ];
  for (const actor of actors) assert.equal(actorRef.check(actor).ok, true, actor.kind);
  assert.deepEqual(issues(actorRef.check({ kind: 'robot' })), [
    { path: 'kind', message: '应为 "user"、"agent"、"system"、"schedule"、"plugin"、"external" 之一，实际是字符串' },
  ]);
  assert.deepEqual(issues(actorRef.check({ kind: 'agent', agentId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV' })), [
    { path: 'agentId', message: '不符合：agt_ 加 26 位 Crockford Base32（01 第 2.1 节）' },
  ]);
  assert.deepEqual(issues(actorRef.check({ kind: 'system', module: '' })), [{ path: 'module', message: '长度应不少于 1' }]);
});

test('[CR-03] 信封：cause 不小于 seq、未知的来源性质、hash 写法不对、多出的字段都报', () => {
  assert.deepEqual(issues(eventEnvelope.check({ ...full, cause: 12 })), [{ path: '', message: '不符合：cause 小于 seq（01 第 2.5 节）' }]);
  assert.deepEqual(issues(eventEnvelope.check({ ...minimal, provenance: 'guess', hash: HASH.toUpperCase(), seq: 0, extra: 1 })), [
    { path: 'seq', message: '应不小于 1' },
    { path: 'provenance', message: '应为 "observed"、"model"、"external" 之一，实际是字符串' },
    { path: 'hash', message: '应匹配 /^[0-9a-f]{64}$/' },
    { path: 'extra', message: '不认识的字段' },
  ]);
  assert.deepEqual(issues(eventEnvelope.check({ ...minimal, scope: { taskId: 'agt_01ARYZ6S41TSV4RRFFQ69G5FAV' } })), [
    { path: 'scope.taskId', message: '不符合：tsk_ 加 26 位 Crockford Base32（01 第 2.1 节）' },
  ]);
  assert.equal(eventEnvelope.check({ ...minimal, data: { bad: undefined } }).ok, false);
});

test('[CR-03] 草稿：生产者不填 seq、id、ts、hash、source，v 可以不填', () => {
  const draft: EventDraft = { type: 'task.created', provenance: 'observed', actor: { kind: 'user' }, scope: {}, data: { title: 'x' } };
  assert.deepEqual(eventDraft.check(draft), { ok: true, value: draft });
  assert.equal(eventDraft.check({ ...draft, v: 2, corr: 'pln_01ARYZ6S41TSV4RRFFQ69G5FAV', cause: 3 }).ok, true);
  for (const key of ['seq', 'id', 'ts', 'hash', 'source'] as const) {
    assert.deepEqual(issues(eventDraft.check({ ...draft, [key]: full[key] })), [{ path: key, message: '不认识的字段' }], key);
  }
});

test('[CR-03] ModelText、BlobRef、SourceRef、Scope 各自的规则', () => {
  const ref: BlobRef = { hash: HASH, size: 0, mime: 'text/plain' };
  assert.equal(modelText.check({ modelText: '主管说做完了' }).ok, true);
  assert.equal(modelText.check({ modelText: '', truncated: true, fullRef: ref }).ok, true);
  assert.deepEqual(issues(modelText.check({ text: 'x' })), [
    { path: 'modelText', message: '缺少必填字段' }, { path: 'text', message: '不认识的字段' },
  ]);
  assert.equal(modelText.name, 'ModelText');
  assert.equal(blobRef.name, 'BlobRef');
  assert.deepEqual(issues(blobRef.check({ ...ref, size: -1, mime: '' })), [
    { path: 'size', message: '应不小于 0' }, { path: 'mime', message: '长度应不少于 1' },
  ]);
  for (const version of ['0.1.0', '1.2.0-rc.1', '10.0.0']) assert.equal(sourceRef.check({ plugin: 'builtin.kernel', version }).ok, true, version);
  for (const version of ['1.2', 'v1.2.3', '01.2.3', '1.2.3-']) assert.equal(sourceRef.check({ plugin: 'builtin.kernel', version }).ok, false, version);
  assert.equal(scope.check({}).ok, true);
  const kinds: Provenance[] = ['observed', 'model', 'external'];
  for (const kind of kinds) assert.equal(provenance.check(kind).ok, true);
});

const TYPES: readonly EventType[] = ['task.created', 'model.output_delta', 'ext.com.example.crm.ticket_synced'];
const PROVENANCES: readonly Provenance[] = ['observed', 'model', 'external'];
const REQUIRED = ['seq', 'id', 'ts', 'type', 'v', 'provenance', 'source', 'actor', 'scope', 'data', 'hash'] as const;

function hex64(r: Rng): string {
  let out = '';
  for (let i = 0; i < 64; i += 1) out += '0123456789abcdef'.charAt(r.int(16));
  return out;
}

function randomEnvelope(r: Rng): EventEnvelope {
  const seq = 1 + r.int(1000);
  const actors: ActorRef[] = [{ kind: 'user' }, { kind: 'agent', agentId: makeId('agt', r.int(2 ** 40), r) }, { kind: 'system', module: 'journal' }];
  const e: EventEnvelope = {
    seq, id: makeId('evt', r.int(2 ** 40), r), ts: r.int(2 ** 40), type: r.pick(TYPES), v: 1 + r.int(3), provenance: r.pick(PROVENANCES),
    source: { plugin: 'builtin.journal', version: `0.${r.int(9)}.0` }, actor: r.pick(actors), scope: {}, data: jsonValue(r), hash: hex64(r),
  };
  if (r.next() < 0.5) e.scope = { rootTaskId: makeId('tsk', r.int(2 ** 40), r) };
  if (r.next() < 0.5) e.corr = makeId('tcl', r.int(2 ** 40), r);
  if (seq > 1 && r.next() < 0.5) e.cause = 1 + r.int(seq - 1);
  if (r.next() < 0.3) e.blobs = [{ hash: hex64(r), size: r.int(1e6), mime: 'image/png' }];
  if (r.next() < 0.2) e.via = { plugin: 'com.example.crm', trust: 'trusted' };
  return e;
}

test('[CR-03] 性质：随机的合格信封经 JSON 往返仍合格且相等；删掉任一必填字段就不合格', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const r = rng(seed);
    const e = randomEnvelope(r);
    assert.deepEqual(parseJson(JSON.stringify(e), eventEnvelope), { ok: true, value: e }, `种子 ${seed}`);
    const broken: Record<string, unknown> = { ...e };
    const key = r.pick(REQUIRED);
    delete broken[key];
    assert.deepEqual(issues(eventEnvelope.check(broken)), [{ path: key, message: '缺少必填字段' }], `种子 ${seed}：${key}`);
  }
});

test('[I-17] BlobRef.containsSecret：按原样存的内容命中已保存的密钥时才带，只能是 true（01 第 1.2、6.4 节，Z-383）', () => {
  const copied: BlobRef = { hash: HASH, size: 4096, mime: 'text/x-shellscript', name: 'deploy.sh', containsSecret: true };
  assert.equal(blobRef.check(copied).ok, true);
  assert.equal(blobRef.check({ ...copied, containsSecret: false }).ok, false);
  assert.equal(blobRef.check({ ...copied, containsSecret: 'yes' }).ok, false);
  const { containsSecret: _flag, ...clean } = copied;
  assert.equal(blobRef.check(clean).ok, true);
});
