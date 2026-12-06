// 并行跑检查脚本（11 第 1.3 节第 3 步“可以并行，全部跑完再汇总”）；每个检查写 out/reports/check-<名>-<运行号>.json。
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

// verify 给个别检查多带的参数（检查名 → 参数）。secrets 的 --artifacts：out/reports/ 里有各检查的报告和测试的 ndjson 日志，
// 11 第 3.2 节要求由跑它的脚本指过来；安装包目录由 check:release 管（H 线）。步 3 跑在本次测试之前，扫的是此前留下的报告。
export const VERIFY_CHECK_ARGS: Readonly<Record<string, readonly string[]>> = { secrets: ['--artifacts', 'out/reports'] };

// 退出码 0 通过；1 且写出了报告是“有问题”；其余（含没写出报告就退出）算脚本自己出错。
export async function runCheckScripts(root: string, names: readonly string[], runId: string, extraArgs: readonly string[], perCheckArgs: Readonly<Record<string, readonly string[]>> = {}): Promise<CheckRun[]> {
  return Promise.all(names.map(async (name) => {
    const report = `out/reports/check-${name}-${runId}.json`;
    const result = await runProcess(process.execPath, [`tools/dist/check/${name}.js`, '--json', report, ...extraArgs, ...(perCheckArgs[name] ?? [])], { cwd: root });
    const counts = readCounts(root, report);
    const status = result.code === 0 ? 'pass' : result.code === 1 && counts !== undefined ? 'fail' : 'error';
    return { name, status, code: result.code, output: result.output, report, findings: counts?.findings ?? 0, allowUsed: counts?.allowUsed ?? 0 };
  }));
}
