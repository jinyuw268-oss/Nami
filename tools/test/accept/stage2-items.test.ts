// P2-01：12 第 5.5 节的 32 行里，ST-2.6 就是 2-8、2-9、2-17，不另写条目文件。其余条目在各包落地前先报没运行。
// P2-11 前半已把 2-19 改成真跑（FakeReviewer）；后半 2-16 / 2-provider 已改成真跑；P2-07 已把 2-10、2-11 改成跑 T3a（整条因界面仍报没运行）；P2-03 已把 2-1、2-2 改成真跑（2-2 整条因界面仍报没运行）；P2-04 已把 2-3、2-7 改成真跑；P2-05 已把 2-4、2-5、2-6 改成跑 T3a（整条因界面仍报没运行）；P2-10 切片 A 已把 2-14 改成跑 T3a（缺 complete 时点仍报没运行）；切片 C 已把 2-20 改成跑 T3a（缺显示 T4 仍报没运行）；切片 D 已把 2-12 改成跑 journal（缺任务视图 T4 仍报没运行）； 已把 2-9 改成真跑（场景 2-ceiling）；2-17 已改成跑 T3b（本机服务与真沙箱）；P2-18 已把 2-21、ST-2.9、ST-2.10 改成跑记录侧（界面或默认导出未接时整条仍报没运行），本测试对它们不再逐条调用 run。P2-19 已把 2-22 改成真跑。
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadItems } from '../../accept/loader.js';
import type { AcceptanceItem } from '../../accept/types.js';

const EXPECTED = [
  '2-1', '2-2', '2-3', '2-4', '2-5', '2-6', '2-7', '2-8', '2-9', '2-10', '2-11', '2-12',
  '2-13', '2-14', '2-15', '2-16', '2-17', '2-18', '2-19', '2-20', '2-21', '2-22',
  'ST-2.1', 'ST-2.2', 'ST-2.3', 'ST-2.4', 'ST-2.5', 'ST-2.7', 'ST-2.8', 'ST-2.9', 'ST-2.10',
];

/** 已由对应工作包改成真跑的条目；其余仍应报没运行。 */
const IMPLEMENTED = new Set(['2-19', '2-16', '2-11', '2-10', '2-1', '2-2', '2-3', '2-7', '2-4', '2-5', '2-6', '2-8', '2-9', '2-12', '2-13', '2-14', '2-15', '2-17', '2-18', '2-20', '2-21', '2-22', 'ST-2.1', 'ST-2.2', 'ST-2.3', 'ST-2.4', 'ST-2.5', 'ST-2.7', 'ST-2.8', 'ST-2.9', 'ST-2.10']);

async function stageTwoItems(): Promise<AcceptanceItem[]> {
  return (await loadItems(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'accept', 'items'), 2)).filter((one) => one.stage === 2);
}

test('[P2-01] 阶段 2 的条目文件与 12 第 5.5 节对应：31 个，没有 ST-2.6，没有多、没有少', async () => {
  const items = await stageTwoItems();
  assert.deepEqual(items.map((entry) => entry.id).sort(), [...EXPECTED].sort());
  assert.equal(items.some((entry) => entry.id === 'ST-2.6'), false);
});

test('[P2-01] 阶段 2 尚未落地的条目仍报没运行，不报通过', async () => {
  const items = await stageTwoItems();
  assert.equal(items.length, EXPECTED.length);
  for (const entry of items) {
    if (IMPLEMENTED.has(entry.id)) continue;
    const result = await entry.run?.({ root: '.', stage: 2, profile: 'local', evidenceDir: 'out/x', log: () => undefined });
    assert.equal(result?.status, 'not_run', entry.id);
    assert.match(result?.notes.join('') ?? '', /没运行：等 \S/, entry.id);
  }
});
