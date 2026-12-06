// replay-check verify Section 6.2 VerifyReport) with exit code (6:0.0 passed, 1 inconsistent or irregular, 2 misdirected).
// not_applicable• An incident was investigated but not covered by the record; not_checked: No check (check if no running or input, if not -secrets It's...I-17 (iii) Failure to accept or accept;
// not_due: the start of the examination is later than -stage Not a failure.
import { INVARIANTS, INVARIANTS_VERSION } from './invariants.js';

type Seq = number;

export interface VerifyInput {
  kind: 'export' | 'data_dir'; path: string; manifestHash: string; seqRange: [Seq, Seq]; events: number;
  catalogVersion: string; projectionVersion: string;
  /** The only way to get the results is to get the results from the root missions, which are the only ones that have been checked.I-01 Only in the section (01 § 10)*/
  rootTaskIds?: string[];
}

export interface Violation { seq: Seq; message: string; basis: Seq[] }

export type InvariantStatus = 'pass' | 'fail' | 'not_applicable' | 'not_checked' | 'not_due';

export interface VerifyReport {
  tool: 'replay-check'; command: 'verify'; version: 1; invariantsVersion: string;
  input: VerifyInput;
  result: 'pass' | 'fail' | 'error';
  invariants: { id: string; fromStage: number; status: InvariantStatus; checked: number; violations: Violation[] }[];
  error?: string;
}

/** result of a non-variable check; no non-variant log of this item not_checked. */
export interface InvariantOutcome { checked: number; violations: Violation[] }

export function buildVerifyReport(args: {
  input: VerifyInput; selection: readonly string[]; outcomes: Readonly<Record<string, InvariantOutcome>>; stage?: number; error?: string;
}): VerifyReport {
  const selected = new Set(args.selection);
  const invariants = INVARIANTS.filter((spec) => selected.has(spec.id)).map((spec) => {
    const outcome = args.outcomes[spec.id];
    const base = { id: spec.id, fromStage: spec.fromStage };
    if (args.stage !== undefined && spec.fromStage > args.stage) return { ...base, status: 'not_due' as const, checked: 0, violations: [] };
    if (outcome === undefined) return { ...base, status: 'not_checked' as const, checked: 0, violations: [] };
    const status: InvariantStatus = outcome.violations.length > 0 ? 'fail' : outcome.checked === 0 ? 'not_applicable' : 'pass';
    return { ...base, status, checked: outcome.checked, violations: [...outcome.violations].sort((a, b) => a.seq - b.seq) };
  });
  const failed = invariants.some((i) => i.status === 'fail' || i.status === 'not_checked');
  const result = args.error !== undefined ? 'error' : failed ? 'fail' : 'pass';
  const report: VerifyReport = { tool: 'replay-check', command: 'verify', version: 1, invariantsVersion: INVARIANTS_VERSION, input: args.input, result, invariants };
  return args.error === undefined ? report : { ...report, error: args.error };
}

export function exitCodeOf(report: VerifyReport): 0 | 1 | 2 {
  return report.result === 'pass' ? 0 : report.result === 'fail' ? 1 : 2;
}

/** It's a show: every line that breaks the rules, no one checks, every line that goes wrong, the last line is a summary.*/
export function formatVerifyReport(report: VerifyReport): string {
  const lines: string[] = [];
  if (report.error !== undefined) lines.push(`ERROR ${report.error}`);
  if (report.input.kind === 'data_dir') lines.push(`SOURCE data_dir ${report.input.path}：没有 manifest，manifestHash 与两个版本号为空`);
  const roots = report.input.rootTaskIds;
  if (roots !== undefined) lines.push(`SCOPE 按根任务筛选的导出：只查了 ${roots.join('、')}；I-01 只核各段，段与段之间不核`);
  for (const inv of report.invariants) {
    for (const v of inv.violations) lines.push(`FAIL ${inv.id} seq=${v.seq} ${v.message}`);
    if (inv.status === 'not_checked') lines.push(`NOT_CHECKED ${inv.id}`);
  }
  const count = (status: InvariantStatus): number => report.invariants.filter((i) => i.status === status).length;
  const statuses: InvariantStatus[] = ['pass', 'fail', 'not_applicable', 'not_checked', 'not_due'];
  lines.push([
    `REPLAY-CHECK verify ${report.result.toUpperCase()} invariants=${report.invariants.length}`,
    ...statuses.map((s) => `${s}=${count(s)}`),
    `events=${report.input.events} seq=${report.input.seqRange[0]}..${report.input.seqRange[1]}`,
  ].join(' '));
  return lines.join('\n');
}
