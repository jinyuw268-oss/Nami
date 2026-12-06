// Interface component for 2-8: two cards for approval in dialogue on the same mandate, one for approval and the other for waiting.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { APPROVALS_REQUEST } from '../../scenarios/2-approvals.js';
import { launchHeadless } from '../browser.js';
import { eventsInPage, openLoggedIn, testId } from '../page.js';
import { startUiService } from '../service.js';
import { confirmFirstPlan, createAdhoc, dismissIntro } from '../task-flow.js';

test('[2-8] 两张审批卡片在同一条对话里，批准一张，另一张继续等', async () => {
  const service = await startUiService('approvals-ui', { script: '2-approvals' });
  const browser = await launchHeadless('approvals-ui');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await dismissIntro(page);
    await createAdhoc(page, service.workspace, APPROVALS_REQUEST);
    await confirmFirstPlan(page);
    const cards = page.locator(`${testId('approval.card')}[data-status="pending"]`);
    await cards.nth(1).waitFor({ timeout: 120_000 });
    const before = await cards.count();
    assert.ok(before >= 2, `要有两张还在等的卡片，实际 ${before}`);
    const first = await cards.nth(0).innerText();
    const second = await cards.nth(1).innerText();
    assert.notEqual(first, second);
    await cards.nth(0).locator(testId('approval.approve')).click();
    await page.waitForFunction((selector) => {
      const doc = (globalThis as { document?: { querySelectorAll(s: string): { length: number } } }).document;
      return doc?.querySelectorAll(selector).length === 1;
    }, `${testId('approval.card')}[data-status="pending"]`, { timeout: 60_000 });
    const left = await page.locator(`${testId('approval.card')}[data-status="pending"]`).innerText();
    assert.equal(left, second);
    assert.match(left, /已等/);
    const resolved = await eventsInPage(page, { types: ['approval.resolved'] });
    assert.equal(resolved.length, 1);
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
