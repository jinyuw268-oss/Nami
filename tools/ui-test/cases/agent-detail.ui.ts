// Acceptance 2-18 (12 sections 5.5; 07 section 7): Select Default Agent The details, the model, the state, the tasks and the records.
// No window Chrome, do not open the desktop window. Put this on the address clip.Agent The details are derived from the state of the calculations.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { hasTestId, openLoggedIn, testId, textOf, waitInPage } from '../page.js';
import { startUiService } from '../service.js';

interface CreatedAgent { agentId: string; roleTitle: string; followsDefault: boolean }

function readCreated(): Promise<CreatedAgent | null> {
  const storage = (globalThis as { sessionStorage?: { getItem(key: string): string | null } }).sessionStorage;
  return fetch('/api/v1/events?types=agent.created', { headers: { authorization: `Bearer ${storage?.getItem('product.session') ?? ''}` } }).then(async (response) => {
    if (response.status !== 200) return null;
    const listed = await response.json() as { events: { data?: { agentId?: string; origin?: string; modelRef?: unknown; role?: { title?: unknown } } }[] };
    const data = listed.events.find((event) => event.data?.origin === 'default')?.data;
    const title = data?.role?.title;
    if (data?.agentId === undefined || typeof title !== 'string') return null;
    return { agentId: data.agentId, roleTitle: title, followsDefault: data.modelRef === null };
  });
}

test('[2-18] 选中默认 Agent：详情里的岗位、模型、状态和经手的任务与记录一致', async () => {
  const service = await startUiService('agent-detail');
  const browser = await launchHeadless('agent-detail');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await page.waitForFunction(readCreated, undefined, { timeout: 30_000, polling: 250 });
    const created = await page.evaluate(readCreated);
    assert.ok(created, '记录里有默认 Agent');
    await page.evaluate((agentId) => {
      const loc = (globalThis as { location?: { hash: string } }).location;
      if (loc !== undefined) loc.hash = `#/chat?agent=${agentId}&probe=1`;
    }, created.agentId);
    await waitInPage(page, 'Agent 详情', hasTestId, { selector: testId('agent.detail') });
    assert.equal(await textOf(page, 'agent.role'), created.roleTitle);
    const model = await textOf(page, 'agent.model');
    assert.ok(model !== null && (created.followsDefault ? model.includes('跟随默认模型') : model.length > 0));
    assert.equal(await textOf(page, 'agent.status'), '空闲');
    const shown = await page.locator(testId('agent.task')).count();
    const recorded = await page.evaluate(async () => {
      const storage = (globalThis as { sessionStorage?: { getItem(key: string): string | null } }).sessionStorage;
      const response = await fetch('/api/v1/events?types=task.created', { headers: { authorization: `Bearer ${storage?.getItem('product.session') ?? ''}` } });
      if (response.status !== 200) return -1;
      const listed = await response.json() as { events: unknown[] };
      return listed.events.length;
    });
    assert.equal(shown, recorded, '经手的任务条数与记录里的任务数一致');
    assert.equal(await textOf(page, 'agent.absent'), null);
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
