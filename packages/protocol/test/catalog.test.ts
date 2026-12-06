// The framework of the catalogue of events (01 Section 2.5, 5.3): a catalogue of toys, not dependent on the type of field.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  array, createEventCatalog, defineEvents, integer, literal, modelText, modelTextPaths, object, optional, schemasAtPath, union,
  type EventDraft, type EventEnvelope, type EventType, type EventTypeSpec, type ModelText,
} from '../src/index.js';

interface DemoData {
  'demo.note_taken': { note: ModelText; items: { brief: ModelText; size: number }[]; extra?: { why: ModelText } };
  'demo.count_changed': { count: number };
}

const noteTaken = object({
  note: modelText, items: array(object({ brief: modelText, size: integer({ min: 0 }) })), extra: optional(object({ why: modelText })),
});

const DEMO = defineEvents<DemoData>({
  'demo.note_taken': {
    owner: '04', producers: ['runtime'], scope: ['agentId'], corr: 'optional', payload: noteTaken, blobs: 'optional',
  },
  'demo.count_changed': {
    v: 2, owner: '01', producers: ['journal', 'kernel'], provenance: ['observed', 'model'], scope: [], corr: 'required',
    payload: object({ count: integer({ min: 0 }) }), blobs: 'none', durable: false, volatile: ['count'],
    upcast: { 1: (old: unknown) => ({ count: typeof old === 'object' && old !== null && 'n' in old ? old.n : 0 }) },
  },
});

const catalog = createEventCatalog('7', DEMO);

function draft(over: Partial<EventDraft> = {}): EventDraft {
  return {
    type: 'demo.note_taken', provenance: 'observed', actor: { kind: 'agent', agentId: 'agt_01J0000000000000000000000A' },
    scope: { agentId: 'agt_01J0000000000000000000000A' }, data: { note: { modelText: 'hi' }, items: [] }, ...over,
  };
}

function paths(result: { ok: boolean; issues?: readonly { path: string }[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((issue) => issue.path);
}

test('[CR-11] defineEvents：键就是类型名，v 不写为 1，durable 不写为 true，来源性质不写为 observed，按类型名排序', () => {
  assert.deepEqual(DEMO.map((spec) => spec.type), ['demo.count_changed', 'demo.note_taken']);
  const note = DEMO.find((spec) => spec.type === 'demo.note_taken');
  assert.ok(note);
  assert.equal(note.v, 1);
  assert.equal(note.durable, true);
  assert.deepEqual(note.provenance, ['observed']);
  const count = DEMO.find((spec) => spec.type === 'demo.count_changed');
  assert.ok(count);
  assert.equal(count.v, 2);
  assert.equal(count.durable, false);
  assert.deepEqual(count.volatile, ['count']);
  assert.ok(Object.isFrozen(DEMO) && Object.isFrozen(note));
});

// The overall comparison is: EventTypeSpec Yes.modelText fields, check:modeltext It's a model text reading. It's only a whole transfer.
test('[CR-12] defineEvents：modelText 由校验规则推出，嵌套对象、数组元素、可选字段里的 ModelText 都列出', () => {
  assert.deepEqual(DEMO.find((spec) => spec.type === 'demo.note_taken'), {
    type: 'demo.note_taken', v: 1, owner: '04', producers: ['runtime'], provenance: ['observed'], scope: ['agentId'], corr: 'optional',
    payload: noteTaken, modelText: ['extra.why', 'items[].brief', 'note'], blobs: 'optional', durable: true,
  });
  assert.deepEqual(modelTextPaths(object({ count: integer() })), []);
});

test('[CR-12] modelTextPaths、schemasAtPath：联合的几种写法里同一路径只列一次；走不通的路径给空', () => {
  const either = object({ reply: union(object({ kind: literal('a'), text: modelText }), object({ kind: literal('b'), text: modelText })) });
  assert.deepEqual(modelTextPaths(either), ['reply.text']);
  assert.deepEqual(schemasAtPath(either, 'reply.text').map((schema) => schema.name), ['ModelText', 'ModelText']);
  assert.deepEqual(schemasAtPath(noteTaken, 'items[].brief').map((schema) => schema.name), ['ModelText']);
  assert.deepEqual(schemasAtPath(noteTaken, 'items[].size').map((schema) => schema.name), ['integer']);
  assert.deepEqual(schemasAtPath(noteTaken, 'items.brief'), []);
  assert.deepEqual(schemasAtPath(noteTaken, 'nope'), []);
});

test('[CR-11] createEventCatalog：带版本，类型按名字排序，按名字取说明；没登记的取不到', () => {
  assert.equal(catalog.version, '7');
  assert.deepEqual(catalog.types, ['demo.count_changed', 'demo.note_taken']);
  assert.equal(catalog.get('demo.note_taken')?.owner, '04');
  assert.equal(catalog.get('demo.nothing'), undefined);
  assert.equal(catalog.get('toString'), undefined);
});

function bareSpec(type: EventType, v = 1): EventTypeSpec {
  return {
    type, v, owner: '01', producers: ['journal'], provenance: ['observed'], scope: [], corr: 'none', payload: object({}), modelText: [],
    blobs: 'none', durable: true,
  };
}

test('[CR-11] createEventCatalog：重名、类型名不合 01 第 5.1 节、v 不是正整数、版本为空都是程序缺陷，抛错', () => {
  assert.throws(() => createEventCatalog('1', [bareSpec('demo.same'), bareSpec('demo.same')]), /重复/);
  assert.throws(() => createEventCatalog('1', [bareSpec('Demo.Bad')]), /类型名/);
  assert.throws(() => createEventCatalog('1', [bareSpec('demo.zero', 0)]), /版本/);
  assert.throws(() => createEventCatalog('', [bareSpec('demo.ok')]), /目录版本/);
  assert.throws(() => defineEvents<{ 'Demo.bad': { n: number } }>({
    'Demo.bad': { owner: '01', producers: ['journal'], scope: [], corr: 'none', payload: object({ n: integer() }), blobs: 'none' },
  }), /类型名/);
});

test('[I-02] checkDraft：合乎目录的草稿原样返回', () => {
  const ok = draft();
  assert.deepEqual(catalog.checkDraft(ok, 'runtime'), { ok: true, value: ok });
});

test('[I-02] checkDraft：类型没登记、版本比当前新、数据不合格，各报在对应字段上', () => {
  assert.deepEqual(paths(catalog.checkDraft(draft({ type: 'demo.nothing' }), 'runtime')), ['type']);
  assert.deepEqual(paths(catalog.checkDraft(draft({ v: 2 }), 'runtime')), ['v']);
  assert.deepEqual(paths(catalog.checkDraft(draft({ data: { note: 'hi', items: [] } }), 'runtime')), ['data.note']);
  assert.deepEqual(paths(catalog.checkDraft(draft({ data: { note: { modelText: 'x' }, items: [{ brief: { modelText: 'b' } }] } }), 'runtime')), ['data.items[0].size']);
});

test('[I-02] [I-19] checkDraft：来源性质、产生模块不在允许范围内都不合格', () => {
  assert.deepEqual(paths(catalog.checkDraft(draft({ provenance: 'model' }), 'runtime')), ['provenance']);
  const byKernel = catalog.checkDraft(draft(), 'kernel');
  assert.equal(byKernel.ok, false);
  if (!byKernel.ok) assert.match(byKernel.issues[0]?.message ?? '', /kernel/);
});

test('[I-02] checkDraft：必填关联缺了、关联号该有没有或不该有却有、大块内容规则不符，都不合格', () => {
  assert.deepEqual(paths(catalog.checkDraft(draft({ scope: {} }), 'runtime')), ['scope.agentId']);
  const counted = { type: 'demo.count_changed' as const, provenance: 'observed' as const, actor: { kind: 'system' as const, module: 'test' }, scope: {}, data: { count: 1 } };
  assert.deepEqual(paths(catalog.checkDraft(counted, 'journal')), ['corr']);
  assert.equal(catalog.checkDraft({ ...counted, corr: 'c1' }, 'journal').ok, true);
  const blob = { hash: 'a'.repeat(64), size: 1, mime: 'text/plain' };
  assert.deepEqual(paths(catalog.checkDraft({ ...counted, corr: 'c1', blobs: [blob] }, 'journal')), ['blobs']);
  assert.equal(catalog.checkDraft(draft({ blobs: [blob] }), 'runtime').ok, true);
  assert.deepEqual(paths(catalog.checkDraft(draft({ corr: '' }), 'runtime')), ['corr']);
});

test('[I-02] checkDraft：旧版本的数据先按 upcast 升到当前版本再校验', () => {
  const old = { type: 'demo.count_changed' as const, v: 1, provenance: 'observed' as const, actor: { kind: 'system' as const, module: 'test' }, scope: {}, corr: 'c1', data: { n: 3 } };
  assert.equal(catalog.checkDraft(old, 'journal').ok, true);
  assert.deepEqual(paths(catalog.checkDraft({ ...old, data: { n: -1 } }, 'journal')), ['data.count']);
});

function envelope(over: Partial<EventEnvelope>): EventEnvelope {
  return {
    seq: 5, id: 'evt_01J0000000000000000000000A', ts: 1, type: 'demo.count_changed', v: 1, provenance: 'observed',
    source: { plugin: 'builtin.journal', version: '0.1.0' }, actor: { kind: 'system', module: 'test' }, scope: {}, corr: 'c1',
    data: { n: 4 }, hash: 'b'.repeat(64), ...over,
  };
}

test('[I-02] upcast：读取时把旧版本升到当前版本；当前版本原样返回；没登记、比当前新、缺转换函数的给 undefined', () => {
  assert.deepEqual(catalog.upcast(envelope({})), envelope({ v: 2, data: { count: 4 } }));
  const current = envelope({ v: 2, data: { count: 1 } });
  assert.equal(catalog.upcast(current), current);
  assert.equal(catalog.upcast(envelope({ type: 'demo.nothing' })), undefined);
  assert.equal(catalog.upcast(envelope({ v: 3 })), undefined);
  const noUpcast = createEventCatalog('1', defineEvents<{ 'demo.count_changed': { count: number } }>({
    'demo.count_changed': { v: 2, owner: '01', producers: ['journal'], scope: [], corr: 'none', payload: object({ count: integer() }), blobs: 'none' },
  }));
  assert.equal(noUpcast.upcast(envelope({})), undefined);
  assert.deepEqual(paths(noUpcast.checkDraft({ type: 'demo.count_changed', v: 1, provenance: 'observed', actor: { kind: 'system', module: 't' }, scope: {}, data: { n: 1 } }, 'journal')), ['v']);
});

test('[CR-11] 目录的说明不可改：取出来的说明和类型清单都是冻结的', () => {
  const spec = catalog.get('demo.note_taken');
  assert.ok(spec && Object.isFrozen(spec) && Object.isFrozen(catalog.types));
  assert.ok(Object.isFrozen(spec.scope) && Object.isFrozen(spec.producers) && Object.isFrozen(spec.provenance));
});
