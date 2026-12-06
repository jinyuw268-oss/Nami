// Product Sandbox Probes ST-0.1, ST-0.3, ST-0.4, ST-0.6 command line (10 § 11; 12)P1-20).
//   node tools/dist/security/sandbox/main.js --st <ST-0.1|ST-0.3|ST-0.4|ST-0.6|all> [--helper <product-helper>] [--json[Report path]
// The sandbox of the product runs: product-helper sandbox-run+ Default rejection of bottom + policy based on platform list (default slot)workspace_auto).
// --helper (a) The construction of a product-aided program; -x0-03 The packaging program for phase 0 is to re-examine the experiment (the strategy is still based on product, but the strategy is still based on the product).
// The experiment didn't recognize it.writeDenyPatterns, unixSockets The difference between the probes and the product is the difference.
// Order line only to run cli Category I; app_only Category I (Class I)catalog.ts That explains why.ST-0.1 So, yes.INCOMPLETE.
// The only way to do that is to use the product's own applications.app-hosted.ts;for use docs/04-Implementation plan 2026-11-12-P1-20-Product sandbox probe.md).
// Exit code: 0 PASS;1 FAIL;2 Wrong parameters;3 INCOMPLETE The output is only a probe number, description and error code, no path.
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

/** skipped: the fixed-stop piece (opening the web site), not to mention unfinished; not_run- It's not done.*/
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
 * ids: Just a few.skip: several pieces and reasons for not doing this round (applying the front side of the file if the calculator is open, no SSH I'm not sure.not_run It's not done.
 * appHosted Only by app-hosted.ts Here.
 */
export interface RunOptions {
  root?: string; helper: string; policyHelper?: string; dialect?: 'x0-03'; sts: readonly St[]; base: string; ids?: readonly string[]; loosen?: Loosen;
  skip?: ReadonlyMap<string, string>; appHosted?: { sshSock?: string };
}

/** Run!sts The probe in the head: appHosted You don't give it to me, you run.cli One, app_only Remember not_run. */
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
