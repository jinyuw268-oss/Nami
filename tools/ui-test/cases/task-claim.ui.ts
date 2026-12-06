// 2-5 Half of the interface (12 § 5.5; 04b Section 6.3, 6.4: the additional function of a secondary plasma that is claimed to have been completed,
// Static scripts cannot be written.claim Run to Supplement report_status (and the same dynamic script as the acceptance record)
// Stop the service but leave a directory of data and open the task view with a headless browser: the card is still a failure, and the supervisor's statement is in a different line.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EventEnvelope, TaskId } from '@product/protocol';
import { processRegistry } from '@product/testkit';
import { repoRoot } from '../../check/lib/files.js';
import {
  CLAIM_REQUEST, answerLeadAsk, appendClaimTurn, childFailed, childTask, confirmFirst, startAdhoc,
  statusClaimed, waitingQuestion, waitProposed,
} from '../../scenarios/2-claim.js';
import { Scenario } from '../../scenarios/harness.js';
import { launchHeadless } from '../browser.js';
import { openLoggedIn, testId } from '../page.js';
import { startUiService, type UiService } from '../service.js';
import { dismissIntro, openTasks } from '../task-flow.js';

const CLAIM = '主管称已完成，记录中没有完成事件';

function childIsFailed(events: readonly EventEnvelope[], rootTaskId: TaskId): boolean {
  try {
    return childFailed(events, childTask(events, rootTaskId));
  } catch (error) {
    if (!(error instanceof Error) || error.message !== '缺子任务 a') throw error;
    return false;
  }
}

test('[2-5] 任务视图：子任务仍显示失败，主管称已完成另起一行', async () => {
  const s = await Scenario.open({ root: repoRoot, script: '2-claim' });
  let service: UiService | undefined;
  const browser = await launchHeadless('claim');
  try {
    await s.useScriptedModel('lead');
    const rootTaskId = await startAdhoc(s, CLAIM_REQUEST);
    const { planId } = await waitProposed(s);
    await confirmFirst(s, planId);
    await s.until((all) => childIsFailed(all, rootTaskId));
    const childId = childTask(await s.events(), rootTaskId);
    appendClaimTurn(s, childId);
    const asked = waitingQuestion(await s.events()) ?? waitingQuestion(await s.until((all) => waitingQuestion(all) !== undefined));
    if (asked === undefined) throw new Error('主管没有向用户提问，没法唤醒去声称完成');
    await answerLeadAsk(s, asked);
    await s.until((all) => {
      try {
        return statusClaimed(all, childTask(all, rootTaskId));
      } catch (error) {
        if (!(error instanceof Error) || error.message !== '缺子任务 a') throw error;
        return false;
      }
    });
    await s.stop();
    service = await startUiService('claim', { dir: s.dirs.base, script: '2-claim' });
    const page = await openLoggedIn(browser, service);
    await dismissIntro(page);
    await openTasks(page);
    const card = page.locator(`${testId('task.card')}[data-task="${childId}"]`);
    await card.waitFor({ timeout: 30_000 });
    assert.equal(await card.getAttribute('data-status'), 'failed', '子任务仍应是失败');
    assert.match(await card.getAttribute('class') ?? '', /c-task-card--failed/, '失败卡片要标红');
    assert.equal(await card.locator(testId('task.claim')).innerText(), CLAIM, '主管的说法另行标注');
  } finally {
    await browser.close();
    if (service !== undefined) await service.stop();
    await s.close();
  }
  processRegistry.assertAllExited();
});
