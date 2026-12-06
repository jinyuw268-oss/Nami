import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  array, boolean, integer, json, literal, named, number, object, optional, record, refine, string, union,
  type Checked, type Infer, type Schema, type SchemaIssue,
} from '../src/index.js';
import { anyValue, jsonValue, rng } from './support/random.js';

function issuesOf<T>(result: Checked<T>): readonly SchemaIssue[] {
  if (result.ok) assert.fail('应当不合格，却通过了');
  return result.issues;
}

function expectOk<T>(schema: Schema<T>, value: unknown): void {
  const result = schema.check(value);
  assert.deepEqual(result.ok ? [] : result.issues, []);
  assert.ok(result.ok && result.value === value, '合格的值原样返回（同一个引用）');
}

const actor = union(
  object({ kind: literal('user'), deviceId: optional(string()) }),
  object({ kind: literal('agent'), agentId: string() }),
);

test('[CR-03] union：各项是带同一个字面量字段的对象时按它分派，问题报在那一种写法里', () => {
  expectOk(actor, { kind: 'user' });
  expectOk(actor, { kind: 'agent', agentId: 'a' });
  assert.deepEqual(issuesOf(actor.check({ kind: 'agent', deviceId: 'd' })), [
    { path: 'agentId', message: '缺少必填字段' },
    { path: 'deviceId', message: '不认识的字段' },
  ]);
  assert.deepEqual(issuesOf(actor.check({ kind: 'robot' })), [{ path: 'kind', message: '应为 "user"、"agent" 之一，实际是字符串' }]);
  assert.deepEqual(issuesOf(actor.check({})), [{ path: 'kind', message: '缺少必填字段' }]);
  assert.deepEqual(issuesOf(actor.check('user')), [{ path: '', message: '应为对象，实际是字符串' }]);
  const typed: Infer<typeof actor> = { kind: 'agent', agentId: 'x' };
  assert.equal(actor.check(typed).ok, true);
});

test('[CR-03] union 不能分派时：都在顶层不合格就合成一条，否则报问题最少的那种写法', () => {
  assert.deepEqual(issuesOf(union(literal('a'), literal('b')).check('c')), [{ path: '', message: '应为 "a"、"b" 之一，实际是字符串' }]);
  assert.deepEqual(issuesOf(union(string(), integer()).check(true)), [{ path: '', message: '应为 string、integer 之一，实际是布尔值' }]);
  const nullable = union(object({ a: integer() }), literal(null));
  expectOk(nullable, null);
  assert.deepEqual(issuesOf(nullable.check({ a: 'x' })), [{ path: 'a', message: '应为整数，实际是字符串' }]);
});

test('[CR-03] array：逐个元素查，路径带下标；空位不算合格；长度上下限', () => {
  const list = array(integer(), { minLength: 1, maxLength: 3 });
  expectOk(list, [1, 2]);
  assert.deepEqual(issuesOf(list.check([1, 'x'])), [{ path: '[1]', message: '应为整数，实际是字符串' }]);
  assert.deepEqual(issuesOf(list.check([1, , 3])), [{ path: '[1]', message: '应为整数，实际是undefined' }]);
  assert.deepEqual(issuesOf(list.check([])), [{ path: '', message: '长度应不少于 1' }]);
  assert.deepEqual(issuesOf(list.check([1, 2, 3, 4])), [{ path: '', message: '长度应不超过 3' }]);
  assert.deepEqual(issuesOf(list.check({ 0: 1 })), [{ path: '', message: '应为数组，实际是对象' }]);
  assert.deepEqual(issuesOf(object({ items: list }).check({ items: [0, 1.5] })), [{ path: 'items[1]', message: '应为整数，实际是数' }]);
});

test('[CR-03] record：值逐个查，给了键的规则也查键', () => {
  const lowerKeys = record(boolean(), { key: string({ pattern: /^[a-z]+$/ }) });
  expectOk(lowerKeys, { a: true, bc: false });
  expectOk(record(number()), {});
  assert.deepEqual(issuesOf(lowerKeys.check({ a: 1, B: true })), [
    { path: 'a', message: '应为布尔值，实际是数' },
    { path: 'B', message: '应匹配 /^[a-z]+$/' },
  ]);
  assert.deepEqual(issuesOf(lowerKeys.check([])), [{ path: '', message: '应为对象，实际是数组' }]);
});

test('[CR-03] json：只认能写成 JSON 的值；循环引用报问题、不抛错', () => {
  expectOk(json(), { a: [1, 'x', null, { b: false }], c: -2.5 });
  const cyclic: Record<string, unknown> = { a: 1 };
  cyclic['self'] = cyclic;
  assert.deepEqual(issuesOf(json().check(cyclic)), [{ path: 'self', message: '有循环引用' }]);
  assert.deepEqual(issuesOf(json().check({ a: undefined, b: [Number.NaN], c: new Map(), d: 1n })), [
    { path: 'a', message: '应为可写成 JSON 的值，实际是undefined' },
    { path: 'b[0]', message: '应为可写成 JSON 的值，实际是NaN' },
    { path: 'c', message: '应为可写成 JSON 的值，实际是非普通对象' },
    { path: 'd', message: '应为可写成 JSON 的值，实际是bigint' },
  ]);
  const shared = { x: 1 };
  expectOk(json(), { a: shared, b: shared });
});

test('shape 露出组合的结构：union 的各项、array 的元素、record 的值与键', () => {
  const item = integer();
  const keys = string();
  assert.deepEqual(array(item).shape, { kind: 'array', item });
  assert.deepEqual(record(item, { key: keys }).shape, { kind: 'record', key: keys, value: item });
  const shape = actor.shape;
  assert.equal(shape.kind === 'union' && shape.options.length, 2);
  assert.equal(json().shape.kind, 'json');
});

test('[CR-06] 性质：任何输入 check 都不抛错，合格时原样返回', () => {
  const schemas: readonly Schema<unknown>[] = [
    string(), number(), integer(), boolean(), literal('a'), json(), actor, union(string(), literal(null)),
    object({ a: optional(string()) }), object({ a: integer() }, { unknownKeys: 'ignore' }), array(json()), record(json()),
    named('Named', array(integer())), refine(string(), '非空', (value) => value.length > 0),
  ];
  for (let seed = 1; seed <= 400; seed += 1) {
    const value = anyValue(rng(seed));
    for (const schema of schemas) {
      const result = schema.check(value);
      if (result.ok) assert.equal(result.value, value, `种子 ${seed}`);
      else assert.ok(result.issues.length > 0, `种子 ${seed}：不合格时至少有一条问题`);
    }
  }
});

test('性质：随机生成的 JSON 值都过 json()', () => {
  for (let seed = 1; seed <= 400; seed += 1) {
    const value = jsonValue(rng(seed));
    assert.deepEqual(json().check(value), { ok: true, value }, `种子 ${seed}`);
  }
});
