// Run test (11 Section 1.3 step 4): node --test,--test-timeout= 120,000, no retry; screen use spec, separate rows JSON Report
// Count only the type of test It's...pass, fail; Skipping, to-dos recorded as failure (CR-16 The test files that were not compiled were also failed.
// --profile ci No more statements.needs♪ And the documents, the notes ♪not_run; local All of them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseJsonObject } from '../check/lib/json.js';
import { NEEDS, type TestFile } from './discover.js';
import { runProcess } from './proc.js';

export interface TestCounts { total: number; pass: number; fail: number; failures: string[] }
export interface TestRun extends TestCounts { files: number; notRun: number; notRunFiles: { file: string; needs: string[] }[]; ndjson: string; code: number }

// Run several tests simultaneously: node --test Default is "Can be nuclable − 1", 10 nuclides 16 GB The machine is all in one place, nine at a time, the memory is all over the exchange.
// Environmental variables are given to it (must be positive integers, empty strings are not given); no access max (2, min (Can be confirmed) - 1, floor (PhysicoRAM 3 ÷)GiB))).
export const CONCURRENCY_ENV = 'VERIFY_TEST_CONCURRENCY';
const GIB = 1024 ** 3;
const MEMORY_PER_TEST_PROCESS = 3 * GIB;
const MIN_CONCURRENCY = 2;

export interface MachineSize { cores: number; memoryBytes: number }
export interface TestConcurrency extends MachineSize { value: number; from: 'env' | 'default' }

export function chooseTestConcurrency(env: string | undefined, machine: MachineSize): TestConcurrency {
  if (env !== undefined && env !== '') {
    const value = Number(env);
    if (!/^\d+$/.test(env) || !Number.isSafeInteger(value) || value < 1) throw new Error(`${CONCURRENCY_ENV} 要是正整数，现在是“${env}”`);
    return { ...machine, value, from: 'env' };
  }
  const byMemory = Math.floor(machine.memoryBytes / MEMORY_PER_TEST_PROCESS);
  return { ...machine, value: Math.max(MIN_CONCURRENCY, Math.min(machine.cores - 1, byMemory)), from: 'default' };
}

export function describeTestConcurrency(choice: TestConcurrency): string {
  return choice.from === 'env'
    ? `同时 ${choice.value} 个测试进程，取自环境变量 ${CONCURRENCY_ENV}`
    : `同时 ${choice.value} 个测试进程，按可用核数 ${choice.cores}、物理内存 ${(choice.memoryBytes / GIB).toFixed(1)} GiB 取的默认值`;
}

export function machineSize(): MachineSize {
  return { cores: os.availableParallelism(), memoryBytes: os.totalmem() };
}

export function nodeTestArgs(compiled: readonly string[], options: { concurrency: number; reporter: string; ndjson: string }): string[] {
  return [
    '--test', '--test-timeout=120000', `--test-concurrency=${options.concurrency}`, '--test-reporter=spec', '--test-reporter-destination=stdout',
    `--test-reporter=${options.reporter}`, `--test-reporter-destination=${options.ndjson}`, ...compiled,
  ];
}

export function summarizeNdjson(text: string): TestCounts {
  const counts: TestCounts = { total: 0, pass: 0, fail: 0, failures: [] };
  for (const raw of text.split('\n')) {
    if (raw.trim() === '') continue;
    const parsed = parseJsonObject('test.ndjson', raw);
    if (!parsed.ok) continue;
    const line = parsed.doc.value;
    if ((line['event'] !== 'pass' && line['event'] !== 'fail') || line['type'] !== 'test') continue;
    counts.total += 1;
    const where = `${String(line['file'] ?? '')} ${String(line['name'] ?? '')}`;
    const problem = line['event'] === 'fail' ? '' : line['skip'] !== undefined ? '（跳过）' : line['todo'] !== undefined ? '（待办）' : undefined;
    if (problem === undefined) {
      counts.pass += 1;
    } else {
      counts.fail += 1;
      counts.failures.push(`${where}${problem}`);
    }
  }
  return counts;
}

// Default for line-by-line reports out/reports/test-Run-in.ndjson, check:trace Get the latest one there; use this implementer elsewhere (e.g. acceptance entry run) to give it to the ndjson..to write your own directory.
export async function runTestFiles(
  root: string, files: readonly TestFile[], missing: readonly string[],
  options: { profile: 'local' | 'ci'; runId: string; reporter: string; echo: boolean; concurrency: number; ndjson?: string },
): Promise<TestRun> {
  const invalid = files.filter((file) => file.needs.some((need) => !NEEDS.includes(need)));
  const runnable = options.profile === 'ci' ? files.filter((file) => file.needs.length === 0) : [...files];
  const notRun = files.filter((file) => !runnable.includes(file));
  const ndjson = options.ndjson ?? `out/reports/test-${options.runId}.ndjson`;
  fs.mkdirSync(path.dirname(path.join(root, ndjson)), { recursive: true });
  let counts: TestCounts = { total: 0, pass: 0, fail: 0, failures: [] };
  let code = 0;
  if (runnable.length > 0) {
    const args = nodeTestArgs(runnable.map((file) => file.compiled), { concurrency: options.concurrency, reporter: options.reporter, ndjson });
    const result = await runProcess(process.execPath, args, { cwd: root, echo: options.echo });
    code = result.code;
    counts = summarizeNdjson(fs.existsSync(path.join(root, ndjson)) ? fs.readFileSync(path.join(root, ndjson), 'utf8') : '');
  } else {
    fs.writeFileSync(path.join(root, ndjson), '');
  }
  const failures = [
    ...counts.failures,
    ...missing.map((source) => `${source}（没有编译产物）`),
    ...invalid.map((file) => `${file.compiled}（needs 里有 11 第 8.2 节以外的取值：${file.needs.join('、')}）`),
  ];
  let fail = counts.fail + missing.length + invalid.length;
  if (code !== 0 && counts.fail === 0) {
    fail += 1;
    failures.push(`node --test 退出码 ${code}，报告里却没有失败的测试`);
  }
  return {
    total: counts.total + missing.length + invalid.length, pass: counts.pass, fail, failures,
    files: runnable.length, notRun: notRun.length, notRunFiles: notRun.map((file) => ({ file: file.compiled, needs: file.needs })), ndjson, code,
  };
}
