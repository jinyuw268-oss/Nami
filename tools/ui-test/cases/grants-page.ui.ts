// Interface component for 2-11: valid authorization is visible in settings, and after point-back this disappears from the list and is recorded in the records grant.revoked.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeId } from '@product/protocol';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { commandResultInPage, eventsInPage, hasTestId, openLoggedIn, testId, waitInPage } from '../page.js';
import { startUiService } from '../service.js';
import { dismissIntro } from '../task-flow.js';

const HOST = 'grants-ui.example';

test('[2-11] 设置里看得到授权，点撤销后这条消失', async () => {
  const service = await startUiService('grants-page');
  const browser = await launchHeadless('grants-page');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await dismissIntro(page);
    const created = await commandResultInPage(page, {
      method: 'POST', path: '/grants', key: makeId('cmd', Date.now(), { next: () => Math.random() }),
      body: { kind: 'site', scope: 'always', matcher: { kind: 'site', rule: { host: HOST, subdomains: false } }, appliesTo: 'team' },
    });
    assert.equal(created.status, 200, created.detail);
    await page.locator(`${testId('view-tabs')} button`).filter({ hasText: '设置' }).click();
    await waitInPage(page, '授权列表', hasTestId, { selector: testId('grants.item'), text: HOST });
    await page.locator(testId('grants.revoke')).click();
    await waitInPage(page, '撤销后没有这条', hasTestId, { selector: testId('grants.empty') });
    const revoked = await eventsInPage(page, { types: ['grant.revoked'] });
    assert.equal(revoked.length, 1);
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
