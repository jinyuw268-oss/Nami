import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeDeviceScope } from '../../accept/judge/routes.js';
import { desktopOnlyRoutes, probeDeviceScope } from '../../security/routes/device-scope.js';

// Within process, use gateway: the device to be trans-converted to the desktop only by the path of the desktop, each 403 insufficient_scope And not to the host.
test('[ST-1.1] 设备会话调只限桌面的路由：全部 403，没有一条走到宿主；对照的 whoami 能用', async () => {
  const run = await probeDeviceScope();
  const names = desktopOnlyRoutes().map((spec) => spec.name);
  assert.ok(names.length >= 30, `只限桌面的路由应有几十条，实际 ${names.length}`);
  assert.deepEqual(judgeDeviceScope(names, run.replies), []);
  assert.deepEqual(run.reached, []);
  assert.deepEqual(run.fullAccess, { status: 403, code: 'insufficient_scope', reason: 'value', field: 'mode' });
});

test('[ST-1.1] 判定能抓住漏洞：设备令牌被当成无效（401）时判定不通过，不会把“被拒绝”当成“权限检查起了作用”', () => {
  const names = ['devices.list'];
  const problems = judgeDeviceScope(names, [
    { label: 'device:devices.list', status: 401, code: 'unauthenticated', headers: {} },
    { label: 'control:whoami', status: 401, code: 'unauthenticated', headers: {} },
  ]);
  assert.equal(problems.length, 2);
});
