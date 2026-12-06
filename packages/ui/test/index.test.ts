import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEST_IDS } from '../src/index.js';
import { TEST_IDS as SOURCE } from '../src/text/testIds.js';

// 07 第 15 节：自动化测试（G 的界面测试）要认页面上的 data-test，包的入口把那张表导出，测试不抄字符串。

test('[E-01] @product/ui 导出 TEST_IDS：和页面上用的是同一张表，值是 data-test 字符串', () => {
  assert.equal(TEST_IDS, SOURCE);
  assert.equal(TEST_IDS.app, 'app');
  assert.equal(TEST_IDS.newTaskSubmit, 'newtask.submit');
  assert.equal(Object.isFrozen(TEST_IDS), true);
});
