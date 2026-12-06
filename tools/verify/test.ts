// npm test (11) Section 1.2: In script first tsc -b All the work area bags here.test/Test below (T1 to T3).
// End Line TEST PASS|FAIL tests=... pass=... fail=... not_run=... report=...;for individual packages npm test -w @product/The name of the bag.
// Run a couple of tests and...verify Same thing.tests.ts It's...chooseTestConcurrency).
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
    // Expected failure: Environmental variables are miswritten, reported by "tool error itself".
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
