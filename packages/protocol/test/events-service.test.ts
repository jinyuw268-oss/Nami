// service, journal, blob (i) Events in three areas (01 § 3.2; service.owner_confirm_declined Section 14 of the Second Report.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXPORT_INCLUDE_DEFAULT, coreEventCatalog, type EventDraft, type EventType } from '../src/index.js';

const HASH = 'a'.repeat(64);
const BLOB = { hash: 'b'.repeat(64), size: 120, mime: 'application/json' };
const COMPONENTS = {
  components: [{ slot: 'journal', plugin: 'builtin.journal', version: '0.1.0', trust: 'builtin', builtin: true, protected: true, state: 'active' }],
  assembly: { source: 'data_dir', revision: 3, drift: false },
};

function draft(type: EventType, data: unknown, over: Partial<EventDraft> = {}): EventDraft {
  return { type, provenance: 'observed', actor: { kind: 'system', module: 'service' }, scope: {}, data, ...over };
}

function issuePaths(d: EventDraft, producer: string): string[] {
  const result = coreEventCatalog.checkDraft(d, producer);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

// A complete sample of eligibility and generation module for each type
const VALID: readonly (readonly [EventType, string, unknown, Partial<EventDraft>?])[] = [
  ['service.started', 'service', { version: '0.1.0', mode: 'desktop', catalogVersion: '1', projectionVersion: 'agents@1', components: COMPONENTS }],
  ['service.recovered', 'service', { interrupted: [{ type: 'tool.call_interrupted', count: 2 }, { type: 'task.paused', count: 1 }] }],
  ['service.stopping', 'service', { reason: 'shell' }],
  ['service.owner_confirm_declined', 'kernel', {
    confirmId: 'oc-1', purpose: 'journal_clear_all', title: '清空全部历史', decision: 'expired', via: 'shell_dialog', requestedBy: { kind: 'user' },
  }],
  ['journal.segment_opened', 'journal', { segment: 2, format: 1, prevLastSeq: 4200, prevLastHash: HASH }],
  ['journal.checkpoint', 'journal', { projectionVersion: 'agents@1', atSeq: 4201, state: BLOB }, { blobs: [BLOB] }],
  ['journal.segment_removed', 'journal', { segment: 1, lastSeq: 4200, reason: 'user_clear_all', confirmedVia: 'shell_dialog' }],
  ['journal.exported', 'journal', {
    exportId: 'exp_01J0000000000000000000000A', fromSeq: 1, toSeq: 900, rootTaskIds: ['tsk_01J0000000000000000000000A'],
    included: { screenshots: false, fileBackups: false }, redactions: 3, manifestHash: HASH, path: '/work/exports/exp-1',
  }],
  ['journal.retention_changed', 'journal', { policy: { keyframes: { days: 30, maxBytes: 5e9 }, otherBlobs: { days: 180, maxBytes: 1e10 } } }],
  ['blob.purged', 'journal', { hash: HASH, reason: 'retention' }],
];

test('[I-02] service、journal、blob：每种类型的完整样例都合乎目录', () => {
  for (const [type, producer, data, over] of VALID) assert.deepEqual(issuePaths(draft(type, data, over), producer), [], type);
  assert.deepEqual(VALID.map(([type]) => type).sort(), coreEventCatalog.types.filter((t) => /^(service|journal|blob)\./.test(t)));
});

test('[I-02] service.started：mode 只有 desktop、standalone；components 照 02 的 ComponentsReport 查', () => {
  const base = { version: '0.1.0', mode: 'desktop', catalogVersion: '1', projectionVersion: 'agents@1', components: COMPONENTS };
  assert.deepEqual(issuePaths(draft('service.started', { ...base, mode: 'cli' }), 'service'), ['data.mode']);
  assert.deepEqual(issuePaths(draft('service.started', { ...base, components: { components: [], assembly: { source: 'x', revision: 1, drift: false } } }), 'service'),
    ['data.components.assembly.source']);
  const { catalogVersion: _omitted, ...noCatalog } = base;
  assert.deepEqual(issuePaths(draft('service.started', noCatalog), 'service'), ['data.catalogVersion']);
});

test('[I-02] service.started 只有 service 能写；service.owner_confirm_declined 只有 kernel 能写', () => {
  const started = VALID[0];
  assert.ok(started);
  assert.equal(coreEventCatalog.checkDraft(draft(started[0], started[2]), 'journal').ok, false);
  const declined = VALID[3];
  assert.ok(declined);
  assert.equal(coreEventCatalog.checkDraft(draft(declined[0], declined[2]), 'service').ok, false);
});

test('[I-02] service.stopping、service.owner_confirm_declined、blob.purged：取值表之外的都不合格', () => {
  assert.deepEqual(issuePaths(draft('service.stopping', { reason: 'crash' }), 'service'), ['data.reason']);
  const declined = { confirmId: 'oc-1', purpose: 'install', title: 't', decision: 'confirmed', via: 'terminal', requestedBy: { kind: 'user' } };
  assert.deepEqual(issuePaths(draft('service.owner_confirm_declined', declined), 'kernel'), ['data.decision']);
  assert.deepEqual(issuePaths(draft('service.owner_confirm_declined', { ...declined, decision: 'declined', purpose: 'format_disk' }), 'kernel'), ['data.purpose']);
  assert.deepEqual(issuePaths(draft('blob.purged', { hash: 'ABC', reason: 'user' }), 'journal'), ['data.hash']);
});

test('[I-01] journal.segment_opened：上一段末尾的序号和哈希成对，空记录是 0 和空串（01 第 6.3、6.7 节）', () => {
  assert.deepEqual(issuePaths(draft('journal.segment_opened', { segment: 1, format: 1, prevLastSeq: 0, prevLastHash: '' }), 'journal'), []);
  assert.deepEqual(issuePaths(draft('journal.segment_opened', { segment: 2, format: 1, prevLastSeq: 9, prevLastHash: '' }), 'journal'), ['data']);
  assert.deepEqual(issuePaths(draft('journal.segment_opened', { segment: 2, format: 1, prevLastSeq: 9, prevLastHash: HASH.toUpperCase() }), 'journal'), ['data.prevLastHash']);
});

test('[I-18] journal.checkpoint：state 是大块内容引用，信封上必须列出大块内容', () => {
  const data = { projectionVersion: 'agents@1', atSeq: 4201, state: BLOB };
  assert.deepEqual(issuePaths(draft('journal.checkpoint', data), 'journal'), ['blobs']);
  assert.deepEqual(issuePaths(draft('journal.checkpoint', { ...data, state: 'blob' }, { blobs: [BLOB] }), 'journal'), ['data.state']);
});

test('[I-02] journal.segment_removed：清空全部历史时必须带 confirmedVia；按保存策略删的是预留取值', () => {
  assert.deepEqual(issuePaths(draft('journal.segment_removed', { segment: 1, lastSeq: 10, reason: 'user_clear_all' }), 'journal'), ['data']);
  assert.deepEqual(issuePaths(draft('journal.segment_removed', { segment: 1, lastSeq: 10, reason: 'retention' }), 'journal'), []);
  assert.deepEqual(issuePaths(draft('journal.segment_removed', { segment: 0, lastSeq: 10, reason: 'retention' }), 'journal'), ['data.segment']);
});

test('[I-02] journal.exported、journal.retention_changed：缺字段、写错标识前缀都不合格', () => {
  const exported = { exportId: 'exp_01J0000000000000000000000A', fromSeq: 1, toSeq: 9, included: { screenshots: true, fileBackups: false }, redactions: 0, manifestHash: HASH, path: '/work/x' };
  assert.deepEqual(issuePaths(draft('journal.exported', exported), 'journal'), []);
  assert.deepEqual(issuePaths(draft('journal.exported', { ...exported, exportId: 'evt_01J0000000000000000000000A' }), 'journal'), ['data.exportId']);
  assert.deepEqual(issuePaths(draft('journal.exported', { ...exported, included: { screenshots: true } }), 'journal'), ['data.included.fileBackups']);
  assert.deepEqual(issuePaths(draft('journal.retention_changed', { policy: { keyframes: { days: 30, maxBytes: 1 } } }), 'journal'), ['data.policy.otherBlobs']);
});

test('[I-02] service.recovered：interrupted 每项是补写的事件类型和条数', () => {
  assert.deepEqual(issuePaths(draft('service.recovered', { interrupted: [] }), 'service'), []);
  assert.deepEqual(issuePaths(draft('service.recovered', { interrupted: [{ type: 'Tool.X', count: 1 }] }), 'service'), ['data.interrupted[0].type']);
  assert.deepEqual(issuePaths(draft('service.recovered', {}), 'service'), ['data.interrupted']);
});

test('导出是否带文件的 fileBackups 默认是关', () => {
  assert.equal(EXPORT_INCLUDE_DEFAULT.fileBackups, false);
  assert.equal(EXPORT_INCLUDE_DEFAULT.screenshots, false);
});

test('[CR-11] service.started：projectionVersion、catalogVersion 是随构建变的字段，列进 volatile（Z-459）', () => {
  assert.deepEqual(coreEventCatalog.get('service.started')?.volatile, ['projectionVersion', 'catalogVersion']);
});
