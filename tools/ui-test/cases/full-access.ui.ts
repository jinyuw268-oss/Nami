// 2-10 interfaces and ST-2.4 Cancelled: cut to full release before confirmation; point cancelled or undisclosed policy.setMode; after confirmation the banner appears, cut back the default slotting banner disappears.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { eventsInPage, hasTestId, openLoggedIn, testId, waitInPage } from '../page.js';
import { startUiService } from '../service.js';

async function modeChanges(page: Parameters<typeof eventsInPage>[0]): Promise<number> {
  return (await eventsInPage(page, { types: ['policy.mode_changed'] })).length;
}

function gone(arg: { selector: string }): boolean {
  const doc = (globalThis as { document?: { querySelector(selector: string): unknown } }).document;
  return doc?.querySelector(arg.selector) == null;
}

test('[2-10][ST-2.4] 完全放开先确认；取消和点框外不改档；确认后有醒目标识，切回去就消失', async () => {
  const service = await startUiService('full-access');
  const browser = await launchHeadless('full-access');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await waitInPage(page, '档位', hasTestId, { selector: testId('policy.mode') });
    const before = await modeChanges(page);
    const openFull = async (): Promise<void> => {
      const item = page.locator(testId('policy.mode.full_access'));
      if (!(await item.isVisible())) await page.locator(testId('policy.mode')).click();
      await item.click();
    };
    await openFull();
    await waitInPage(page, '确认框', hasTestId, { selector: testId('policy.full_access.cancel') });
    await page.locator('.c-modal').click({ position: { x: 4, y: 4 } });
    await waitInPage(page, '框外点掉确认框', gone, { selector: testId('policy.full_access.cancel') });
    assert.equal(await modeChanges(page), before, '点框外没有 policy.mode_changed');

    await openFull();
    await page.locator(testId('policy.full_access.cancel')).click();
    await waitInPage(page, '取消后确认框关掉', gone, { selector: testId('policy.full_access.cancel') });
    assert.equal(await modeChanges(page), before, '点取消没有 policy.mode_changed');

    await openFull();
    await waitInPage(page, '再开确认框', hasTestId, { selector: testId('policy.full_access.cancel') });
    await page.keyboard.press('Escape');
    await waitInPage(page, '按 Esc 关掉确认框', gone, { selector: testId('policy.full_access.cancel') });
    assert.equal(await modeChanges(page), before, '按 Esc 没有 policy.mode_changed');

    await openFull();
    await page.locator(testId('policy.full_access.confirm')).click();
    await waitInPage(page, '完全放开横幅', hasTestId, { selector: '[data-banner-id="full_access"]' });
    assert.equal(await modeChanges(page), before + 1);
    assert.ok(await page.locator('.c-app--full-access').count() >= 1);

    const back = page.locator(testId('policy.mode.workspace_auto'));
    if (!(await back.isVisible())) await page.locator(testId('policy.mode')).click();
    await back.click();
    await waitInPage(page, '横幅消失', gone, { selector: '[data-banner-id="full_access"]' });
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
