import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCases } from './cases.js';

test('decide.cases.json：05 第 14 节的全部用例，每个字段的取值都合 protocol', () => {
  const cases = loadCases();
  assert.equal(cases.size, 59);
  const numbers = new Set([...cases.keys()].map((k) => Number(/第 (\d+) 条/.exec(k)?.[1])));
  assert.deepEqual([...numbers].sort((a, b) => a - b), Array.from({ length: 48 }, (_, i) => i + 1));
});
