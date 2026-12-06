// JournalCore.clearAll（01 第 6.6、6.7 节）：在写入队列里按最新状态再核一次“没有进行中的根任务”，不成立就什么都不做、返回 root_tasks_running；
// 成立时要开新分段、删旧分段，阶段 1 只有一个分段，这一半还没有（P1-08-1），以错误拒绝、不写任何事件。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Projected } from '@product/projection';
import { coreEventCatalog } from '@product/protocol';
import { makeContractEnv, MemoryJournal } from '@product/testkit';
import { worldRootTasksRunning } from '../src/plugin.js';
import { openBuiltinJournal } from '../src/read/index.js';
import { JOURNAL, recovered, SERVICE, stopping, TEST_PROJECTION, type TestState } from './read-support.js';

const req = { actor: { kind: 'user' }, confirmedVia: 'shell_dialog' } as const;

async function open(): Promise<Awaited<ReturnType<typeof openBuiltinJournal<Projected<TestState>>>>> {
  const env = makeContractEnv('direct');
  const store = new MemoryJournal<unknown>({ clock: env.clock, ids: env.ids });
  return openBuiltinJournal({
    store, clock: env.clock, ids: env.ids, catalog: coreEventCatalog, projection: TEST_PROJECTION, source: JOURNAL, stagingDir: env.tempDir('staging'),
    rootTasksRunning: (state) => state.service?.value === 'recovered',
  });
}

test('[P1-08] clearAll：有进行中的根任务就什么都不做，返回 root_tasks_running；按写入队列里排在它前面的批次之后的状态判', async () => {
  const journal = await open();
  const pending = journal.appendAs(SERVICE, [recovered()]);
  assert.deepEqual(await journal.clearAll(req), { ok: false, reason: 'root_tasks_running' });
  await pending;
  assert.equal(journal.head(), 1);
});

test('[P1-08] clearAll：没有进行中的根任务时，开新分段还没实现（P1-08-1），以错误拒绝，不写事件', async () => {
  const journal = await open();
  await journal.appendAs(SERVICE, [recovered()]);
  await journal.appendAs(SERVICE, [stopping()]);
  await assert.rejects(journal.clearAll(req), /分段/);
  assert.equal(journal.head(), 2);
  const [next] = await journal.appendAs(SERVICE, [recovered()]);
  assert.equal(next?.seq, 3);
});

test('[P1-08] 世界状态里的进行中根任务：parentId 为 null、状态不是 completed、failed、stopped、cancelled', () => {
  const task = (taskId: string, parentId: string | null, status: string): [string, { parentId: string | null; status: { value: string } }] => [taskId, { parentId, status: { value: status } }];
  const state = (tasks: ReturnType<typeof task>[]): Parameters<typeof worldRootTasksRunning>[0] => ({ tasks: Object.fromEntries(tasks) });
  assert.equal(worldRootTasksRunning(state([])), false);
  assert.equal(worldRootTasksRunning(state([task('t1', null, 'completed'), task('t2', 't1', 'running'), task('t3', null, 'cancelled')])), false);
  for (const status of ['planning', 'running', 'paused']) assert.equal(worldRootTasksRunning(state([task('t1', null, status)])), true, status);
});
