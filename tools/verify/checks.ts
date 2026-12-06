// Parallel running to check scripts (11 Section 1.3 3 "Systems, all run and sum together"); each check written out/reports/check--Log number.json.
import fs from 'node:fs';
import path from 'node:path';
import { parseJsonObject } from '../check/lib/json.js';
import { runProcess } from './proc.js';

export interface CheckRun { name: string; status: 'pass' | 'fail' | 'error'; code: number; output: string; findings: number; allowUsed: number; report: string }

function readCounts(root: string, report: string): { findings: number; allowUsed: number } | undefined {
  const file = path.join(root, report);
  if (!fs.existsSync(file)) return undefined;
  const parsed = parseJsonObject(report, fs.readFileSync(file, 'utf8'));
  if (!parsed.ok) return undefined;
  const { findings, allowUsed } = parsed.doc.value;
  return { findings: Array.isArray(findings) ? findings.length : 0, allowUsed: Array.isArray(allowUsed) ? allowUsed.length : 0 };
}

// verify Individually check multiple parameters (check name parameters).secrets It's...artifacts: out/reports/It's got reports from every inspection and tests.ndjson The log,
// Section 3.2 requires that it be run by a script; the installation package catalogue is by check:release Pipe (P)H Step 3. Run before this test, sweeps the reports that were left behind.
export const VERIFY_CHECK_ARGS: Readonly<Record<string, readonly string[]>> = { secrets: ['--artifacts', 'out/reports'] };

// Exit code 0 passed; 1 written report is "problem"; the rest counts as a script per se error.
export async function runCheckScripts(root: string, names: readonly string[], runId: string, extraArgs: readonly string[], perCheckArgs: Readonly<Record<string, readonly string[]>> = {}): Promise<CheckRun[]> {
  return Promise.all(names.map(async (name) => {
    const report = `out/reports/check-${name}-${runId}.json`;
    const result = await runProcess(process.execPath, [`tools/dist/check/${name}.js`, '--json', report, ...extraArgs, ...(perCheckArgs[name] ?? [])], { cwd: root });
    const counts = readCounts(root, report);
    const status = result.code === 0 ? 'pass' : result.code === 1 && counts !== undefined ? 'fail' : 'error';
    return { name, status, code: result.code, output: result.output, report, findings: counts?.findings ?? 0, allowUsed: counts?.allowUsed ?? 0 };
  }));
}
