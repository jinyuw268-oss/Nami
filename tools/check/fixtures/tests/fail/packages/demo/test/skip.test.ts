import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';

it.skip('跳过的测试', () => { assert.equal(Math.max(1, 2), 2); }); // expect: CR-16
test.todo('还没写'); // expect: CR-16
describe.only('只跑这一组', () => { // expect: CR-16
  it('组里的测试', () => { assert.equal([1, 2].length, 2); });
});
test('带 skip 选项', { skip: true }, () => { assert.equal('ab'.length, 2); }); // expect: CR-16
test('带 only 和 todo 选项', { only: true, todo: '以后' }, () => { assert.equal(2 ** 2, 4); }); // expect: CR-16, CR-16
test('测试体里跳过', (t) => {
  t.skip('不想跑'); // expect: CR-16
  assert.equal(Math.abs(-5), 5);
});
test('只跑子测试', (t) => {
  t.runOnly(true); // expect: CR-16
  assert.equal(Number('6'), 6);
});
