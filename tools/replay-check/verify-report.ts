// replay-check verify 的报告（11 第 6.2 节 VerifyReport）与退出码（6.1：0 通过，1 有不一致或违规，2 工具出错）。
// not_applicable：查了但记录里没有涉及的事件；not_checked：没查（检查没跑或缺输入，如没给 --secrets 的 I-17），验收算失败；
// not_due：起检阶段晚于 --stage，不算失败。
import { INVARIANTS, INVARIANTS_VERSION } from './invariants.js';

type Seq = number;

export interface VerifyInput {
  kind: 'export' | 'data_dir'; path: string; manifestHash: string; seqRange: [Seq, Seq]; events: number;
  catalogVersion: string; projectionVersion: string;
  /** 按根任务筛选的导出才有，取自导出清单：只查了这些根任务，I-01 只核段内（01 第 10 节）。 */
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

/** 一条不变量查完的结果；没有这一项的不变量记 not_checked。 */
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

/** 给人看的：每处违规一行，没查的、出错的也各一行，末行是总结。 */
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
