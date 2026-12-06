// npm run test:ui (T4 11 Section 4.1; 12 P1-26): verify --ui Step 7 build:ui;no default verify"Atttentions don't slow down."
// Run!tools/ui-test/cases/* Under * *ui.ts (Compiled to)tools/dist/ui-test/cases/*.ui.js: Each file starts its own service and has no window Chrome Take it off by process number.
// Run one file at a time (each browser and service, and only shakes when the machine is busy); screens spec, separate rows JSON Report
// Last row TEST-UI PASS|FAIL files=... tests=... pass=... fail=... report=...; Quit code 0 through, one failed.
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from './check/lib/files.js';
import { makeRunId, runProcess } from './verify/proc.js';
import { summarizeNdjson } from './verify/tests.js';

const CASES = path.join('tools', 'dist', 'ui-test', 'cases');
const REPORTER = path.join(repoRoot, 'tools', 'dist', 'reporters', 'ndjson.js');
/** Maximum number of single-use examples: start-up service, start-up browser, interface, machine time is slow (measured when load 25 to 50).*/
const CASE_TIMEOUT_MS = 300_000;

export function uiCaseFiles(root: string): string[] {
  const dir = path.join(root, CASES);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((name) => name.endsWith('.ui.js')).sort().map((name) => path.join(CASES, name));
}

async function main(argv: readonly string[]): Promise<number> {
  const only = argv.filter((arg) => !arg.startsWith('--'));
  const files = uiCaseFiles(repoRoot).filter((file) => only.length === 0 || only.some((name) => file.includes(name)));
  const runId = makeRunId();
  // No, I don't.test-*.ndjson: check:trace Name the last one.test-*.ndjson When this test report is done, the interface test report cannot replace it.
  const ndjson = `out/reports/ui-${runId}.ndjson`;
  fs.mkdirSync(path.join(repoRoot, 'out', 'reports'), { recursive: true });
  if (files.length === 0) {
    console.log(`TEST-UI FAIL files=0 （${CASES} 下没有 *.ui.js：先 tsc -b tools）`);
    return 1;
  }
  const result = await runProcess(process.execPath, [
    '--test', '--test-concurrency=1', `--test-timeout=${CASE_TIMEOUT_MS}`, '--test-reporter=spec', '--test-reporter-destination=stdout',
    `--test-reporter=${REPORTER}`, `--test-reporter-destination=${ndjson}`, ...files,
  ], { cwd: repoRoot, echo: true });
  const counts = summarizeNdjson(fs.existsSync(path.join(repoRoot, ndjson)) ? fs.readFileSync(path.join(repoRoot, ndjson), 'utf8') : '');
  for (const failure of counts.failures) console.log(`失败：${failure}`);
  const pass = result.code === 0 && counts.fail === 0 && counts.total > 0;
  console.log(`TEST-UI ${pass ? 'PASS' : 'FAIL'} files=${files.length} tests=${counts.total} pass=${counts.pass} fail=${counts.fail} report=${ndjson}`);
  return pass ? 0 : 1;
}

process.exitCode = await main(process.argv.slice(2));
