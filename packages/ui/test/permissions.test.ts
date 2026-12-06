import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routePermissions } from '@product/protocol';
import { canUse } from '../src/store/permissions.js';

// Bulletin board 2026-11-12 0230 Article 1: Device tokens to see only what to turn to routePermissions This watch, not "phones can only read and approve" is written to death.

const table = { 'a.open': 'public', 'b.device': 'device', 'c.desktop': 'desktop' } as const;

test('[E-01] 按表来：public 谁都行，device 桌面和设备都行，desktop 只有桌面会话', () => {
  assert.equal(canUse('desktop', 'a.open', table), true);
  assert.equal(canUse('device', 'a.open', table), true);
  assert.equal(canUse('desktop', 'b.device', table), true);
  assert.equal(canUse('device', 'b.device', table), true);
  assert.equal(canUse('desktop', 'c.desktop', table), true);
  assert.equal(canUse('device', 'c.desktop', table), false);
});

test('[E-01] 表里没有的名字：入口不显示（默认拒绝）', () => {
  assert.equal(canUse('desktop', 'no.such', table), false);
  assert.equal(canUse('device', 'no.such', table), false);
});

test('[E-01] 表一改结果就跟着改：同一个命令，表里从 desktop 改成 device 手机就能用', () => {
  assert.equal(canUse('device', 'x', { x: 'desktop' }), false);
  assert.equal(canUse('device', 'x', { x: 'device' }), true);
});

test('[E-01] 默认用 protocol 的 routePermissions：与表一致，桌面会话永远不比设备令牌少', () => {
  for (const [name, permission] of Object.entries(routePermissions)) {
    assert.equal(canUse('device', name), permission !== 'desktop', name);
    assert.equal(canUse('desktop', name), true, name);
  }
});
