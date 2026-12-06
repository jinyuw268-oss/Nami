// Normative JSON (01) Section 6.3 "Alternation of the Hashi chain"; RFC (As used in 8785)B Line journal It's...chain.test.ts (a447be9)
// Realise the Move protocol Back journal kernel ()assemblyHash), run-time (argsHash We'll share this.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonicalJson, json, parseJson } from '../src/index.js';
import { jsonValue, rng } from './support/random.js';

function canonical(value: unknown): string {
  const result = canonicalJson(value);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

test('[I-01] 规范化 JSON：键按 UTF-16 码元升序、不留空白、数组保持顺序', () => {
  assert.equal(canonical({ b: 1, a: [3, 'x', { d: null, c: true }] }), '{"a":[3,"x",{"c":true,"d":null}],"b":1}');
  // RFC 8785 Examples of sorting of section 3.2.3: proxy pair \ud83d Line up \ufb33 Before that.
  const keys = ['\u20ac', '\r', '\ufb33', '1', '\ud83d\ude00', '\u0080', '\u00f6'];
  const order = ['\r', '1', '\u0080', '\u00f6', '\u20ac', '\ud83d\ude00', '\ufb33'];
  const expected = `{${order.map((k) => `${JSON.stringify(k)}:0`).join(',')}}`;
  assert.equal(canonical(Object.fromEntries(keys.map((k) => [k, 0]))), expected);
});

test('[I-01] 规范化 JSON：数字取最短往返写法，-0 写成 0，字符串转义同 JSON.stringify', () => {
  assert.equal(canonical([1e21, 0.1, -0, 1.5e-7, 100, 'é\n"']), '[1e+21,0.1,0,1.5e-7,100,"é\\n\\""]');
});

test('[I-01] 规范化 JSON：NaN、Infinity、undefined、非普通对象作为问题返回，带路径', () => {
  assert.deepEqual(canonicalJson({ a: [1, Number.NaN] }), { ok: false, issues: [{ path: 'a[1]', message: '不是有限数' }] });
  assert.equal(canonicalJson({ a: Number.POSITIVE_INFINITY }).ok, false);
  assert.equal(canonicalJson({ a: undefined }).ok, false);
  assert.equal(canonicalJson([undefined]).ok, false);
  assert.equal(canonicalJson({ a: new Map() }).ok, false);
  assert.equal(canonicalJson({ a: 1n }).ok, false);
});

test('[I-01] 规范化 JSON：字符串不做 Unicode 规范化，NFC 与 NFD 写出来不同', () => {
  const nfc = 'caf\u00e9';
  const nfd = 'cafe\u0301';
  assert.notEqual(canonical({ k: nfc }), canonical({ k: nfd }));
});

// Random object recreates in reverse type: different sequences, same content.
function reversedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reversedKeys);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reversedKeys(item)]));
  }
  return value;
}

test('[I-01] 性质：随机 JSON 值的规范化文本解析回来与原值相同，且与键的插入顺序无关', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const value = jsonValue(rng(seed));
    const text = canonical(value);
    assert.deepEqual(parseJson(text, json()), { ok: true, value }, `种子 ${seed}`);
    assert.equal(canonical(reversedKeys(value)), text, `种子 ${seed}`);
    assert.doesNotMatch(text, /[\n\t]|": |, /, `种子 ${seed}`);
  }
});
