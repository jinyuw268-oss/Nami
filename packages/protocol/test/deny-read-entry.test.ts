// sandbox.denied 的 denyReadEntry（06 第 4.4 节）：被拦的读命中了设置 exec.denyRead 的哪一条，照设置里写的原样；没命中就没有这一项。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sandboxDeniedData } from '../src/index.js';

const DENIED = {
  denialId: 'dny_01J0000000000000000000000A',
  subject: { kind: 'tool_call', toolCallId: 'tcl_01J0000000000000000000000A', agentId: 'agt_01J0000000000000000000000A' },
  op: 'read', target: '/h/.ssh/id_ed25519', detectedBy: 'os_report', held: false,
};

test('[ST-1.7][Z-450] sandbox.denied：denyReadEntry 可省；写了就原样带出设置里的那一条（含 ~ 的写法），不许是空串或别的类型', () => {
  assert.equal(sandboxDeniedData.check(DENIED).ok, true);
  const checked = sandboxDeniedData.check({ ...DENIED, denyReadEntry: '/h/.ssh' });
  assert.equal(checked.ok, true);
  if (checked.ok) assert.equal(checked.value.denyReadEntry, '/h/.ssh');
  assert.equal(sandboxDeniedData.check({ ...DENIED, denyReadEntry: '' }).ok, false);
  assert.equal(sandboxDeniedData.check({ ...DENIED, denyReadEntry: 7 }).ok, false);
});
