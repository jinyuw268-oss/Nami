// Single running smoke (in 1-11)tools/smoke/standalone.ts: Single-source service, no window browser login to see the main page and stop by process number.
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
