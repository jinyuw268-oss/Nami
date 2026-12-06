import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setupStep } from '../../setup/ui-browsers.js';

test('界面测试的浏览器这一步不下载任何东西：说明里写明暂用本机的 Chrome、另外两种引擎还没装（Z-425）', async () => {
  assert.equal(setupStep.name, 'ui-browsers');
  const result = await setupStep.run({ root: '.', downloadDir: '.', log: () => undefined });
  assert.ok(result.ok, result.detail);
  assert.match(result.detail, /暂用本机的 Chrome/);
  assert.match(result.detail, /不下载/);
  assert.match(result.detail, /P1-26-1/);
});
