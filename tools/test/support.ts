// tools 自己的测试用：临时目录只建在仓库的 out/tmp/ 下（CR-15）。
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '@product/testkit';
import { collectExpectations, compareWithExpected, describeMismatch } from '../check/lib/expect.js';
import { repoRoot } from '../check/lib/files.js';
import type { CheckDefinition, CheckReport } from '../check/lib/report.js';
import { runCheck } from '../check/lib/run.js';

// 每次都由系统新建一个不重名的目录：进程号会被重用，不能按“进程号加计数”拼名字。测试退出时由 testkit 删掉。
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

// 对一个样例目录跑检查，与 expect: 标记比：mismatch 为空串表示不漏报、不多报；rulesCovered 是期望里出现过的规则号。
export async function runFixture(def: CheckDefinition, check: string, kind: 'pass' | 'fail'): Promise<{ report: CheckReport; mismatch: string; rulesCovered: string[] }> {
  const root = fixtureDir(check, kind);
  const report = await runCheck(def, root, { kind: 'all' });
  const expected = collectExpectations(root);
  const mismatch = report.error ?? describeMismatch(compareWithExpected(expected, report.findings));
  const rulesCovered = [...new Set(expected.map((e) => e.rule))].sort();
  return { report, mismatch, rulesCovered };
}
