// Second version of 1-4: yes Agent I'm gonna kill my own machine service at work.K It's...dev:service --model-script 1-restart: first model stream
// Output slowly (1 second after 4 words) and in the display of the condition after the task is given Agent At work, and then kill by process.disconnect.ui.ts Same:
// Page clock Draws a broken frame in 5 seconds, all Agent The event is unknown (the one who worked before the killing was also inside); the banner "disconnected from the service and last updated on...",
// The whole screen is frozen, there's no "work" on the page. No names.disconnect: Take a name for the entries of 1-4 and select one file.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { hasTestId, openLoggedIn, testId, textOf, UI_TEXT, waitInPage, type ProbeFrameView, type ProbeGlobal } from '../page.js';
import { startUiService } from '../service.js';

const LIMIT_MS = 5000;
const WAIT_MS = 60_000;
const REQUEST = '在工作文件夹里新建 notes.txt，写入三行今天的待办';
/** Shows the activity "in work" in the state export (01 § 7.3 deriveDisplay- How many?*/
const WORKING: readonly string[] = ['awaiting_model', 'streaming', 'running_tool', 'working', 'awaiting_approval'];

/** It's a frame in the page, and it's a frame until there's a frame.Agent The event is...kinds One of them, back to that frame.*/
async function firstWorking(arg: { readonly kinds: readonly string[]; readonly timeoutMs: number }): Promise<ProbeFrameView> {
  const probe = (globalThis as ProbeGlobal).__displayStateProbe;
  if (probe === undefined) throw new Error('页面上没有显示状态导出（地址片段没带 probe=1？）');
  let frame = probe.current() ?? await probe.next(0, arg.timeoutMs);
  while (!frame.agents.some((agent) => arg.kinds.includes(agent.activity))) frame = await probe.next(frame.frameId, arg.timeoutMs);
  return frame;
}

/** From Page afterFrameId One frame back, one frame back, and back to the first frame to be broken.*/
async function firstDisconnected(arg: { readonly afterFrameId: number; readonly timeoutMs: number }): Promise<ProbeFrameView> {
  const probe = (globalThis as ProbeGlobal).__displayStateProbe;
  if (probe === undefined) throw new Error('页面上没有显示状态导出（地址片段没带 probe=1？）');
  let frame = await probe.next(arg.afterFrameId, arg.timeoutMs);
  while (frame.connection !== 'disconnected') frame = await probe.next(frame.frameId, arg.timeoutMs);
  return frame;
}

test('[1-4] 有 Agent 在工作时强杀本机服务：页面时钟 5 秒内画出断开的帧，全部 Agent 的活动为未知；横幅写最后更新时间，整屏冻结，没有“工作中”', async () => {
  const service = await startUiService('kill-working', { script: '1-restart' });
  const browser = await launchHeadless('kill-working');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await waitInPage(page, '“交代新任务”', hasTestId, { selector: testId('newtask') });
    await page.locator(testId('newtask.workspace')).fill(service.workspace);
    await page.locator(testId('newtask.request')).fill(REQUEST);
    await page.locator(testId('newtask.submit')).click();
    const working = await page.evaluate(firstWorking, { kinds: WORKING, timeoutMs: WAIT_MS });
    const busy = working.agents.filter((agent) => WORKING.includes(agent.activity)).map((agent) => agent.agentId);
    const start = await page.evaluate(() => ({ frameId: (globalThis as ProbeGlobal).__displayStateProbe?.current()?.frameId ?? 0, wallAt: performance.timeOrigin + performance.now() }));
    const disconnected = page.evaluate(firstDisconnected, { afterFrameId: start.frameId, timeoutMs: WAIT_MS });
    await service.kill();
    const frame = await disconnected;
    const elapsed = frame.wallAt - start.wallAt;
    assert.ok(elapsed <= LIMIT_MS, `页面时钟上用了 ${Math.round(elapsed)} 毫秒，要不超过 ${LIMIT_MS}`);
    assert.deepEqual(frame.agents.filter((agent) => agent.activity !== 'unknown'), [], '断开的帧里每个 Agent 的活动都要是未知');
    assert.deepEqual(busy.filter((agentId) => !frame.agents.some((agent) => agent.agentId === agentId)), [], '杀之前在工作的 Agent 断开后还列着，活动是未知');
    const banner = page.locator(`${testId('banner')}[data-banner-id="disconnected"]`);
    await banner.waitFor({ timeout: WAIT_MS });
    assert.match(await banner.textContent() ?? '', /^与本机服务断开 · 最后更新于 \d{1,2}:\d{2}(?::\d{2})?$/, '要写最后更新的绝对时间');
    assert.equal(await page.locator(testId('app')).getAttribute('aria-busy'), 'true', '断开时整屏冻结、命令按钮禁用');
    assert.equal(await textOf(page, 'connection-status'), UI_TEXT.disconnected);
    assert.equal((await page.locator('body').textContent() ?? '').includes(UI_TEXT.working), false, '断开后不该有任何“工作中”');
  } finally {
    await browser.close();
    await service.stop();
  }
  processRegistry.assertAllExited();
});
