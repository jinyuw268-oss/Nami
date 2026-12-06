// 检查脚本共用的报告格式（11 第 3.1 节）。只有通过与不通过，没有警告。
export type EpochMs = number;
export interface Finding { rule: string; file: string; line: number; col: number; message: string; hint: string }
export interface AllowUse { file: string; entry: string; reason: string; ref: string }
export interface CheckReport {
  check: string; rules: string[];
  scope: { mode: 'all' | 'files'; files: number };
  result: 'pass' | 'fail' | 'error';
  findings: Finding[];
  allowUsed: AllowUse[];
  startedAt: EpochMs; durationMs: number;
  error?: string;
  // 检查附在报告里的汇总（check:allowed 的许可证类别汇总，11 第 3.2 节）；没有就没有这个键。
  summary?: Record<string, unknown>;
}

// related：问题也“涉及”的文件。--files 一类模式只报涉及所选文件的问题，比如依赖写在 package.json、问题报在 tsconfig.json。
export interface RawFinding extends Finding { related?: string[] }

export interface CheckContext {
  root: string;
  mode: 'all' | 'files';
  files: readonly string[];
  allFiles(): readonly string[];
  readText(file: string): string;
  // 检查往里放要附进报告的汇总，空着就不进报告。
  summary: Record<string, unknown>;
}

/** 豁免清单的收紧：只放行哪些规则、谁能批准、一条只放行哪一种用法。没写就是：所有规则、user 或 architect 都行、不分用法。 */
export interface AllowPolicy {
  rules?: readonly string[];
  approvers?: readonly ('user' | 'architect')[];
  /** 给问题分“用法”；一条豁免条目放行的问题分属不同用法就不放行，条目算问题。 */
  kindOf?(finding: Finding): string;
  /** 问题自己的那段文字；有它时，条目的 match 必须落在这段文字里（同一行里别的问题的文字不算），不然条目对不上这个问题。 */
  anchorOf?(finding: Finding): string;
}

export interface CheckDefinition {
  name: string;
  rules: string[];
  allow?: boolean;
  allowPolicy?: AllowPolicy;
  fileScoped?: boolean;
  run(ctx: CheckContext): Promise<RawFinding[]> | RawFinding[];
}

function seeAlso(rule: string): string {
  if (/^CR-\d+$/.test(rule)) return `（见 11 第 2.2 节 ${rule}）`;
  if (/^E-\d+$/.test(rule)) return `（见 00 第 2 节 ${rule}）`;
  return `（见 11 第 3.2 节 ${rule}）`;
}

export function formatFinding(f: Finding): string {
  return `FAIL ${f.rule} ${f.file}:${f.line}:${f.col} ${f.message} → ${f.hint}${seeAlso(f.rule)}`;
}

export function summaryLine(report: CheckReport): string {
  const word = report.result === 'pass' ? 'PASS' : 'FAIL';
  return `CHECK ${report.check} ${word} findings=${report.findings.length} allow_used=${report.allowUsed.length}`;
}

export function exitCodeOf(report: CheckReport): 0 | 1 | 2 {
  if (report.result === 'pass') return 0;
  return report.result === 'fail' ? 1 : 2;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function sortFindings<T extends Finding>(findings: readonly T[]): T[] {
  return [...findings].sort((a, b) =>
    compareText(a.file, b.file) || a.line - b.line || a.col - b.col || compareText(a.rule, b.rule) || compareText(a.message, b.message));
}
