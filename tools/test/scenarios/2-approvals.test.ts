// 2-8 T3a：场景 2-approvals（12 第 5.5 节；05 第 8.2 节）。双请求同队列；批一条另一条一直等；界面 T4 等 P2-14。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runApprovalsScenario } from '../../accept/support/approvals-run.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

test('[2-approvals] 两个子 Agent 同时进同一审批队列；批一条另一条一直等', async () => {
  const run = await runApprovalsScenario(ROOT);
  assert.deepEqual(run.problems, [], run.problems.join('；') || run.notes.join('；'));
  assert.equal(run.verify.result, 'pass', JSON.stringify(run.verify));
  assert.ok(run.notes.some((n) => n.includes('双请求已在队列')));
  assert.ok(run.notes.some((n) => n.includes('仍在等')));
  assert.ok(run.notes.some((n) => n.includes('未批的那条没有开工')));
});
