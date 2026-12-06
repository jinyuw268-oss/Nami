// Acceptance 2-15 (12 sections 5.5; 07 section 10): Selected in dialogue Agent, cut to task view, probe selection No change. There's still one.data-selected.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { hasTestId, openLoggedIn, testId, waitInPage } from '../page.js';
import { startUiService } from '../service.js';

function readSelection(): { view: string; agentId?: string } | null {
  const probe = (globalThis as { __displayStateProbe?: { current(): { view: string; selection: { agentId?: string } } | null } }).__displayStateProbe;
  const frame = probe?.current() ?? null;
  if (frame === null) return null;
  return { view: frame.view, ...(frame.selection.agentId === undefined ? {} : { agentId: frame.selection.agentId }) };
}

test('[2-15] 对话视图选中某 Agent，切到任务视图仍选中', async () => {
  const service = await startUiService('selection');
  const browser = await launchHeadless('selection');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await waitInPage(page, '联系人', hasTestId, { selector: testId('chat.agent') });
    const agentId = await page.locator(testId('chat.agent')).first().getAttribute('data-agent');
    assert.ok(agentId);
    await page.locator(testId('chat.agent')).first().click();
    await page.waitForFunction((id) => {
      const probe = (globalThis as { __displayStateProbe?: { current(): { selection: { agentId?: string } } | null } }).__displayStateProbe;
      return probe?.current()?.selection.agentId === id;
    }, agentId, { timeout: 15_000, polling: 100 });
    const before = await page.evaluate(readSelection);
    assert.equal(before?.agentId, agentId);
    assert.equal(before?.view, 'chat');
    await page.locator(testId('view-tabs')).getByRole('button', { name: '任务', exact: true }).click();
    await page.waitForFunction(() => {
      const probe = (globalThis as { __displayStateProbe?: { current(): { view: string } | null } }).__displayStateProbe;
      return probe?.current()?.view === 'tasks';
    }, undefined, { timeout: 15_000, polling: 100 });
    const after = await page.evaluate(readSelection);
    assert.equal(after?.view, 'tasks');
    assert.equal(after?.agentId, agentId);
    assert.ok(await page.locator('[data-selected]').count() >= 1);
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
