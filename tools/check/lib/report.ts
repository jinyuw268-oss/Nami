// Check the reporting format common to scripts (11 Section 3.1). Only through default, without warning.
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
  // Check the summary attached to the report (in thousands of euros)check:allowed The license category is aggregated, 11 Section 3.2; no key.
  summary?: Record<string, unknown>;
}

// related"The problem is also a matter of "document."files One type of model only concerns the selected document, for example, relying on writing in package.json Question reported.tsconfig.json.
export interface RawFinding extends Finding { related?: string[] }

export interface CheckContext {
  root: string;
  mode: 'all' | 'files';
  files: readonly string[];
  allFiles(): readonly string[];
  readText(file: string): string;
  // Checking to put a summary of the report in the report, and leave it empty.
  summary: Record<string, unknown>;
}

/** Tightening the list of exemptions: only which rules are to be allowed, who can approve, and which one is to be allowed to be used.user or architect Whatever. No use.*/
export interface AllowPolicy {
  rules?: readonly string[];
  approvers?: readonly ('user' | 'architect')[];
  /** Give the question a "utilisation"; the question of release of an exemption entry is a different use, the entry is a problem.*/
  kindOf?(finding: Finding): string;
  /** The text of the question; when it is, the purpose match It has to be in this text (the text does not include the other questions in the same line), otherwise the entry is not right for the problem.*/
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
