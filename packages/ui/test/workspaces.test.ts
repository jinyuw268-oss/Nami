import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorldProjection, type UsedWorkspace } from '@product/projection';
import { recentWorkspaces } from '../src/store/select/workspaces.js';

// 07 Section 5.4 (Category)N-14: The work folder defaults on the last one; the most recent is in the front.

const TSK: UsedWorkspace['lastRootTaskId'] = 'tsk_0123456789ABCDEFGHJKMNPQRS';
const used = (path: string, lastUsedAt: number): UsedWorkspace => ({ path, lastUsedAt, lastRootTaskId: TSK, rootTaskCount: 1 });

test('[E-01] 最近用的在前；同一时刻按路径排；没有用过的是空表', () => {
  const base = createWorldProjection().initial();
  assert.deepEqual(recentWorkspaces(base), []);
  const world = { ...base, usedWorkspaces: { 'out/tmp/b': used('out/tmp/b', 10), 'out/tmp/a': used('out/tmp/a', 20), 'out/tmp/c': used('out/tmp/c', 20) } };
  assert.deepEqual(recentWorkspaces(world), ['out/tmp/a', 'out/tmp/c', 'out/tmp/b']);
});

test('[E-01] 最多列 limit 个', () => {
  const base = createWorldProjection().initial();
  const many = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`out/tmp/w${i}`, used(`out/tmp/w${i}`, i)]));
  assert.equal(recentWorkspaces({ ...base, usedWorkspaces: many }).length, 8);
  assert.equal(recentWorkspaces({ ...base, usedWorkspaces: many }, 3).length, 3);
});
