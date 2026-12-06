// npm run check 与 check:fast（11 第 1.2 节）：跑 tools/check/ 下全部已编译的检查，不含 trace、commit、release、rename、diffscope。
// check:fast 给每个检查加 --changed；带 --staged 时换成 --staged。末行 CHECK all PASS|FAIL …；退出码 0、1、2。
import { repoRoot } from '../check/lib/files.js';
import { runCheckScripts } from './checks.js';
import { discoverChecks, NOT_IN_CHECK } from './discover.js';
import { makeRunId } from './proc.js';

async function main(argv: readonly string[]): Promise<0 | 1 | 2> {
  const unknown = argv.filter((arg) => !['--fast', '--staged', '--changed'].includes(arg));
  if (unknown.length > 0) {
    console.log(`ERROR 不认识的参数：${unknown.join(' ')}`);
    return 2;
  }
  const selection = argv.includes('--staged') ? ['--staged'] : argv.includes('--fast') || argv.includes('--changed') ? ['--changed'] : [];
  const names = discoverChecks(repoRoot).filter((name) => !NOT_IN_CHECK.includes(name));
  const runs = await runCheckScripts(repoRoot, names, makeRunId(), selection);
  for (const run of runs) process.stdout.write(run.output);
  const passed = runs.filter((run) => run.status === 'pass').length;
  const findings = runs.reduce((sum, run) => sum + run.findings, 0);
  const allowUsed = runs.reduce((sum, run) => sum + run.allowUsed, 0);
  console.log(`CHECK all ${passed === runs.length ? 'PASS' : 'FAIL'} checks=${passed}/${runs.length} findings=${findings} allow_used=${allowUsed}`);
  if (runs.some((run) => run.status === 'error')) return 2;
  return passed === runs.length ? 0 : 1;
}

process.exitCode = await main(process.argv.slice(2));
