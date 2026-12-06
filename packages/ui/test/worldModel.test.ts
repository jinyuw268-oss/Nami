import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorldProjection } from '@product/projection';
import type { Snapshot } from '@product/protocol';
import { worldModel } from '../src/store/worldModel.js';

// Section 2.3: Scattered by projection Export Checker WorldState Use it again; the version is wrong, the shape is not taken, the interface is not painted.

const good = (): Snapshot => ({ atSeq: 0, projectionVersion: worldModel.projection.projectionVersion, state: worldModel.projection.initial() });

test('[E-01] 真实的世界模型：空的初始状态快照能认', () => {
  const decoded = worldModel.decode(good());
  assert.equal(decoded.ok, true);
  // Keylist by projection The initial state of export is subject to this, and not a copy here.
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
