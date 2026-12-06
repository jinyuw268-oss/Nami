import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markTestOnly, testOnlyMarks, TEST_ONLY_PREFIX } from '../src/index.js';

markTestOnly('@@test-only@@/self-test');

test('[SR-82] markTestOnly：参数是 @@test-only@@/<名字>，登记下来可查；同名重复登记不重复；前缀常量与 check:release 搜的一致', () => {
  assert.equal(TEST_ONLY_PREFIX, '@@test-only@@/');
  assert.ok(testOnlyMarks().includes('@@test-only@@/self-test'));
  markTestOnly('@@test-only@@/self-test');
  assert.equal(testOnlyMarks().filter((name) => name === '@@test-only@@/self-test').length, 1);
});

test('[SR-82] markTestOnly：名字缺了、有空白或大写以外的怪字符，直接抛错，不悄悄登记一个没用的标记', () => {
  for (const bad of ['@@test-only@@/', '@@test-only@@/has space', '@@test-only@@/Bad', 'fault-proxy', '@@test-only@@//x']) {
    assert.throws(() => markTestOnly(bad as never), /测试专用标记/, bad);
  }
  assert.ok(!testOnlyMarks().includes('@@test-only@@/has space'));
});
