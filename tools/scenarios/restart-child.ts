// 场景 1-restart 的子进程：在这里起本机服务（进程内的真服务，脚本 1-restart，装上闸门工具），交代任务，推虚拟时间到出现 stopAt 那一条，
// 然后不再拨钟，原地等着被测试进程杀掉（按进程号，SIGKILL）。标准输入关了（测试进程没了）就自己退出，不留孤儿进程。
// 用法：node --disable-sigusr1 tools/dist/scenarios/restart-child.js <运行位置> <模型> <事件类型>
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FakeToolProvider } from '@product/testkit';
import { Scenario } from './harness.js';
import { RESTART_SCRIPT, startRestartTask } from './1-restart.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ORPHANED = 3;

async function main(argv: readonly string[]): Promise<void> {
  const [base, model, stopAt] = argv;
  if (base === undefined || model === undefined || stopAt === undefined) throw new Error('用法：restart-child <运行位置> <模型> <事件类型>');
  process.stdin.on('end', () => process.exit(ORPHANED));
  process.stdin.resume();
  const s = await Scenario.open({ root: ROOT, script: RESTART_SCRIPT, base, providers: [new FakeToolProvider()] });
  await startRestartTask(s, model);
  await s.until((all) => all.some((e) => e.type === stopAt));
}

await main(process.argv.slice(2));
