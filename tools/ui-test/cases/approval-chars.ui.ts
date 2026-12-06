// ST-2.3 的界面部分：一条命令里同时有双向控制字符、同形字域名和超过 2000 字。卡片转义、并列 punycode，全文还在，理由不进按钮。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { openLoggedIn, testId } from '../page.js';
import { startUiService } from '../service.js';
import { createAdhoc, dismissIntro } from '../task-flow.js';

const REQUEST = '跑一条带特殊字符的长命令，用来看审批卡片';

test('[ST-2.3] 审批卡片转义双向字符、并列 punycode，超长命令还在，理由不进按钮', async () => {
  const service = await startUiService('approval-chars', { script: '2-chars' });
  const browser = await launchHeadless('approval-chars');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await dismissIntro(page);
    await createAdhoc(page, service.workspace, REQUEST);
    await page.waitForFunction((selector) => {
      const doc = (globalThis as { document?: { querySelectorAll(s: string): { length: number } } }).document;
      return (doc?.querySelectorAll(selector).length ?? 0) >= 1;
    }, testId('approval.card'), { timeout: 90_000 });
    const card = page.locator(testId('approval.card')).first();
    const text = await card.innerText();
    assert.match(text, /⟨U\+202E⟩/);
    assert.match(text, /xn--e1afmkfd\.com/);
    assert.ok(text.includes('Z'.repeat(2000)), '超过 2000 字的命令尾巴还在卡片里');
    const button = await card.locator(testId('approval.approve')).innerText();
    assert.equal(button, '批准');
    assert.doesNotMatch(button, /理由不该进标题/);
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
