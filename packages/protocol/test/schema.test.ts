import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boolean, integer, literal, named, number, object, optional, refine, string,
  type Checked, type Infer, type Schema, type SchemaIssue,
} from '../src/index.js';

function issuesOf<T>(result: Checked<T>): readonly SchemaIssue[] {
  if (result.ok) assert.fail('应当不合格，却通过了');
  return result.issues;
}

function expectOk<T>(schema: Schema<T>, value: unknown): void {
  const result = schema.check(value);
  assert.deepEqual(result.ok ? [] : result.issues, []);
  assert.ok(result.ok && result.value === value, '合格的值原样返回（同一个引用）');
}

test('[CR-03] string：只认字符串，长度与格式按选项查', () => {
  expectOk(string(), '');
  expectOk(string({ minLength: 1, maxLength: 3, pattern: /^[a-z]+$/ }), 'abc');
  assert.deepEqual(issuesOf(string().check(1)), [{ path: '', message: '应为字符串，实际是数' }]);
  assert.deepEqual(issuesOf(string({ minLength: 2 }).check('a')), [{ path: '', message: '长度应不少于 2' }]);
  assert.deepEqual(issuesOf(string({ maxLength: 2 }).check('abc')), [{ path: '', message: '长度应不超过 2' }]);
  assert.deepEqual(issuesOf(string({ pattern: /^a+$/ }).check('b')), [{ path: '', message: '应匹配 /^a+$/' }]);
});

test('带 g 或 y 标志的正则会在两次匹配之间记住位置，构造时就拒绝', () => {
  assert.throws(() => string({ pattern: /a/g }), /g 或 y/);
  assert.throws(() => string({ pattern: /a/y }), /g 或 y/);
});

test('[CR-03] number 与 integer：NaN、无穷大不算数；整数要在安全范围内；上下限', () => {
  expectOk(number(), -1.5);
  expectOk(integer({ min: 0, max: 10 }), 10);
  assert.deepEqual(issuesOf(number().check(Number.NaN)), [{ path: '', message: '应为有限的数，实际是NaN' }]);
  assert.deepEqual(issuesOf(number().check(Number.NEGATIVE_INFINITY)), [{ path: '', message: '应为有限的数，实际是无穷大' }]);
  assert.deepEqual(issuesOf(number().check('1')), [{ path: '', message: '应为有限的数，实际是字符串' }]);
  assert.deepEqual(issuesOf(integer().check(1.5)), [{ path: '', message: '应为整数，实际是数' }]);
  assert.deepEqual(issuesOf(integer().check(2 ** 53)), [{ path: '', message: '应为整数，实际是数' }]);
  assert.deepEqual(issuesOf(integer({ min: 1 }).check(0)), [{ path: '', message: '应不小于 1' }]);
  assert.deepEqual(issuesOf(number({ max: 1 }).check(1.5)), [{ path: '', message: '应不大于 1' }]);
});

test('[CR-03] boolean 与 literal', () => {
  expectOk(boolean(), false);
  expectOk(literal('user'), 'user');
  expectOk(literal(null), null);
  expectOk(literal(0), 0);
  assert.deepEqual(issuesOf(boolean().check(0)), [{ path: '', message: '应为布尔值，实际是数' }]);
  assert.deepEqual(issuesOf(literal('user').check('agent')), [{ path: '', message: '应为 "user"，实际是字符串' }]);
  assert.deepEqual(issuesOf(literal(null).check(undefined)), [{ path: '', message: '应为 null，实际是undefined' }]);
});

test('[CR-03] object：缺必填字段、不认识的字段、嵌套字段都报，路径写到字段', () => {
  const schema = object({ kind: literal('agent'), inner: object({ n: integer() }), note: optional(string()) });
  expectOk(schema, { kind: 'agent', inner: { n: 1 } });
  expectOk(schema, { kind: 'agent', inner: { n: 1 }, note: '' });
  assert.deepEqual(issuesOf(schema.check({ inner: { n: 1.5 }, extra: 1, 'x y': 2 })), [
    { path: 'kind', message: '缺少必填字段' },
    { path: 'inner.n', message: '应为整数，实际是数' },
    { path: 'extra', message: '不认识的字段' },
    { path: '["x y"]', message: '不认识的字段' },
  ]);
});

test('[CR-03] optional：缺了可以，写了就要合格，写成 undefined 不算合格', () => {
  const schema = object({ note: optional(string()) });
  expectOk(schema, {});
  assert.deepEqual(issuesOf(schema.check({ note: undefined })), [{ path: 'note', message: '应为字符串，实际是undefined' }]);
  assert.deepEqual(issuesOf(schema.check({ note: 1 })), [{ path: 'note', message: '应为字符串，实际是数' }]);
});

test('[CR-03] object 只认普通对象：数组、Map、类的实例、null 都不算', () => {
  const schema = object({});
  expectOk(schema, Object.create(null));
  for (const value of [[], new Map(), new (class Box {})(), null]) {
    assert.equal(schema.check(value).ok, false);
  }
  assert.deepEqual(issuesOf(schema.check([])), [{ path: '', message: '应为对象，实际是数组' }]);
  assert.deepEqual(issuesOf(schema.check(new Map())), [{ path: '', message: '应为对象，实际是非普通对象' }]);
});

test('object 的 unknownKeys: ignore：不认识的字段不查、原样保留', () => {
  const schema = object({ a: integer() }, { unknownKeys: 'ignore' });
  expectOk(schema, { a: 1, extra: { anything: true } });
  assert.deepEqual(issuesOf(schema.check({ extra: 1 })), [{ path: 'a', message: '缺少必填字段' }]);
});

test('refine：先过基础规则，再按规则名报；类型可以收窄', () => {
  const base = string();
  const xs = refine(base, 'x 开头', (value: string): value is `x${string}` => value.startsWith('x'));
  const result = xs.check('xyz');
  const narrowed: `x${string}` = result.ok ? result.value : 'x';
  assert.equal(narrowed, 'xyz');
  assert.deepEqual(issuesOf(xs.check('abc')), [{ path: '', message: '不符合：x 开头' }]);
  assert.deepEqual(issuesOf(xs.check(1)), [{ path: '', message: '应为字符串，实际是数' }]);
  assert.equal(xs.shape.kind, 'refine');
  assert.equal(xs.shape.kind === 'refine' && xs.shape.base, base);
  assert.equal(xs.shape.kind === 'refine' && xs.shape.rule, 'x 开头');
});

test('named 只改名字，校验与结构不变；shape 露出字段和是否可选', () => {
  const inner = object({ a: string(), b: optional(integer()) });
  const schema = named('Pair', inner);
  assert.equal(schema.name, 'Pair');
  assert.equal(schema.shape, inner.shape);
  assert.equal(schema.check({ a: '', b: 1 }).ok, true);
  assert.equal(schema.check({ b: 1 }).ok, false);
  const shape = schema.shape;
  assert.equal(shape.kind, 'object');
  if (shape.kind !== 'object') return;
  assert.deepEqual(Object.keys(shape.fields), ['a', 'b']);
  assert.equal(shape.fields['b']?.optional, true);
  assert.equal(shape.unknownKeys, 'reject');
});

test('Infer 由定义推出类型：必填、可选字段照定义', () => {
  const schema = object({ a: string(), b: optional(integer()), c: literal('x') });
  const full: Infer<typeof schema> = { a: '', b: 1, c: 'x' };
  const minimal: Infer<typeof schema> = { a: '', c: 'x' };
  assert.equal(schema.check(full).ok && schema.check(minimal).ok, true);
});
