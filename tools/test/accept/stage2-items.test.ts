// P2-01 12 Section 5.5 32 Lines, ST-2.6 It's 2-8, 2-9, 2-17, no separate entry file. The rest of the entries are not operational before the package is set.
// P2-11 The first half has changed 2-19 to real run.FakeReviewer); second half 2-16 / 2-provider It's a real run.P2-07 2-10, 2-11 has been replaced by running T3a (The entire interface is still not running); P2-03 2-1,2-2 has been converted to real run (2-2 full interface is still not operational); P2-04 2-3, 2-7 has been converted to real run; P2-05 2-4, 2-5, 2-6 have been replaced with run T3a (The entire interface is still not running); P2-10 Slice A Changed 2-14 to run T3a (Deficit)complete Time is still not running; slice C Changed 2-20 to run T3a (Default display)T4 Still reporting no running; slices D 2-12 has been replaced with running journal (Default of task view)T4 Still reporting no running; changed 2-9 to real running (scenes 2--ceiling); 2-17 has been replaced by a run T3b (in-house service and real sandbox); P2-18 I've put 2-21, ST-2.9, ST-2.10 Change to the side of the running record (interface or default export unrun) where the whole article is not called by article run.P2-19 We've changed 2-22 to real run.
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

/** Changed from counterpart work package to run item; the rest is still not reported as running.*/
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
