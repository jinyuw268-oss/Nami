// 1-8 "Interrupted in progress" (07 § 12.2; 01 § 9.1): script 1-restart The first model is slowly output (1 second after every 4 words) and the task is given to Agent In the work,
// Force the machine service by process number and re-open it on the same directory; the mission that was interrupted after re-opening is in "Wait for you to handle" (see table).inbox.item[data-kind="interrupted"]),
// The one in the export.Agent When you decide, why.interrupted (G2 Sentencing: display.on[0]).cases/restart.ui.ts and cases/resume.ui.ts Shared.
import type { Page } from 'playwright-core';
import type { HeadlessBrowser } from './browser.js';
import { hasTestId, openLoggedIn, testId, waitInPage, type ProbeFrameView, type ProbeGlobal } from './page.js';
import { startUiService, type UiService } from './service.js';

export const NOTES_REQUEST = '在工作文件夹里新建 notes.txt，写入三行今天的待办';
const WAIT_MS = 60_000;
/** Shows the activity "in work" in the state export (01 § 7.3 deriveDisplay- How many?*/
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

/** "Wait till you deal with the interrupted one."*/
export function interruptedItem(page: Page) {
  return page.locator(`${testId('inbox.item')}[data-kind="interrupted"]`);
}

/** - Get in the service. Give me the job. - Yes.Agent Killed hard at work, in the same directory.dir Reopen; return to the restart service and login page (the one that has been interrupted in "Wait for your processing").*/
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
    // Expected failure: no interruption after reopening; re-entry of the service.
    await service.stop();
    throw error;
  }
}
