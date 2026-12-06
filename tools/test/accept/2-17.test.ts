// Receiving and Inspection 2-17 T3b: dev:service In the sandbox, download and run and git push Ask everyone, the sandbox didn't run this time after the rejection, the testing warehouse didn't send it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { repoRoot } from '../../check/lib/files.js';
import { runAskOut } from '../../accept/support/ask-out-run.js';

test('[2-17] 真沙箱：下载并运行和 git push 都先问，拒绝后没有下载、运行和推送', { timeout: 180_000 }, async () => {
  const run = await runAskOut(repoRoot);
  assert.deepEqual(run.problems, [], run.problems.join('\n'));
});
