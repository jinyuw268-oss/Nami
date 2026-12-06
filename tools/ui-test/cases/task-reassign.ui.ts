// 2-12 Half of the interface (12 § 5.5; 04b Section 10.2: scene 2-reassign Reassign the ongoing sub-missions to the new one.Agent,
// Leave the data catalogue and open the task view. The card is replaced by the person who took over and reassigned from the previous job.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeToolProvider, Gates, processRegistry } from '@product/testkit';
import { repoRoot } from '../../check/lib/files.js';
import { REASSIGN_GATE, REASSIGN_SCRIPT, reachRunningChild, reassignToNew } from '../../scenarios/2-reassign.js';
import { Scenario } from '../../scenarios/harness.js';
import { launchHeadless } from '../browser.js';
import { openLoggedIn, testId } from '../page.js';
import { startUiService, type UiService } from '../service.js';
import { dismissIntro, openTasks } from '../task-flow.js';

test('[2-12] 任务视图：改派后卡片换成接手的人，并写改派自上一任', async () => {
  const gates = new Gates();
  const s = await Scenario.open({ root: repoRoot, script: REASSIGN_SCRIPT, providers: [new FakeToolProvider({ gates })] });
  let service: UiService | undefined;
  const browser = await launchHeadless('reassign');
  try {
    const { taskId, fromAgentId } = await reachRunningChild(s);
    await reassignToNew(s, taskId, fromAgentId);
    gates.release(REASSIGN_GATE);
    await s.stop();
    service = await startUiService('reassign', { dir: s.dirs.base, script: REASSIGN_SCRIPT });
    const page = await openLoggedIn(browser, service);
    await dismissIntro(page);
    await openTasks(page);
    const card = page.locator(`${testId('task.card')}[data-task="${taskId}"]`);
    await card.waitFor({ timeout: 30_000 });
    const text = await card.innerText();
    assert.match(text, /接手/, '新负责人要出现在卡片上');
    assert.match(text, /改派自/, '要写明改派自上一任');
  } finally {
    await browser.close();
    if (service !== undefined) await service.stop();
    await s.close();
  }
  processRegistry.assertAllExited();
});
