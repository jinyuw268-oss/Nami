// tools Use of your own test: temporary catalogues are only built in warehouses out/tmp/Down (%1)CR-15).
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '@product/testkit';
import { collectExpectations, compareWithExpected, describeMismatch } from '../check/lib/expect.js';
import { repoRoot } from '../check/lib/files.js';
import type { CheckDefinition, CheckReport } from '../check/lib/report.js';
import { runCheck } from '../check/lib/run.js';

// Each time a new unnamed directory is created by the system: the process number will be reused and no names will be given by the "process number plus number".testkit Delete it.
export function makeTempDir(label: string): string {
  const dir = path.join(tempDir(`tools-test-${process.pid}`), label);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function writeFiles(dir: string, files: Readonly<Record<string, string | Uint8Array>>): void {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

export function fixtureDir(check: string, kind: 'pass' | 'fail'): string {
  return path.join(repoRoot, 'tools', 'check', 'fixtures', check, kind);
}

// Run a running check on a sample directory, with expect: Tag ratio: mismatch (a) The blank string is not reported missing, but is not reported; rulesCovered It's the rule number that appears in the expectation.
export async function runFixture(def: CheckDefinition, check: string, kind: 'pass' | 'fail'): Promise<{ report: CheckReport; mismatch: string; rulesCovered: string[] }> {
  const root = fixtureDir(check, kind);
  const report = await runCheck(def, root, { kind: 'all' });
  const expected = collectExpectations(root);
  const mismatch = report.error ?? describeMismatch(compareWithExpected(expected, report.findings));
  const rulesCovered = [...new Set(expected.map((e) => e.rule))].sort();
  return { report, mismatch, rulesCovered };
}
