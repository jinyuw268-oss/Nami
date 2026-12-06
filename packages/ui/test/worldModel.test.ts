import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorldProjection } from '@product/projection';
import type { Snapshot } from '@product/protocol';
import { worldModel } from '../src/store/worldModel.js';

// 07 第 2.3 节：快照由 projection 导出的校验器认成 WorldState 再用；版本不对、形状不对的当作没取到，界面不画。

const good = (): Snapshot => ({ atSeq: 0, projectionVersion: worldModel.projection.projectionVersion, state: worldModel.projection.initial() });

test('[E-01] 真实的世界模型：空的初始状态快照能认', () => {
  const decoded = worldModel.decode(good());
  assert.equal(decoded.ok, true);
  // 键清单以 projection 导出的初始状态为准，不在这里另抄一份。
  if (decoded.ok) assert.deepEqual(Object.keys(decoded.value).sort(), Object.keys(createWorldProjection().initial()).sort());
});

test('[E-01] 推算规则版本不同的快照：认不了，说明是版本问题', () => {
  const decoded = worldModel.decode({ ...good(), projectionVersion: 'other@2' });
  assert.equal(decoded.ok, false);
  if (!decoded.ok) assert.ok(decoded.issues.some((issue) => issue.path === 'projectionVersion'));
});

test('[E-01] 形状不对的 state：认不了，不当成空状态', () => {
  assert.equal(worldModel.decode({ ...good(), state: 'x' }).ok, false);
  assert.equal(worldModel.decode({ ...good(), state: {} }).ok, false);
});
