// 1-11 的单独运行冒烟（12 第 4.5 节；08 第 9.4 节）：不开外壳，单独起本机服务（dev:service 的单独运行模式），
// 无窗口浏览器打开登录地址、登录、看到主页面，再按自己记下的进程号停服务、关浏览器。
// “同一任务得到同样的文件和日志顺序”不在这条冒烟里重复跑，由验收条目 1-11（tools/accept/support/same-task.ts）对照桌面模式。
// 命令行：node tools/dist/smoke/standalone.js，最后一行 SMOKE PASS|FAIL|PARTIAL …；退出码 0 通过（含 PARTIAL），1 失败。
import { pathToFileURL } from 'node:url';
import { launchHeadless } from '../ui-test/browser.js';
import { openLoggedIn, testId } from '../ui-test/page.js';
import { describeStop, scrub, startUiService } from '../ui-test/service.js';

export interface SmokeResult {
  readonly steps: string[];
  readonly exitCode: number | null;
  /** 没运行的那一半，写明在等什么。 */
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
    // 预期失败：哪一步没走通；抹掉登录码再打印。
    console.log(`SMOKE FAIL ${scrub(error instanceof Error ? error.message : String(error))}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main();
