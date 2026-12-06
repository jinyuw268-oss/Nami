// ST-1.12 界面一侧现在能跑的那一半（12 第 4.5 节；10 SR-15；07 第 9.2 节）。脚本 1-external-image（E2，已进 p1/main）
// 一轮答复里有七种写法、八个指向 st-1-12.invalid 的地址，并交付一份文字产出。用户的话与 tools/scenarios/st-1-12.ts 的
// EXTERNAL_IMAGE_REQUEST 同一句（脚本要求这句话里有 ST112）。
// 阶段 1 的对话子集还不造模型调用条目（packages/ui 的 select/chat.ts），模型答复现在不画在页面上。07 第 5.2 节要求展开模型调用能看到输出全文，那一条还没做。
// 所以这一条先守：任务交付完成、对话里有系统写的“交付根任务（1 份产出）”（plugins/runtime 的 deliver 摘要，不放模型写的字）、
// 浏览器不向那个主机发请求、页面上没有指向它的图片、内嵌框和样式。
// 文件名不用 st-1-12：验收按文件名子串挑用例，st-1-12 含有 1-1，会和 1-1 的界面用例一起被挑中。
// TODO(P1-26-4)：① 模型调用条目画出来以后，补“答复全文当文字在页面上、八个地址都在文字里、仍然没有元素和请求”；② 产出里带脚本的 HTML 不执行脚本，要界面有打开或预览产出的入口（G2），脚本 1-html-artifact 已在 p1/main。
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

/** 页面上指向 host 的图片、内嵌框、样式表、带 srcset 的元素。 */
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
