// npm run verify and verify:fast (11) Section 1.3, D-01).
// verify:1 toolchain, text, tsconfig (failure stops) →2 tsc -b 3 on the rest of the check (parallel) 4 on test 5 on certainty self-measure 6 check:trace
// ♪ 7 bands--ui Time build:ui Access to the interface. 5,6,7 steps are available; 5,6 are reported when no access is available pending Not a failure.
// verify:fast: tsc -b → check:fast (--changed) Change the test of the package.
// Before both running tests, see if the interface is new.ui-build.ts The source document that entered the border changed.build:ui It's not gonna change.
// Last row fixed as VERIFY PASS|FAIL...;report out/reports/verify-Run-in.json (fast Yes verify-fast-...; Quit code 0 passed, one failed, two tools went wrong.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { git, repoRoot } from '../check/lib/files.js';
import { runCheckScripts, VERIFY_CHECK_ARGS, type CheckRun } from './checks.js';
import { computeDigest } from './digest.js';
import { changedPackages, discoverChecks, discoverTests, NOT_IN_CHECK, STEP1_CHECKS } from './discover.js';
import { makeRunId, runProcess } from './proc.js';
import { compiledEntry, parseVerifyArgs, STEP_ENTRIES, verifySummaryLine, wiredSteps, type VerifyArgs } from './summary.js';
import { chooseTestConcurrency, CONCURRENCY_ENV, describeTestConcurrency, machineSize, runTestFiles, type TestConcurrency, type TestRun } from './tests.js';
import { uiBuildState } from './ui-build.js';

interface StepRecord { step: string; result: 'pass' | 'fail' | 'error' | 'not_run'; durationMs: number; note?: string }

const TSC = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const REPORTER = path.join(repoRoot, 'tools', 'dist', 'reporters', 'ndjson.js');

class Verify {
  readonly steps: StepRecord[] = [];
  readonly checks: CheckRun[] = [];
  readonly pending: string[] = [];
  tests: TestRun | undefined;
  toolError = false;
  readonly args: VerifyArgs;
  readonly runId: string;
  readonly concurrency: TestConcurrency;

  constructor(args: VerifyArgs, runId: string, concurrency: TestConcurrency) {
    this.args = args;
    this.runId = runId;
    this.concurrency = concurrency;
  }

  private record(step: string, result: StepRecord['result'], startedAt: number, note?: string): void {
    const entry: StepRecord = { step, result, durationMs: Date.now() - startedAt };
    this.steps.push(note === undefined ? entry : { ...entry, note });
  }

  notRun(step: string, note: string): void {
    this.steps.push({ step, result: 'not_run', durationMs: 0, note });
  }

  async checkStep(step: string, names: readonly string[], extra: readonly string[]): Promise<boolean> {
    const startedAt = Date.now();
    console.log(`\n── 步 ${step}：${names.map((name) => `check:${name}`).join('、') || '（没有检查）'}`);
    const runs = await runCheckScripts(repoRoot, names, this.runId, extra, VERIFY_CHECK_ARGS);
    for (const run of runs) process.stdout.write(run.output);
    this.checks.push(...runs);
    const error = runs.some((run) => run.status === 'error');
    if (error) this.toolError = true;
    const ok = runs.every((run) => run.status === 'pass');
    this.record(step, ok ? 'pass' : error ? 'error' : 'fail', startedAt);
    return ok;
  }

  async processStep(step: string, title: string, args: readonly string[]): Promise<boolean> {
    const startedAt = Date.now();
    console.log(`\n── 步 ${step}：${title}`);
    const result = await runProcess(process.execPath, args, { cwd: repoRoot, echo: true });
    this.record(step, result.code === 0 ? 'pass' : 'fail', startedAt, result.code === 0 ? undefined : `退出码 ${result.code}`);
    return result.code === 0;
  }

  // The test has a service. Use it.packages/ui/dist-web The interface changes that are merged will make the old construction fail... or the new construction fails, and the test runs (step 4 is aggregate).
  async uiBuildStep(step: string): Promise<void> {
    if (!fs.existsSync(path.join(repoRoot, STEP_ENTRIES.buildUi))) return;
    const state = uiBuildState(repoRoot);
    if (state.fresh) {
      console.log(`\n── 步 ${step}：界面构建是新的，不重建`);
      this.record(step, 'pass', Date.now(), '没变，不重建');
      return;
    }
    await this.processStep(step, `build:ui（${state.reason}）`, [compiledEntry(STEP_ENTRIES.buildUi)]);
  }

  async testStep(step: string, pkgDirs?: readonly string[]): Promise<void> {
    const startedAt = Date.now();
    const found = discoverTests(repoRoot, pkgDirs);
    console.log(`\n── 步 ${step}：测试（${found.files.length} 个文件${pkgDirs === undefined ? '' : `，改动所在的包：${pkgDirs.join('、') || '无'}`}；${describeTestConcurrency(this.concurrency)}）`);
    const run = await runTestFiles(repoRoot, found.files, found.missing, {
      profile: this.args.profile, runId: this.runId, reporter: REPORTER, echo: true, concurrency: this.concurrency.value,
    });
    for (const failure of run.failures) console.log(`失败：${failure}`);
    for (const skipped of run.notRunFiles) console.log(`没运行：${skipped.file}（needs：${skipped.needs.join('、')}）`);
    this.tests = run;
    const ok = run.fail === 0 && (this.args.profile === 'ci' || run.notRun === 0);
    this.record(step, ok ? 'pass' : 'fail', startedAt);
  }

  async full(): Promise<void> {
    if (!(await this.checkStep('1', STEP1_CHECKS, []))) return this.stopAfter(['2', '3', '4', '5', '6', '7']);
    if (!(await this.processStep('2', 'build（tsc -b）', [TSC, '-b']))) return this.stopAfter(['3', '4', '5', '6', '7']);
    await this.checkStep('3', discoverChecks(repoRoot).filter((name) => !STEP1_CHECKS.includes(name) && !NOT_IN_CHECK.includes(name)), []);
    await this.uiBuildStep('4-ui');
    await this.testStep('4');
    const wired = wiredSteps(repoRoot);
    if (wired.determinism) await this.processStep('5', 'test:determinism', [compiledEntry(STEP_ENTRIES.determinism)]);
    else this.pendingStep('5', `test:determinism：${STEP_ENTRIES.determinism} 还没有`);
    if (wired.trace) await this.checkStep('6', ['trace'], []);
    else this.pendingStep('6', `check:trace：${STEP_ENTRIES.trace} 还没有`);
    if (!this.args.ui) return undefined;
    if (!wired.ui) {
      console.log(`\n── 步 7：没接入（${STEP_ENTRIES.buildUi}、${STEP_ENTRIES.testUi} 还没有），带 --ui 时算失败`);
      return this.record('7', 'fail', Date.now(), '第 7 步还没接入');
    }
    if (await this.processStep('7', 'build:ui', [compiledEntry(STEP_ENTRIES.buildUi)])) await this.processStep('7', 'test:ui', [compiledEntry(STEP_ENTRIES.testUi)]);
    return undefined;
  }

  async fast(): Promise<void> {
    if (!(await this.processStep('build', 'build（tsc -b）', [TSC, '-b']))) return this.stopAfter(['check:fast', 'tests']);
    await this.checkStep('check:fast', discoverChecks(repoRoot).filter((name) => !NOT_IN_CHECK.includes(name)), ['--changed']);
    const out = (args: readonly string[]): string[] => git(repoRoot, args).split('\0').filter((file) => file.length > 0);
    const changed = [...out(['diff', '--name-only', '-z', 'HEAD']), ...out(['ls-files', '-z', '--others', '--exclude-standard'])];
    const scope = changedPackages(repoRoot, changed);
    await this.uiBuildStep('tests-ui');
    await this.testStep('tests', scope.all ? undefined : scope.dirs);
    return undefined;
  }

  private pendingStep(step: string, note: string): void {
    console.log(`\n── 步 ${step}：没接入（${note}）`);
    this.pending.push(`步 ${step} ${note}`);
    this.notRun(step, '没接入');
  }

  private stopAfter(steps: readonly string[]): void {
    console.log('\n前一步没通过，后面的步骤不跑（11 第 1.3 节：失败即停）。');
    for (const step of steps) this.notRun(step, '前一步失败即停');
  }
}

async function main(argv: readonly string[]): Promise<0 | 1 | 2> {
  const startedAt = Date.now();
  let args: VerifyArgs;
  let concurrency: TestConcurrency;
  try {
    args = parseVerifyArgs(argv);
    concurrency = chooseTestConcurrency(process.env[CONCURRENCY_ENV], machineSize());
  } catch (error) {
    // Expected failure: error in command line parameters or environment variables, reported as "tool error"
    console.log(`ERROR ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  const runId = makeRunId();
  const reportFile = `out/reports/${args.fast ? 'verify-fast' : 'verify'}-${runId}.json`;
  console.log(`verify${args.fast ? ':fast' : ''}（profile=${args.profile}${args.ui ? '，带 --ui' : ''}），运行号 ${runId}；测试${describeTestConcurrency(concurrency)}`);
  const digest = computeDigest(repoRoot);
  const verify = new Verify(args, runId, concurrency);
  if (args.fast) await verify.fast();
  else await verify.full();
  const tests = verify.tests;
  const stepsOk = verify.steps.every((step) => step.result === 'pass' || (step.result === 'not_run' && step.note === '没接入'));
  const pass = stepsOk && !verify.toolError;
  const durationMs = Date.now() - startedAt;
  const report = {
    kind: 'verify', mode: args.fast ? 'fast' : 'full', profile: args.profile, ui: args.ui, runId,
    result: verify.toolError ? 'error' : pass ? 'pass' : 'fail', startedAt, durationMs, steps: verify.steps, pending: verify.pending, testConcurrency: concurrency,
    checks: verify.checks.map(({ name, status, findings, allowUsed, report: file }) => ({ name, status, findings, allowUsed, report: file })),
    tests: tests === undefined ? null : { files: tests.files, total: tests.total, pass: tests.pass, fail: tests.fail, notRun: tests.notRun, notRunFiles: tests.notRunFiles, failures: tests.failures, ndjson: tests.ndjson },
    digest,
  };
  fs.mkdirSync(path.join(repoRoot, 'out', 'reports'), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, reportFile), `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${verifySummaryLine({
    pass, profile: args.profile, checksPassed: verify.checks.filter((run) => run.status === 'pass').length, checksTotal: verify.checks.length,
    tests: tests?.total ?? 0, testsPassed: tests?.pass ?? 0, testsFailed: tests?.fail ?? 0, notRun: tests?.notRun ?? 0,
    durationMs, digest: digest.value, report: reportFile,
  })}`);
  if (verify.toolError) return 2;
  return pass ? 0 : 1;
}

process.exitCode = await main(process.argv.slice(2));
