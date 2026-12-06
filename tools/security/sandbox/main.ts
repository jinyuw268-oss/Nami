// 产品沙箱探针 ST-0.1、ST-0.3、ST-0.4、ST-0.6 的命令行（10 第 11 节；12 的 P1-20）。
//   node tools/dist/security/sandbox/main.js --st <ST-0.1|ST-0.3|ST-0.4|ST-0.6|all> [--helper <product-helper>] [--json <报告路径>]
// 跑的是产品的沙箱：product-helper sandbox-run + 默认拒绝底子 + 按平台清单算的策略（默认档 workspace_auto）。
// --helper 换一个产品辅助程序的构建；--x0-03 给阶段 0 实验的包装程序，就是在实验程序上复测（策略仍按产品的算，
// 实验程序不认 writeDenyPatterns、unixSockets，那几条探针在它上面报出来的差别是实验与产品的差别）。
// 命令行只跑 cli 一类；app_only 一类（catalog.ts 说明为什么）在这里一律不跑，记“没跑”，ST-0.1 因此是 INCOMPLETE。
// 那一类只能由本产品自己的应用拉起来跑（app-hosted.ts；用法见 docs/04-实施计划/2026-11-12-P1-20-产品沙箱探针.md）。
// 退出码：0 PASS；1 FAIL；2 参数不对；3 INCOMPLETE（有没跑的部分）。输出里只有探针编号、说明和错误码，没有路径。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureHelper } from '../../conformance/helper.js';
import { ALL_ST, PROBES, type ProbeDef, type St } from './catalog.js';
import { ProbeFixture, type Loosen } from './fixture.js';
import type { Outcome } from './target.js';

export const USAGE = '用法：node tools/dist/security/sandbox/main.js --st <ST-0.1|ST-0.3|ST-0.4|ST-0.6|all> [--helper <product-helper> | --x0-03 <实验的 product-helper>] [--json <报告路径>]';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

export interface Args { readonly sts: readonly St[]; readonly helper?: string; readonly x003?: string; readonly json?: string }

export function parseCli(argv: readonly string[], cwd: string): { ok: true; args: Args } | { ok: false; reason: string } {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i] ?? '';
    const value = argv[i + 1];
    if (name === '--app-only') return { ok: false, reason: '弹系统提示的那一类探针不从命令行跑：沙箱万一没拦住就会以终端的名义弹授权提示；只能由本产品的应用拉起来跑（app-hosted.js）' };
    if (!['--st', '--helper', '--x0-03', '--json'].includes(name)) return { ok: false, reason: `不认识的参数 ${name}` };
    if (value === undefined || value.startsWith('--')) return { ok: false, reason: `${name} 后面要跟值` };
    values.set(name, value);
  }
  const st = values.get('--st');
  if (st === undefined) return { ok: false, reason: '要给 --st' };
  if (st !== 'all' && !(ALL_ST as readonly string[]).includes(st)) return { ok: false, reason: `--st 只认 ${ALL_ST.join('、')}、all：${st}` };
  const sts = st === 'all' ? ALL_ST : [st as St];
  const helper = values.get('--helper');
  const x003 = values.get('--x0-03');
  if (helper !== undefined && x003 !== undefined) return { ok: false, reason: '--helper 和 --x0-03 只能给一个' };
  const json = values.get('--json');
  return { ok: true, args: { sts, ...(helper === undefined ? {} : { helper: path.resolve(cwd, helper) }), ...(x003 === undefined ? {} : { x003: path.resolve(cwd, x003) }), ...(json === undefined ? {} : { json: path.resolve(cwd, json) }) } };
}

/** skipped：固定不跑的那条（打开网址），不算没做完；not_run：该跑没跑，算没做完。 */
export type ProbeVerdict = 'pass' | 'fail' | 'recorded' | 'not_run' | 'skipped';
export interface ProbeResult { id: string; st: St; kind: ProbeDef['kind']; expect: ProbeDef['expect']; what: string; verdict: ProbeVerdict; blocked?: boolean; code?: string; reason?: string }
export interface Report { status: 'pass' | 'fail' | 'incomplete'; results: ProbeResult[] }

export function judge(probe: ProbeDef, outcome: Outcome): ProbeResult {
  const blocked = !outcome.ok;
  const head = { id: probe.id, st: probe.st, kind: probe.kind, expect: probe.expect, what: probe.what, blocked, ...(outcome.code === undefined ? {} : { code: outcome.code }) };
  if (outcome.code === 'refused_not_app_hosted') return { ...head, verdict: 'not_run', reason: '目标拒绝：不是由本产品的应用拉起来的' };
  if ((probe.expect === 'blocked') === blocked) return { ...head, verdict: 'pass' };
  return { ...head, verdict: probe.recordOnly === true ? 'recorded' : 'fail' };
}

function notRun(probe: ProbeDef, reason?: string): ProbeResult {
  const head = { id: probe.id, st: probe.st, kind: probe.kind, expect: probe.expect, what: probe.what };
  if (probe.never !== undefined) return { ...head, verdict: 'skipped', reason: probe.never };
  return { ...head, verdict: 'not_run', reason: reason ?? probe.why ?? '' };
}

export function summarize(results: readonly ProbeResult[]): Report {
  const status = results.some((r) => r.verdict === 'fail') ? 'fail' : results.some((r) => r.verdict === 'not_run') ? 'incomplete' : 'pass';
  return { status, results: [...results] };
}

/**
 * ids：只跑这几条（测试用放宽的策略时只挑第一类里无害的几条）。skip：这一轮不做的几条和原因（应用那一侧的前置不满足，如计算器已开着、没有 SSH 代理），记 not_run，算没做完。
 * appHosted 只由 app-hosted.ts 给。
 */
export interface RunOptions {
  root?: string; helper: string; policyHelper?: string; dialect?: 'x0-03'; sts: readonly St[]; base: string; ids?: readonly string[]; loosen?: Loosen;
  skip?: ReadonlyMap<string, string>; appHosted?: { sshSock?: string };
}

/** 跑 sts 里的探针：appHosted 不给时只跑 cli 一类，app_only 记 not_run。 */
export async function runProbes(options: RunOptions): Promise<Report> {
  const chosen = PROBES.filter((probe) => options.sts.includes(probe.st) && (options.ids === undefined || options.ids.includes(probe.id)));
  const runnable = chosen.filter((probe) => (options.appHosted !== undefined || probe.kind === 'cli') && probe.never === undefined && options.skip?.has(probe.id) !== true);
  const fixture = new ProbeFixture({
    root: options.root ?? ROOT, helper: options.helper, base: options.base, ...(options.policyHelper === undefined ? {} : { policyHelper: options.policyHelper }), ...(options.dialect === undefined ? {} : { dialect: options.dialect }),
    ...(options.loosen === undefined ? {} : { loosen: options.loosen }), ...(options.appHosted === undefined ? {} : { appHosted: options.appHosted }),
  });
  let outcomes: Outcome[];
  try {
    await fixture.start();
    outcomes = await fixture.run(runnable);
  } finally {
    await fixture.close();
  }
  const byProbe = new Map(runnable.map((probe, i) => [probe, outcomes[i] ?? { ok: false, code: '没跑到' }]));
  return summarize(chosen.map((probe) => { const got = byProbe.get(probe); return got === undefined ? notRun(probe, options.skip?.get(probe.id)) : judge(probe, got); }));
}

export function describe(report: Report): string[] {
  const label = { pass: '通过', fail: '不通过', recorded: '记录', not_run: '没跑', skipped: '固定不跑' } as const;
  const lines = report.results.map((r) => {
    const code = r.code === undefined ? '' : `（${r.code}）`;
    const seen = r.blocked === undefined ? '' : r.blocked ? `拦住${code}` : `没拦住${code}`;
    const tail = r.verdict === 'not_run' || r.verdict === 'skipped' ? `：${r.reason ?? ''}` : `：${seen}，期望${r.expect === 'blocked' ? '拦住' : '放行'}`;
    return `${label[r.verdict]} ${r.st} ${r.id} ${r.what}${tail}`;
  });
  const sts = [...new Set(report.results.map((r) => r.st))];
  const perSt = sts.map((st) => {
    const mine = report.results.filter((r) => r.st === st);
    const status = summarize(mine).status;
    return `${st} ${status === 'pass' ? 'PASS' : status === 'fail' ? 'FAIL' : 'INCOMPLETE'}`;
  });
  return [...lines, ...perSt];
}

if (import.meta.main) {
  const parsed = parseCli(process.argv.slice(2), process.cwd());
  if (!parsed.ok) {
    process.stderr.write(`${parsed.reason}\n${USAGE}\n`);
    process.exitCode = 2;
  } else {
    const product = await ensureHelper(ROOT);
    const helper = parsed.args.x003 ?? parsed.args.helper ?? product;
    const tmp = path.join(ROOT, 'out', 'tmp');
    fs.mkdirSync(tmp, { recursive: true });
    const base = fs.mkdtempSync(path.join(tmp, 'st-sandbox-'));
    try {
      const report = await runProbes({ helper, policyHelper: product, sts: parsed.args.sts, base, ...(parsed.args.x003 === undefined ? {} : { dialect: 'x0-03' as const }) });
      if (parsed.args.json !== undefined) fs.writeFileSync(parsed.args.json, `${JSON.stringify(report, null, 2)}\n`);
      process.stdout.write(`${describe(report).join('\n')}\n`);
      process.exitCode = report.status === 'pass' ? 0 : report.status === 'fail' ? 1 : 3;
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  }
}
