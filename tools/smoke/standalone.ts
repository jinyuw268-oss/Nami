// Single-run smoke (Sections 4.5 and 9.4): no shell, single-sourced (Sections 4.5 and 9.4)dev:service The only way to do this is to make sure that the project is implemented.
// No window browser opens login address, login, sees the main page, then stops service by the process number you recorded, off browser.
// "Same job gets the same file and log order" does not run over the smoke, by receiving entries 1-11.tools/accept/support/same-task.ts) Against Desktop Mode.
// Command line: node tools/dist/smoke/standalone.js Last line SMOKE PASS|FAIL|PARTIAL...;exit code 0 by (include)PARTIAL),1 failed.
import { pathToFileURL } from 'node:url';
import { launchHeadless } from '../ui-test/browser.js';
import { openLoggedIn, testId } from '../ui-test/page.js';
import { describeStop, scrub, startUiService } from '../ui-test/service.js';

export interface SmokeResult {
  readonly steps: string[];
  readonly exitCode: number | null;
  /** The half that didn't run, it says what's waiting for.*/
  readonly notRun: string[];
}

export const SAME_TASK_WAITS_FOR = '验收条目 1-11 对照桌面模式（本冒烟只登录和停服务）';

export async function runStandaloneSmoke(label = 'smoke'): Promise<SmokeResult> {
  const steps: string[] = [];
  const service = await startUiService(label);
  steps.push(`单独运行的本机服务起来了（进程号 ${service.pid}，端口 ${service.port}，只在 127.0.0.1）`);
  let exitCode: number | null = null;
  try {
    const browser = await launchHeadless(label);
    try {
      steps.push(`无窗口 Chrome 起来了（进程号 ${browser.pid}）`);
      const page = await openLoggedIn(browser, service);
      const tabs = await page.locator(testId('view-tabs')).count();
      steps.push(`登录成功，主页面出来了，连接“已连接”${tabs > 0 ? '，有视图切换' : ''}`);
    } finally {
      await browser.close();
    }
  } finally {
    const stopped = await service.stop();
    exitCode = stopped.code;
    steps.push(`SIGTERM 后本机服务${describeStop(stopped)}`);
  }
  return { steps, exitCode, notRun: [`同一任务得到同样的文件和日志顺序：等${SAME_TASK_WAITS_FOR}`] };
}

async function main(): Promise<number> {
  try {
    const result = await runStandaloneSmoke();
    for (const step of result.steps) console.log(step);
    for (const note of result.notRun) console.log(`没运行：${note}`);
    const ok = result.exitCode === 0;
    console.log(`SMOKE ${ok ? (result.notRun.length > 0 ? 'PARTIAL' : 'PASS') : 'FAIL'} steps=${result.steps.length} not_run=${result.notRun.length}`);
    return ok ? 0 : 1;
  } catch (error) {
    // Expected failure: one step that has not been taken; one that has been deleted and then printed.
    console.log(`SMOKE FAIL ${scrub(error instanceof Error ? error.message : String(error))}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main();
