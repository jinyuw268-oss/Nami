// npm run setup Access 11 Section 1.2 setup Line 1; division of labour plan 13.1: Run and divide the list by file name index Every module outside,
// Next step adds only one file, without changing here. Each module exports setupStep; run all and aggregate, one step fails and no other steps are stopped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { repoRoot } from '../check/lib/files.js';
import { isRecord } from '../check/lib/json.js';
import { defaultDownloadDir } from '../package/config.js';

export interface SetupContext { root: string; downloadDir: string; log(line: string): void }
export type SetupResult = { ok: true; detail: string } | { ok: false; detail: string };
export interface SetupStep { name: string; run(context: SetupContext): Promise<SetupResult> }

const STEP_FILE = /\.m?js$/;
const ENTRY_FILE = /^index\.m?js$/;

function isSetupStep(value: unknown): value is SetupStep {
  return isRecord(value) && typeof value['name'] === 'string' && typeof value['run'] === 'function';
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export async function discoverSteps(dir: string): Promise<{ steps: SetupStep[]; problems: string[] }> {
  const files = fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && STEP_FILE.test(entry.name) && !ENTRY_FILE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const steps: SetupStep[] = [];
  const problems: string[] = [];
  for (const file of files) {
    try {
      const loaded: unknown = await import(pathToFileURL(path.join(dir, file)).href);
      const step = isRecord(loaded) ? loaded['setupStep'] : undefined;
      if (isSetupStep(step)) steps.push(step);
      else problems.push(`${file} 没有导出符合约定的 setupStep（要有 name 和 run）`);
    } catch (error) {
      problems.push(`${file} 加载不了：${messageOf(error)}`);
    }
  }
  return { steps, problems };
}

export async function runSetup(dir: string, base: { root: string; downloadDir: string }, print: (line: string) => void): Promise<{ pass: boolean; steps: number; failed: number }> {
  const found = await discoverSteps(dir);
  let failed = found.problems.length;
  for (const problem of found.problems) print(`SETUP ${problem}`);
  if (found.steps.length === 0) {
    print('SETUP 没有找到任何步骤');
    failed += 1;
  }
  for (const step of found.steps) {
    let result: SetupResult;
    try {
      result = await step.run({ ...base, log: print });
    } catch (error) {
      result = { ok: false, detail: `步骤抛出了错误：${messageOf(error)}` };
    }
    print(`SETUP ${step.name} ${result.ok ? 'OK' : 'FAIL'} ${result.detail}`);
    if (!result.ok) failed += 1;
  }
  const pass = failed === 0;
  print(`SETUP ${pass ? 'PASS' : 'FAIL'} steps=${found.steps.length} failed=${failed}`);
  return { pass, steps: found.steps.length, failed };
}

export function parseSetupArgs(argv: readonly string[]): { ok: true; downloadDir: string | undefined } | { ok: false; reason: string } {
  let downloadDir: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = argv[i + 1];
    if (arg !== '--download-dir') return { ok: false, reason: `不认识的参数：${arg ?? ''}` };
    if (value === undefined || value.startsWith('--')) return { ok: false, reason: '--download-dir 后面要有目录' };
    downloadDir = value;
    i += 1;
  }
  return { ok: true, downloadDir };
}

// Quit code: 0 all successful, 1 step failed, 2 command line or environment not right.
async function main(argv: readonly string[]): Promise<0 | 1 | 2> {
  const args = parseSetupArgs(argv);
  if (!args.ok) {
    console.log(`ERROR ${args.reason}`);
    return 2;
  }
  const downloadDir = args.downloadDir === undefined ? defaultDownloadDir(process.env) : { ok: true as const, dir: path.resolve(args.downloadDir) };
  if (!downloadDir.ok) {
    console.log(`ERROR ${downloadDir.reason}`);
    return 2;
  }
  const outcome = await runSetup(path.dirname(fileURLToPath(import.meta.url)), { root: repoRoot, downloadDir: downloadDir.dir }, console.log);
  return outcome.pass ? 0 : 1;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
