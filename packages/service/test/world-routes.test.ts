import assert from 'node:assert/strict';
import { test } from 'node:test';
import { worldQueries } from '../src/host/world-routes.js';

const USER = { kind: 'user' } as const;
const used = (path: string, lastUsedAt: number) => ({ path, lastUsedAt, lastRootTaskId: 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV', rootTaskCount: 1 });

test('[P1-13] 宿主：workspace.listUsed 读世界状态的 usedWorkspaces，新的在前', async () => {
  const routes = worldQueries(() => ({ usedWorkspaces: { '/a': used('/a', 10), '/b': used('/b', 30), '/c': used('/c', 20) } }));
  const outcome = await routes['workspace.listUsed']?.({}, USER);
  assert.deepEqual(outcome, { ok: true, value: [used('/b', 30), used('/c', 20), used('/a', 10)] });
  assert.deepEqual(await worldQueries(() => ({ usedWorkspaces: {} }))['workspace.listUsed']?.({}, USER), { ok: true, value: [] });
  await assert.rejects(async () => worldQueries(() => ({}))['workspace.listUsed']?.({}, USER), /usedWorkspaces/);
});
