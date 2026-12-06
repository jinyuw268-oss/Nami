// 验收 2-17 的 T3b：dev:service 真沙箱里，下载并运行和 git push 都先问，拒绝后沙箱没有这次运行、测试仓库没有推送。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { repoRoot } from '../../check/lib/files.js';
import { runAskOut } from '../../accept/support/ask-out-run.js';

test('[2-17] 真沙箱：下载并运行和 git push 都先问，拒绝后没有下载、运行和推送', { timeout: 180_000 }, async () => {
  const run = await runAskOut(repoRoot);
  assert.deepEqual(run.problems, [], run.problems.join('\n'));
});
