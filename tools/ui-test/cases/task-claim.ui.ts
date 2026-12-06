// 2-5 界面那一半（12 第 5.5 节；04b 第 6.3、6.4 节）：声称完成的轮次要等子任务标识出来才能追加，
// 静态脚本写不了。先在进程内把场景 2-claim 跑到追加 report_status（和验收的记录那一半同一套动态脚本），
// 停掉服务但留下数据目录，再用无头浏览器打开任务视图：卡片仍是失败，主管的说法另起一行。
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
