import { test, it } from 'node:test';
import assert from 'node:assert/strict';

const value = 1;

test('没有断言', () => { // expect: CR-16
  const x = value + 1;
  void x;
});
it('只等了一下', async () => { // expect: CR-16
  await Promise.resolve();
});
test('没有测试体'); // expect: CR-16
test('子测试也没断言', async (t) => { // expect: CR-16
  await t.test('子测试', () => { // expect: CR-16
    const y = 2;
    void y;
  });
});
test('恒为真的断言', () => {
  assert.ok(true); // expect: CR-16
  assert(1); // expect: CR-16
  assert.equal(value, value); // expect: CR-16
  assert.deepStrictEqual({ a: 1 }, { a: 1 }); // expect: CR-16
});
