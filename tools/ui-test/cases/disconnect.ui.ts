// 1-4（立项阶段 1 第 4 条；07 第 12.1 节；08 第 8.4 节；12 第 4.5 节）：强杀本机服务，5 秒内界面显示“与本机服务断开”和最后更新时间，
// 不再显示任何 Agent 在工作。按显示状态导出判（12 第 4.5 节）：第一个 connection 为 disconnected 的帧，全部 Agent 的 activity 为 unknown；
// 时限按页面自己的时钟：杀之前在页面里取一次 performance.timeOrigin + performance.now()，和那一帧的 wallAt 比（同一个时钟），
// 杀进程在取值之后，量出来的只会偏长。横幅上的文字和整屏冻结再按画面查一遍（导出这一版没有横幅）。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processRegistry } from '@product/testkit';
import { launchHeadless } from '../browser.js';
import { openLoggedIn, testId, textOf, UI_TEXT, type ProbeFrameView, type ProbeGlobal } from '../page.js';
import { startUiService } from '../service.js';

const LIMIT_MS = 5000;
const WAIT_MS = 60_000;

/** 在页面里从 afterFrameId 往后一帧一帧等，返回第一个断开的帧。 */
async function firstDisconnected(arg: { readonly afterFrameId: number; readonly timeoutMs: number }): Promise<ProbeFrameView> {
  const probe = (globalThis as ProbeGlobal).__displayStateProbe;
  if (probe === undefined) throw new Error('页面上没有显示状态导出（地址片段没带 probe=1？）');
  let frame = await probe.next(arg.afterFrameId, arg.timeoutMs);
  while (frame.connection !== 'disconnected') frame = await probe.next(frame.frameId, arg.timeoutMs);
  return frame;
}

test('[1-4] 强杀本机服务：页面时钟 5 秒内画出断开的帧，全部 Agent 的活动为未知；横幅写“与本机服务断开 · 最后更新于 …”，整屏冻结，没有“工作中”', async () => {
  const service = await startUiService('disconnect');
  const browser = await launchHeadless('disconnect');
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    const start = await page.evaluate(() => ({ frameId: (globalThis as ProbeGlobal).__displayStateProbe?.current()?.frameId ?? 0, wallAt: performance.timeOrigin + performance.now() }));
    const disconnected = page.evaluate(firstDisconnected, { afterFrameId: start.frameId, timeoutMs: WAIT_MS });
    await service.kill();
    const frame = await disconnected;
    const elapsed = frame.wallAt - start.wallAt;
    assert.ok(elapsed <= LIMIT_MS, `页面时钟上用了 ${Math.round(elapsed)} 毫秒，要不超过 ${LIMIT_MS}`);
    assert.deepEqual(frame.agents.filter((agent) => agent.activity !== 'unknown'), [], '断开的帧里每个 Agent 的活动都要是未知');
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
