// Circumstances 1-restart Subprocess: Start the machine service here (real service in process, scripts 1-restart We'll put the door on the door, we'll talk about the job, and we'll push the virtual time to show up.stopAt That one.
// And then no more dialing, waiting to be killed by the test process.SIGKILL...and then the standard entry was closed and the test process was closed.
// Usage: node --disable-sigusr1 tools/dist/scenarios/restart-child.js< Run position > < Model > < Event type >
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
