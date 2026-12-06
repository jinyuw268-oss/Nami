// 1-11 的单独运行冒烟（tools/smoke/standalone.ts）：单独起本机服务、无窗口浏览器登录看到主页面、按进程号停掉。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { runStandaloneSmoke } from '../../smoke/standalone.js';

test('[1-11] 不开外壳单独启动本机服务，浏览器打开界面、登录、看到主页面；SIGTERM 后退出码 0', async () => {
  const result = await runStandaloneSmoke('standalone');
  assert.equal(result.exitCode, 0, result.steps.join('；'));
  assert.ok(result.steps.some((step) => step.startsWith('登录成功')), result.steps.join('；'));
  processRegistry.assertAllExited();
});
