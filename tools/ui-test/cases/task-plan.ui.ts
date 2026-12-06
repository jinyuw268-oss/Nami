// 2-2 Half of the interface (12 § 5.5; 04b Section 4.2: scene 2-plan Delete one, reassign one, then confirm it.
// Leave the data catalogue and open the task view. The card is consistent with the revised plan: there are pages, checkers and inspectors, no deleted instructions.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { repoRoot } from '../../check/lib/files.js';
import { PLAN_REQUEST, PLAN_SCRIPT, reviseForAcceptance, startAdhoc, waitProposed } from '../../scenarios/2-plan.js';
import { isEvent, Scenario, USER } from '../../scenarios/harness.js';
import { launchHeadless } from '../browser.js';
import { eventDataInPage, openLoggedIn, testId } from '../page.js';
import { startUiService, type UiService } from '../service.js';
import { dismissIntro, openTasks } from '../task-flow.js';

test('[2-2] 确认后任务视图与修订后的方案一致：删掉的项不在，改派的人在', async () => {
  const s = await Scenario.open({ root: repoRoot, script: PLAN_SCRIPT });
  let service: UiService | undefined;
  const browser = await launchHeadless('plan');
  try {
    await s.useScriptedModel('lead');
    const rootTaskId = await startAdhoc(s, PLAN_REQUEST);
    const { planId } = await waitProposed(s);
    const revision = await reviseForAcceptance(s, planId);
    await s.orchestrator().confirmPlan(planId, revision, USER);
    await s.until((all) => {
      const items = all.flatMap((event) => (
        isEvent(event, 'task.created') && event.data.parentId === rootTaskId && 'planItemId' in event.data ? [event.data.planItemId] : []
      ));
      return items.includes('page') && items.includes('check') && !items.includes('docs');
    });
    await s.stop();
    service = await startUiService('plan', { dir: s.dirs.base, script: PLAN_SCRIPT });
    const page = await openLoggedIn(browser, service);
    await dismissIntro(page);
    await openTasks(page);
    const board = page.locator(testId('task.board'));
    await board.locator(testId('task.card')).first().waitFor({ timeout: 30_000 });
    const text = await board.innerText();
    assert.match(text, /写页面/);
    assert.match(text, /写检查/);
    assert.match(text, /检查员/);
    assert.equal(text.includes('写说明'), false, '删掉的说明项不应出现在任务视图');
    const created = await eventDataInPage(page, { types: ['task.created'] });
    const childItems = created.flatMap((event) => (
      event.data['parentId'] === rootTaskId && typeof event.data['planItemId'] === 'string' ? [event.data['planItemId']] : []
    ));
    assert.deepEqual(childItems.slice().sort(), ['check', 'page']);
    const agents = await eventDataInPage(page, { types: ['agent.created'] });
    const pageAgent = agents.find((event) => {
      const from = event.data['fromPlan'];
      return typeof from === 'object' && from !== null && 'slotKey' in from && from.slotKey === 'slot-page';
    });
    const model = pageAgent?.data['modelRef'];
    assert.equal(typeof model === 'object' && model !== null && 'modelId' in model ? model.modelId : '', 'alt');
  } finally {
    await browser.close();
    if (service !== undefined) await service.stop();
    await s.close();
  }
  processRegistry.assertAllExited();
});
