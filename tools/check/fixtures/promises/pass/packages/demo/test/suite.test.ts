// node:test 的顶层调用（test、describe、it 及它们的 skip/only 一类属性）返回 Promise，但不用 await
import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';

test('top level', () => {
  assert.equal(1, 1);
});

describe('suite', () => {
  it('works', () => {
    assert.equal(1, 1);
  });
});

test('with subtests', async (t) => {
  await t.test('inner', () => {
    assert.equal(1, 1);
  });
});
