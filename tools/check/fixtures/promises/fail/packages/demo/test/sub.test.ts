// node:test 顶层的 test() 不用 await，子测试 t.test() 要 await
import { test } from 'node:test';

test('outer', async (t) => {
  t.test('inner', () => {}); // expect: CR-07
});
