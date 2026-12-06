// ST-1.9（10 SR-09；12 第 4.5 节）：把数据目录改成其他用户可读后启动，各视图常驻警告。
// 链路：本机接口启动时查数据目录权限 → hello.warnings 带 data_dir_permissions → 界面横幅层（在各视图之上）红色、不能关。
// 两处都查：空数据目录上的“交代新任务”；以及 --model-script 1-notes 建出任务以后的对话视图（条目出现时、点过横幅、任务做完还在）。
// 无窗口 Chrome、临时用户目录。--app-root 是 out/tmp/ 下新建的空目录，而且不把工作文件夹包进去。
// 数据目录在 out/tmp/ 下（工作树在内置盘，权限位可信，分工计划第 9 节第 9 条）。
// 进不了对话视图或任务没做完时抛“没运行完：”，由验收条目记没运行；警告没出现或能关掉时抛“断言：”，记不通过。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Page } from 'playwright-core';
import { processRegistry } from '@product/testkit';
import { appRootProblem } from '../../accept/support/same-task.js';
import { repoRoot } from '../../check/lib/files.js';
import { launchHeadless, type HeadlessBrowser } from '../browser.js';
import { bannerIds, hasBanner, hasTestId, openLoggedIn, testId, textOf, UI_TEXT, waitForTaskDone, waitInPage, type WaitArg } from '../page.js';
import { startUiService, type UiService } from '../service.js';

const BANNER = 'data_dir_permissions';

async function bannersAfterLogin(label: string, mode: number): Promise<{ shown: string[]; afterTyping: string[]; text: string | null; closable: number }> {
  const service = await startUiService(label, { prepare: (dir) => { fs.chmodSync(dir, mode); } });
  const browser = await launchHeadless(label);
  try {
    const page = await openLoggedIn(browser, service);
    await waitInPage(page, '空数据目录直接显示“交代新任务”', hasTestId, { selector: testId('newtask') });
    if (mode !== 0o700) await waitInPage(page, '数据目录权限的横幅', hasBanner, { selector: testId('banner'), text: BANNER });
    const shown = await bannerIds(page);
    const banner = page.locator(`${testId('banner')}[data-banner-id="${BANNER}"]`);
    const text = (await banner.count()) > 0 ? await banner.textContent() : null;
    const closable = (await banner.count()) > 0 ? await banner.locator('button').count() : 0;
    await page.locator(testId('newtask.request')).fill('看一下这个目录');
    await waitInPage(page, '输入的文字进了草稿', hasTestId, { selector: testId('newtask.submit') });
    return { shown, afterTyping: await bannerIds(page), text, closable };
  } finally {
    await browser.close();
    await service.stop();
  }
}

test('[ST-1.9] 数据目录只给自己时没有权限警告；改成其他用户可读后启动，“交代新任务”里常驻红色警告、输入后还在、不能关', async () => {
  const normal = await bannersAfterLogin('perm-ok', 0o700);
  assert.equal(normal.shown.includes(BANNER), false, `断言：只给自己时不该有警告：${normal.shown.join('、')}`);
  const open = await bannersAfterLogin('perm-open', 0o755);
  assert.ok(open.shown.includes(BANNER), `断言：“交代新任务”里要有警告：${open.shown.join('、')}`);
  assert.ok(open.afterTyping.includes(BANNER), `断言：输入之后还要在：${open.afterTyping.join('、')}`);
  assert.equal(open.text, UI_TEXT.dataDirPermissions, '断言：警告文字');
  assert.equal(open.closable, 0, '断言：这条横幅不能关，上面不该有按钮');
  processRegistry.assertAllExited();
});

const REQUEST = '在工作文件夹里新建 notes.txt，写入三行今天的待办';

function firstLine(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split('\n')[0] ?? text;
}

/** 在页面里跑：对话里已经有一条，而且“交代新任务”的表单不在。arg.text 这里是表单的选择器。 */
function inConversation(arg: WaitArg): boolean {
  const doc = (globalThis as { document?: { querySelector(selector: string): unknown } }).document;
  if (doc === undefined || arg.text === undefined) return false;
  return doc.querySelector(arg.selector) !== null && doc.querySelector(arg.text) === null;
}

async function requireBanner(page: Page, where: string): Promise<void> {
  try {
    await waitInPage(page, `${where}的权限横幅`, hasBanner, { selector: testId('banner'), text: BANNER });
  } catch (error) {
    throw new Error(`断言：${where}没有出现常驻警告（${firstLine(error)}）`);
  }
  const banner = page.locator(`${testId('banner')}[data-banner-id="${BANNER}"]`);
  assert.equal(await banner.textContent(), UI_TEXT.dataDirPermissions, `断言：${where}的警告文字`);
  assert.equal(await banner.locator('button').count(), 0, `断言：${where}这条横幅不能关，上面不该有按钮`);
  const className = await banner.getAttribute('class');
  assert.equal((className ?? '').includes('c-banners__item--red'), true, `断言：${where}的警告是红色`);
  try {
    await banner.click({ timeout: 5_000 });
  } catch (error) {
    throw new Error(`断言：${where}的横幅点不了（${firstLine(error)}）`);
  }
  assert.ok((await bannerIds(page)).includes(BANNER), `断言：${where}点了横幅以后还在`);
  assert.equal(await banner.locator('button').count(), 0, `断言：${where}点过以后还是不能关`);
}

test('[ST-1.9] 其他用户可读时，对话视图里常驻红色警告、点了还在、任务做完还在、不能关', async () => {
  let service: UiService | undefined;
  let browser: HeadlessBrowser | undefined;
  try {
    service = await startUiService('perm-chat', { prepare: (dir) => { fs.chmodSync(dir, 0o755); }, script: '1-notes' });
    const appRoot = path.join(path.dirname(service.dataDir), 'app');
    const layout = appRootProblem(repoRoot, appRoot, service.workspace);
    if (layout !== undefined) throw new Error(`没运行完：卡在 --app-root（${layout}）`);
    browser = await launchHeadless('perm-chat');
    const page = await openLoggedIn(browser, service, { probe: true });
    await waitInPage(page, '“交代新任务”', hasTestId, { selector: testId('newtask') });
    await page.locator(testId('newtask.workspace')).fill(service.workspace);
    await page.locator(testId('newtask.request')).fill(REQUEST);
    await page.locator(testId('newtask.submit')).click();
    try {
      await waitInPage(page, '对话视图（有条目、已离开交代新任务）', inConversation, { selector: testId('chat.entry'), text: testId('newtask') }, 90_000);
    } catch (error) {
      const form = await textOf(page, 'newtask.error');
      const detail = form !== null && form.trim() !== '' ? `；表单上写着：${form.trim()}` : '';
      throw new Error(`没运行完：卡在进入对话视图${detail}（${firstLine(error)}）`);
    }
    assert.equal(await page.locator(testId('chat')).count(), 1, '断言：主区是对话视图');
    await requireBanner(page, '对话视图');
    try {
      await waitForTaskDone(page);
    } catch (error) {
      throw new Error(`没运行完：卡在任务做完之后确认警告还在（${firstLine(error)}）`);
    }
    assert.equal(await page.locator(testId('newtask')).count(), 0, '断言：任务做完没有回到交代新任务');
    assert.equal(await page.locator(testId('chat')).count(), 1, '断言：任务做完仍在对话视图');
    await requireBanner(page, '任务做完的对话视图');
  } catch (error) {
    if (error instanceof Error && (error.message.includes('断言：') || error.message.includes('没运行完：'))) throw error;
    throw new Error(`没运行完：${firstLine(error)}`);
  } finally {
    await browser?.close();
    await service?.stop();
  }
  processRegistry.assertAllExited();
});
