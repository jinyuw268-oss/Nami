// npm run test:ui（T4，11 第 4.1 节；12 的 P1-26）：verify --ui 的第 7 步在 build:ui 之后调它；不进默认的 verify（默认那一套不许变慢）。
// 跑 tools/ui-test/cases/ 下的 *.ui.ts（编译到 tools/dist/ui-test/cases/*.ui.js）：每个文件自己起本机服务和无窗口 Chrome，用完按进程号收掉。
// 一次只跑一个文件（每个都起浏览器和服务，机器忙时并行只会更抖）；屏幕用 spec，另写逐行 JSON 报告。
// 最后一行 TEST-UI PASS|FAIL files=… tests=… pass=… fail=… report=…；退出码 0 通过、1 有失败。
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from './check/lib/files.js';
import { makeRunId, runProcess } from './verify/proc.js';
import { summarizeNdjson } from './verify/tests.js';

const CASES = path.join('tools', 'dist', 'ui-test', 'cases');
const REPORTER = path.join(repoRoot, 'tools', 'dist', 'reporters', 'ndjson.js');
/** 单条用例的上限：起服务、起浏览器、等界面，机器忙时都慢（负载 25 至 50 时实测过）。 */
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
  // 不叫 test-*.ndjson：check:trace 取名字排最后的 test-*.ndjson 当本次测试报告，界面测试的报告不能顶替它。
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
