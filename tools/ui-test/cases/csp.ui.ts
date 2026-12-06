// Content security policy (Section 2.2, V-07-4): style-src Not with 'unsafe-inline'The interface itself should not report any irregularities.
// Reason for violation launchHeadless The collectors that are loaded on the page before the page ' s own script are recorded... login, the top view is put through each other, and if collected, the data are empty;
// And write a style attribute string on the page, it's stopped, and it's reported: it proves that the collector is spiritual and the strategy in the response head is not really unconnected.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { launchHeadless, type CspGlobal } from '../browser.js';
import { cspViolations, openLoggedIn, testId, type PageGlobal } from '../page.js';
import { startUiService } from '../service.js';

const WAIT_MS = 60_000;

type StyleProbeGlobal = PageGlobal & {
  readonly document?: { createElement(tag: string): { setAttribute(name: string, value: string): void }; readonly body: { append(node: unknown): void } };
};

/** Write a style attribute string in the page (when a policy does not release the inline style, it will be stopped).*/
function writeInlineStyle(): void {
  const doc = (globalThis as StyleProbeGlobal).document;
  if (doc === undefined) throw new Error('页面里没有 document');
  const element = doc.createElement('div');
  element.setAttribute('style', 'color: rgb(4, 5, 6)');
  doc.body.append(element);
}

function hasViolation(): boolean {
  return ((globalThis as CspGlobal).__cspViolations?.length ?? 0) > 0;
}

test('[V-07-4][Z-487] 登录、把各个视图点一遍：页面没有报内容安全策略违规；写一个样式属性字符串会被拦下并报出来', async () => {
  const service = await startUiService('csp');
  const browser = await launchHeadless('csp');
  try {
    const page = await openLoggedIn(browser, service);
    const tabs = page.locator(`${testId('view-tabs')} button`);
    const count = await tabs.count();
    assert.ok(count >= 2, `顶部至少有“对话”“设置”两个视图，实际 ${count} 个`);
    for (let i = 0; i < count; i += 1) {
      await tabs.nth(i).click();
      await page.locator(`${testId('view-tabs')} button:nth-child(${i + 1})[aria-current="page"]`).waitFor({ timeout: WAIT_MS });
    }
    await tabs.first().click();
    assert.deepEqual(await cspViolations(page), [], '界面自己不该报内容安全策略违规');
    await page.evaluate(writeInlineStyle);
    await page.waitForFunction(hasViolation, undefined, { timeout: WAIT_MS, polling: 100 });
    assert.deepEqual((await cspViolations(page)).map((violation) => violation.directive), ['style-src-attr'], '样式属性字符串要被拦下');
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
