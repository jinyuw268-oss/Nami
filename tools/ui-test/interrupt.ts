// 1-8 的“进行中被打断”（07 第 12.2 节；01 第 9.1 节）：脚本 1-restart 的第一个模型慢慢输出（每 4 个字隔 1 秒），交代任务后等有 Agent 在工作，
// 按进程号强杀本机服务，再在同一个目录上重开；重开后被中断的根任务在“等你处理”里（inbox.item[data-kind="interrupted"]），
// 导出里那个 Agent 等你决定、原因 interrupted（G2 给的判法：display.on[0]）。cases/restart.ui.ts 和 cases/resume.ui.ts 共用。
import type { Page } from 'playwright-core';
import type { HeadlessBrowser } from './browser.js';
import { hasTestId, openLoggedIn, testId, waitInPage, type ProbeFrameView, type ProbeGlobal } from './page.js';
import { startUiService, type UiService } from './service.js';

export const NOTES_REQUEST = '在工作文件夹里新建 notes.txt，写入三行今天的待办';
const WAIT_MS = 60_000;
/** 显示状态导出里算“在工作”的活动（01 第 7.3 节 deriveDisplay 的几种）。 */
const WORKING: readonly string[] = ['awaiting_model', 'streaming', 'running_tool', 'working', 'awaiting_approval'];

async function firstWorking(arg: { readonly kinds: readonly string[]; readonly timeoutMs: number }): Promise<ProbeFrameView> {
  const probe = (globalThis as ProbeGlobal).__displayStateProbe;
  if (probe === undefined) throw new Error('页面上没有显示状态导出（地址片段没带 probe=1？）');
  let frame = probe.current() ?? await probe.next(0, arg.timeoutMs);
  while (!frame.agents.some((agent) => arg.kinds.includes(agent.activity))) frame = await probe.next(frame.frameId, arg.timeoutMs);
  return frame;
}

type DecisionGlobal = { readonly __displayStateProbe?: { current(): { readonly agents: readonly { readonly display?: { readonly on?: readonly { readonly kind: string; readonly reason?: string }[] } }[] } | null } };

function waitingOnInterrupt(): boolean {
  const agents = (globalThis as DecisionGlobal).__displayStateProbe?.current()?.agents ?? [];
  return agents.some((agent) => agent.display?.on?.[0]?.kind === 'user_decision' && agent.display.on[0].reason === 'interrupted');
}

/** “等你处理”里被中断的那一项。 */
export function interruptedItem(page: Page) {
  return page.locator(`${testId('inbox.item')}[data-kind="interrupted"]`);
}

/** 起服务、交代任务、有 Agent 在工作时强杀，在同一个目录 dir 上重开；返回重开的服务和登录好的页面（“等你处理”里已经有被中断的那一项）。 */
export async function startInterrupted(label: string, dir: string, browser: HeadlessBrowser): Promise<{ service: UiService; page: Page }> {
  const first = await startUiService(`${label}-1`, { script: '1-restart', dir });
  try {
    const page = await openLoggedIn(browser, first, { probe: true });
    await waitInPage(page, '“交代新任务”', hasTestId, { selector: testId('newtask') });
    await page.locator(testId('newtask.workspace')).fill(first.workspace);
    await page.locator(testId('newtask.request')).fill(NOTES_REQUEST);
    await page.locator(testId('newtask.submit')).click();
    await page.evaluate(firstWorking, { kinds: WORKING, timeoutMs: WAIT_MS });
    await first.kill();
    await page.close();
  } finally {
    await first.stop();
  }
  const service = await startUiService(`${label}-2`, { script: '1-restart', dir });
  try {
    const page = await openLoggedIn(browser, service, { probe: true });
    await interruptedItem(page).waitFor({ timeout: WAIT_MS });
    await page.waitForFunction(waitingOnInterrupt, undefined, { timeout: WAIT_MS, polling: 250 });
    return { service, page };
  } catch (error) {
    // 预期失败：重开以后没看到被中断的那一项；收掉这次起的服务再报。
    await service.stop();
    throw error;
  }
}
