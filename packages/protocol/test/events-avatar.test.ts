// avatar Events in the field (01 Section 3.9; 09 Section 11.1 completed): one complete and qualified sample for each type, at least one unqualified sample, using the core catalogue checkDraft Cha.
// This bag doesn't touch image material: assets/locked/The next seven Zhang Li, DeepSeek The four positions are all in the final form, but the bean bag can be swiped, scaled, flipped, and not redrawn; only the data format here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AVATAR_EVENTS, avatarPackImportedData, avatarPackRemovedData, coreEventCatalog, POSE_NAMES,
  type ActorRef, type EventDraft, type EventType, type Schema,
} from '../src/index.js';

const SYSTEM: ActorRef = { kind: 'system', module: 'avatars' };
const HASH = 'ab'.repeat(32);

function draftOf(type: EventType, data: unknown): EventDraft {
  return { type, provenance: 'observed', actor: SYSTEM, scope: {}, data };
}

function issuePaths(draft: EventDraft): string[] {
  const spec = coreEventCatalog.get(draft.type);
  assert.ok(spec, `${draft.type} 没有登记`);
  const producer = spec.producers[0];
  assert.ok(producer, draft.type);
  const result = coreEventCatalog.checkDraft(draft, producer);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

const IMPORTED = {
  packId: 'local.deepseek', name: 'DeepSeek', license: { kind: 'user_declared', summary: '自己画的，只在本机用' },
  poses: ['typing', 'raise_hand', 'walk_carry', 'error'], version: '0.1.0', hasChibi: true,
  brand: { company: 'DeepSeek', clearance: 'not_checked' }, distribution: 'local_only', contentHash: HASH, replaced: false,
  warnings: ['brand_not_cleared', 'ai_tool_unknown'],
};

function without(data: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(data).filter(([name]) => name !== key));
}

test('[I-02] avatar 领域登记了 2 种类型，归 09、产生者 avatars、observed、没有任务范围、不带 corr、不引用大块内容', () => {
  assert.deepEqual(AVATAR_EVENTS.map((spec) => spec.type), ['avatar.pack_imported', 'avatar.pack_removed']);
  const schemas: ReadonlyMap<string, Schema<unknown>> = new Map<string, Schema<unknown>>([
    ['avatar.pack_imported', avatarPackImportedData], ['avatar.pack_removed', avatarPackRemovedData],
  ]);
  for (const [type, payload] of schemas) {
    assert.deepEqual(coreEventCatalog.get(type), {
      type, v: 1, owner: '09', producers: ['avatars'], provenance: ['observed'], scope: [], corr: 'none', payload, modelText: [], blobs: 'none',
      durable: true,
    }, type);
  }
});

test('[I-02] avatar.pack_imported：完整样例合格；没有品牌、替换了旧包、没有警告也合格', () => {
  const full = draftOf('avatar.pack_imported', IMPORTED);
  assert.deepEqual(coreEventCatalog.checkDraft(full, 'avatars'), { ok: true, value: full });
  assert.deepEqual(issuePaths(draftOf('avatar.pack_imported', without(IMPORTED, 'brand'))), []);
  assert.deepEqual(issuePaths(draftOf('avatar.pack_imported', { ...IMPORTED, replaced: true, warnings: [], hasChibi: false, poses: [] })), []);
});

test('[I-02] avatar.pack_imported：缺必填字段、取值不对、摘要或标识写法不对，问题报在对应字段上', () => {
  const bad: readonly (readonly [string, unknown, string])[] = [
    ['缺 version', without(IMPORTED, 'version'), 'data.version'],
    ['version 不是语义化版本', { ...IMPORTED, version: 'latest' }, 'data.version'],
    ['缺 contentHash', without(IMPORTED, 'contentHash'), 'data.contentHash'],
    ['contentHash 不是 64 位小写十六进制', { ...IMPORTED, contentHash: 'ABC' }, 'data.contentHash'],
    ['缺 replaced', without(IMPORTED, 'replaced'), 'data.replaced'],
    ['缺 hasChibi', without(IMPORTED, 'hasChibi'), 'data.hasChibi'],
    ['packId 要带 builtin. 或 local.', { ...IMPORTED, packId: 'deepseek' }, 'data.packId'],
    ['packId 的名字部分写法不对', { ...IMPORTED, packId: 'local.Deep Seek' }, 'data.packId'],
    ['姿势名不在 09 第 3 节的清单里', { ...IMPORTED, poses: ['typing', 'fly'] }, 'data.poses[1]'],
    ['license.kind 不在取值表里', { ...IMPORTED, license: { kind: 'mit', summary: 'x' } }, 'data.license.kind'],
    ['license 缺 summary', { ...IMPORTED, license: { kind: 'cc0' } }, 'data.license.summary'],
    ['brand.clearance 不在取值表里', { ...IMPORTED, brand: { company: 'x', clearance: 'maybe' } }, 'data.brand.clearance'],
    ['distribution 不在取值表里', { ...IMPORTED, distribution: 'public' }, 'data.distribution'],
    ['警告码不在 09 第 5 节的清单里', { ...IMPORTED, warnings: ['whatever'] }, 'data.warnings[0]'],
    ['名字不能为空', { ...IMPORTED, name: '' }, 'data.name'],
  ];
  for (const [note, data, path] of bad) {
    assert.ok(issuePaths(draftOf('avatar.pack_imported', data)).includes(path), `${note}应报 ${path}`);
  }
});

test('[I-02] avatar.pack_imported：姿势名 14 个、警告码 9 个、许可种类 6 个、核查状态 3 个都认 09 写的', () => {
  assert.equal(POSE_NAMES.length, 14);
  assert.deepEqual(issuePaths(draftOf('avatar.pack_imported', { ...IMPORTED, poses: [...POSE_NAMES] })), []);
  const warnings = [
    'base_pose_missing', 'pose_unknown', 'pose_extra_frames', 'unlisted_file', 'portrait_white_background', 'brand_without_comparison',
    'brand_not_cleared', 'ai_tool_unknown', 'rects_overlap',
  ];
  assert.deepEqual(issuePaths(draftOf('avatar.pack_imported', { ...IMPORTED, warnings })), []);
  for (const kind of ['cc0', 'cc_by', 'permissive', 'custom', 'user_declared', 'unknown']) {
    assert.deepEqual(issuePaths(draftOf('avatar.pack_imported', { ...IMPORTED, license: { kind, summary: 'x' } })), [], kind);
  }
  for (const clearance of ['not_checked', 'cleared', 'not_cleared']) {
    assert.deepEqual(issuePaths(draftOf('avatar.pack_imported', { ...IMPORTED, brand: { company: 'x', clearance } })), [], clearance);
  }
  assert.deepEqual(issuePaths(draftOf('avatar.pack_imported', { ...IMPORTED, packId: 'builtin.lobster' })), []);
});

test('[I-02] avatar.pack_imported：不认识的字段（如整份清单、文件路径）不收', () => {
  assert.deepEqual(issuePaths(draftOf('avatar.pack_imported', { ...IMPORTED, manifest: {} })), ['data.manifest']);
});

test('[I-02] avatar.pack_removed：完整样例合格；缺字段、取值不对报在对应字段上', () => {
  const good = draftOf('avatar.pack_removed', { packId: 'local.deepseek', reason: 'user' });
  assert.deepEqual(coreEventCatalog.checkDraft(good, 'avatars'), { ok: true, value: good });
  assert.ok(issuePaths(draftOf('avatar.pack_removed', { reason: 'user' })).includes('data.packId'));
  assert.ok(issuePaths(draftOf('avatar.pack_removed', { packId: 'local.deepseek' })).includes('data.reason'));
  assert.ok(issuePaths(draftOf('avatar.pack_removed', { packId: 'local.deepseek', reason: 'system' })).includes('data.reason'));
  assert.ok(issuePaths(draftOf('avatar.pack_removed', { packId: 'Local.X', reason: 'user' })).includes('data.packId'));
});

test('[I-02] avatar 事件的产生者只有 avatars；来源性质只有 observed；带 corr 要报', () => {
  const good = draftOf('avatar.pack_removed', { packId: 'local.deepseek', reason: 'user' });
  assert.equal(coreEventCatalog.checkDraft(good, 'gateway').ok, false);
  assert.deepEqual(issuePaths({ ...good, provenance: 'external' }), ['provenance']);
  assert.deepEqual(issuePaths({ ...good, corr: 'x' }), ['corr']);
});
