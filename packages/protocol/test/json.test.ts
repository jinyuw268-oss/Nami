import { test } from 'node:test';
import assert from 'node:assert/strict';
import { integer, json, object, parseJson, string } from '../src/index.js';
import { jsonValue, rng, text } from './support/random.js';

test('[CR-03] parseJson：合格的文本按 schema 收窄后交出', () => {
  const result = parseJson('{"a":1,"b":"x"}', object({ a: integer(), b: string() }));
  assert.deepEqual(result, { ok: true, value: { a: 1, b: 'x' } });
});

test('[CR-03] parseJson：不合 schema 的问题照 schema 报', () => {
  assert.deepEqual(parseJson('{"a":"1"}', object({ a: integer() })), {
    ok: false, issues: [{ path: 'a', message: '应为整数，实际是字符串' }],
  });
});

test('[CR-03] parseJson：不是合法的 JSON 时返回问题、不抛错，也不复述原文', () => {
  for (const bad of ['', '{', '{"a":1,}', 'undefined', "{'a':1}", '[1] [2]']) {
    assert.deepEqual(parseJson(bad, json()), { ok: false, issues: [{ path: '', message: '不是合法的 JSON' }] }, bad);
  }
});

test('[CR-03] parseJson：任何一层出现 __proto__ 键都拒绝（防原型污染）', () => {
  assert.deepEqual(parseJson('{"a":[{"__proto__":{"x":1}}]}', json()), {
    ok: false, issues: [{ path: 'a[0].__proto__', message: '不允许 __proto__ 键' }],
  });
  assert.equal(parseJson('{"proto":1,"constructor":2}', json()).ok, true);
});

test('[CR-06] 性质：随机 JSON 值写成文本再解析，得到相同的值；随机文本解析不抛错', () => {
  for (let seed = 1; seed <= 400; seed += 1) {
    const r = rng(seed);
    const value = jsonValue(r);
    assert.deepEqual(parseJson(JSON.stringify(value), json()), { ok: true, value }, `种子 ${seed}`);
    const result = parseJson(text(r, 6), json());
    assert.ok(result.ok || result.issues.length === 1, `种子 ${seed}`);
  }
});
