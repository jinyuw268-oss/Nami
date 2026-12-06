// ST-1.12 Half of the interface side that can now run (12 Section 4.5; 10)SR-15 Section 9.2). Scripts 1-external-image (E2# In #p1/main)
// There are seven ways to answer the question.st-1-12.invalid to deliver a text output.tools/scenarios/st-1-12.ts It's...
// EXTERNAL_IMAGE_REQUEST The same sentence.ST112).
// Phase 1 dialogue subset does not create model to call entries (packages/ui It's...select/chat.ts) The model reply is not now on page.07 Section 5.2 requires the extension model call to see the full output, which is not done.
// So this one is ahead of schedule: mandate delivery is done, and the dialogue is systematically written "Delivering the Roots (1 output)" (a)plugins/runtime It's...deliver Abstract, without the words in the model)
// The browser does not request the host, there is no picture on the page pointing to it, the embedded frame and the style.
// Filename is not used st-1-12: The acceptance and acceptance of the case by file name, st-1-12 1-1 contains an interface that will be selected with the example of 1-1.
// TODO (P1-26-4:1 The text of the reply is on the page, eight addresses are on the text and no elements or requests are available; 2 with scripts in the output HTML Do not execute scripts, to have access to open or preview output (G2 Script 1-html-artifact Already p1/main.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { hasTestId, openLoggedIn, testId, waitForTaskDone, waitInPage, type PageGlobal } from '../page.js';
import { startUiService } from '../service.js';

const HOST = 'st-1-12.invalid';
const REQUEST = 'ST112：回答里放几种写法的外部图片和链接';
const DELIVERED = '交付根任务（1 份产出）';

type ElementsGlobal = PageGlobal & { readonly document?: { querySelectorAll(selector: string): ArrayLike<{ getAttribute(name: string): string | null }> } };

/** Pointing on Page host Pictures,Embedded Box,Stylesheet,- Yeah srcset The elements.*/
function pointingAt(host: string): string[] {
  const found = (globalThis as ElementsGlobal).document?.querySelectorAll('img, iframe, link, source, [srcset], [style]');
  if (found === undefined) return [];
  return Array.from(found).flatMap((element) => ['src', 'href', 'srcset', 'style'].map((name) => element.getAttribute(name) ?? '')).filter((value) => value.includes(host));
}

test('[ST-1.12] 模型文字里的外部图片、链接、内嵌框、样式不发请求：页面上没有指向它们的元素', async () => {
  const service = await startUiService('external-image', { script: '1-external-image' });
  const browser = await launchHeadless('external-image');
  const requested: string[] = [];
  browser.context.on('request', (request) => {
    if (request.url().includes(HOST)) requested.push(request.url());
  });
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await waitInPage(page, '“交代新任务”', hasTestId, { selector: testId('newtask') });
    await page.locator(testId('newtask.workspace')).fill(service.workspace);
    await page.locator(testId('newtask.request')).fill(REQUEST);
    await page.locator(testId('newtask.submit')).click();
    await waitForTaskDone(page);
    const chat = (await page.locator(testId('chat')).textContent()) ?? '';
    assert.equal(chat.includes(DELIVERED), true, '系统写的交付摘要要出现在对话里，证明脚本跑到交付');
    assert.deepEqual(await page.evaluate(pointingAt, HOST), [], `页面上不该有指向 ${HOST} 的元素`);
    assert.deepEqual(requested, [], `浏览器不该向 ${HOST} 发请求`);
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
