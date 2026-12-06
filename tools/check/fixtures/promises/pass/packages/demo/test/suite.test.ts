// node:test Top level call(s)test, describe, it And theirs.skip/only Return Promise But no.await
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
