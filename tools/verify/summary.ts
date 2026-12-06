// verify 的参数、最后一行，以及第 5、6、7 步是否接入（11 第 1.3 节；分工计划 3.3 第 2 条：入口文件在就自动接入）。
import fs from 'node:fs';
import path from 'node:path';

export interface VerifyArgs { fast: boolean; ui: boolean; profile: 'local' | 'ci' }
export interface VerifyTotals {
  pass: boolean; profile: 'local' | 'ci'; checksPassed: number; checksTotal: number;
  tests: number; testsPassed: number; testsFailed: number; notRun: number; durationMs: number; digest: string; report: string;
}

// 第 5、6、7 步的入口：源文件在，就跑它编译出来的 tools/dist/…js。
export const STEP_ENTRIES = {
  determinism: 'tools/test-determinism.ts',
  trace: 'tools/check/trace.ts',
  buildUi: 'tools/build-ui.ts',
  testUi: 'tools/test-ui.ts',
} as const;

export function compiledEntry(source: string): string {
  return source.replace(/^tools\//, 'tools/dist/').replace(/\.ts$/, '.js');
}

export function parseVerifyArgs(argv: readonly string[]): VerifyArgs {
  const args: VerifyArgs = { fast: false, ui: false, profile: 'local' };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--fast') args.fast = true;
    else if (arg === '--ui') args.ui = true;
    else if (arg === '--profile') {
      const value = argv[i + 1];
      if (value !== 'local' && value !== 'ci') throw new Error('--profile 只能是 local 或 ci');
      args.profile = value;
      i++;
    } else {
      throw new Error(`不认识的参数：${arg ?? ''}`);
    }
  }
  return args;
}

export function verifySummaryLine(t: VerifyTotals): string {
  return [
    `VERIFY ${t.pass ? 'PASS' : 'FAIL'}`, `profile=${t.profile}`, `checks=${t.checksPassed}/${t.checksTotal}`,
    `tests=${t.tests}`, `pass=${t.testsPassed}`, `fail=${t.testsFailed}`, `not_run=${t.notRun}`,
    `duration=${(t.durationMs / 1000).toFixed(1)}s`, `digest=${t.digest.slice(0, 8)}`, `report=${t.report}`,
  ].join(' ');
}

export function wiredSteps(root: string): { determinism: boolean; trace: boolean; ui: boolean } {
  const has = (source: string): boolean => fs.existsSync(path.join(root, source));
  return { determinism: has(STEP_ENTRIES.determinism), trace: has(STEP_ENTRIES.trace), ui: has(STEP_ENTRIES.buildUi) && has(STEP_ENTRIES.testUi) };
}
