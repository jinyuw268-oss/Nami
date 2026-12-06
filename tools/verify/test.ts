// npm test（11 第 1.2 节）：脚本里先 tsc -b，这里跑全部工作区包 test/ 下的测试（T1 至 T3）。
// 末行 TEST PASS|FAIL tests=… pass=… fail=… not_run=… report=…；单个包用 npm test -w @product/<包名>。
// 同时跑几个测试进程和 verify 一样（见 tests.ts 的 chooseTestConcurrency）。
import path from 'node:path';
import { repoRoot } from '../check/lib/files.js';
import { discoverTests } from './discover.js';
import { makeRunId } from './proc.js';
import { chooseTestConcurrency, CONCURRENCY_ENV, describeTestConcurrency, machineSize, runTestFiles, type TestConcurrency } from './tests.js';

async function main(): Promise<0 | 1 | 2> {
  let concurrency: TestConcurrency;
  try {
    concurrency = chooseTestConcurrency(process.env[CONCURRENCY_ENV], machineSize());
  } catch (error) {
    // 预期失败：环境变量写错，按“工具自己出错”报。
    console.log(`ERROR ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  const found = discoverTests(repoRoot);
  console.log(`测试 ${found.files.length} 个文件；${describeTestConcurrency(concurrency)}`);
  const run = await runTestFiles(repoRoot, found.files, found.missing, {
    profile: 'local', runId: makeRunId(), reporter: path.join(repoRoot, 'tools', 'dist', 'reporters', 'ndjson.js'), echo: true, concurrency: concurrency.value,
  });
  for (const failure of run.failures) console.log(`失败：${failure}`);
  const pass = run.fail === 0 && run.notRun === 0;
  console.log(`TEST ${pass ? 'PASS' : 'FAIL'} tests=${run.total} pass=${run.pass} fail=${run.fail} not_run=${run.notRun} report=${run.ndjson}`);
  return pass ? 0 : 1;
}

process.exitCode = await main();
