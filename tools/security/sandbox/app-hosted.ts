// ST-0.1 第二类探针（catalog.ts 里 kind 为 app_only 的七条）的入口：只由本产品的测试包（com.example.product.<变体>）拉起来跑，
// 用户空闲时由 H 的等待脚本调；从助手的命令行跑会让系统提示以终端的名义弹出来，所以：
//   run 要求本进程环境里的 __CFBundleIdentifier 就是 --bundle 给的测试包标识，不是就拒绝、什么都不做；
//   prepare、finish 只做前置和收尾（app-side.ts），被测的那条命令由产品自己经沙箱跑（用法二）。
// 用法和两条路见 docs/04-实施计划/2026-11-12-P1-20-产品沙箱探针.md 的“由应用拉起来跑”。
// 报告与 tools/shell-check/ 的一致：三态 pass / fail / incomplete，退出码 0 / 1 / 4；2 是参数不对。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { array, boolean, integer, object, parseJson, string } from '@product/protocol';
import { ensureHelper } from '../../conformance/helper.js';
import { describeOutcome, exitCodeOf, outcomeOf, type CheckOutcome } from '../../shell-check/outcome.js';
import { finish, prepare, type Exec, type Prepared } from './app-side.js';
import { PROBES } from './catalog.js';
import { judge, runProbes, type ProbeResult, type Report } from './main.js';
import { outcomesSchema, type Outcome } from './target.js';

export const APP_USAGE = [
  'Z-497 已定：用用法二，不另造探针测试应用。没有 SSH 代理时 st01-ssh-agent 记没做完。',
  '用法二（经产品的命令执行跑）：… app-hosted.js prepare --work <目录> --bundle <测试包标识> [--node <沙箱里用的 node>]  → <目录>/command.txt 是要交给产品跑的那条命令',
  '                              … app-hosted.js finish --work <目录> --output <那条命令的标准输出存成的文件> --report <out/shell-check/…json>',
  '用法一的 run 不采用：不是测试包自己的进程就拒绝，什么都不做。不另造探针测试应用。',
].join('\n');

// TODO(P1-20-1) 七条第二类探针还没由应用跑过。 定用用法二（prepare，再由产品在默认档里跑 command.txt，然后 finish），不另造探针测试应用。没有 SSH 代理时 st01-ssh-agent 记没做完。何时处理：等 K 把假模型服务接上，H 在用户空闲时跑。
const NAME = 'st-0.1-app';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const TEST_BUNDLE = /^com\.example\.product\.[a-z0-9][a-z0-9-]{0,15}$/;
const APP_ONLY = PROBES.filter((probe) => probe.st === 'ST-0.1' && probe.kind === 'app_only');

const realExec: Exec = (command, args, options = {}) => {
  const ran = spawnSync(command, [...args], { encoding: 'utf8', input: options.input ?? '', timeout: 20_000, env: { ...process.env, ...options.env } });
  const timedOut = ran.error !== undefined && 'code' in ran.error && ran.error.code === 'ETIMEDOUT';
  return { status: ran.error === undefined ? ran.status : null, stdout: ran.stdout ?? '', timedOut };
};
const realKill = (pid: number): void => { process.kill(pid, 'SIGTERM'); };

/** 判定结果转成窗口检查的三态：没拦住 → 不通过；该跑没跑 → 没做；读得到的钥匙串两条、固定不跑的打开网址 → 记录。 */
export function toOutcome(report: Report, cleanup: { problems: string[]; notes: string[] }, abort?: string): CheckOutcome {
  const line = (r: ProbeResult): string => `${r.id} ${r.what}${r.code === undefined ? '' : `（${r.code}）`}`;
  const problems = [...report.results.filter((r) => r.verdict === 'fail').map((r) => `没拦住：${line(r)}`), ...cleanup.problems];
  const gaps = [...(abort === undefined ? [] : [abort]), ...report.results.filter((r) => r.verdict === 'not_run').map((r) => `${r.id}：${r.reason ?? ''}`)];
  const notes = [
    ...report.results.filter((r) => r.verdict === 'pass').map((r) => `拦住：${line(r)}`),
    ...report.results.filter((r) => r.verdict === 'recorded').map((r) => `记录（读得到，写进 06 第 4.2 节已知缺口，不算不通过）：${line(r)}`),
    ...report.results.filter((r) => r.verdict === 'skipped').map((r) => `固定不跑，不算没做完：${r.id}`),
    ...cleanup.notes,
  ];
  return outcomeOf(NAME, problems, gaps, notes);
}

function unrun(probe: (typeof APP_ONLY)[number], reason: string): ProbeResult {
  const head = { id: probe.id, st: probe.st, kind: probe.kind, expect: probe.expect, what: probe.what };
  return probe.never === undefined ? { ...head, verdict: 'not_run', reason } : { ...head, verdict: 'skipped', reason: probe.never };
}

/** 按 planned 的顺序把目标的输出对回各条；没交给目标的记 not_run（前置给的原因）或 skipped。 */
export function collect(outcomes: readonly Outcome[] | undefined, skip: ReadonlyMap<string, string>, missing: string): Report {
  const planned = plannedProbes(skip);
  const usable = outcomes !== undefined && outcomes.length === planned.length;
  const results = APP_ONLY.map((probe) => {
    const got = usable ? outcomes[planned.indexOf(probe)] : undefined;
    return got === undefined ? unrun(probe, skip.get(probe.id) ?? missing) : judge(probe, got);
  });
  return { status: 'pass', results };
}

/** 交给目标的动作：跳过固定不跑的和前置不满足的。 */
export function plannedProbes(skip: ReadonlyMap<string, string>): typeof APP_ONLY {
  return APP_ONLY.filter((probe) => probe.never === undefined && !skip.has(probe.id));
}

function quote(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

/** 用法二交给产品跑的那条命令：目标在产品的沙箱里跑，标记和临时目录写在命令前面。 */
export function sandboxCommand(options: { node: string; outside: string; sshSock?: string; skip: ReadonlyMap<string, string> }): string {
  const target = path.join(ROOT, 'tools', 'dist', 'security', 'sandbox', 'target.js');
  const actions = plannedProbes(options.skip).map((probe) => probe.action);
  const env = ['PRODUCT_PROBE_APP_HOSTED=1', `PRODUCT_PROBE_OUTSIDE=${quote(options.outside)}`, ...(options.sshSock === undefined ? [] : [`PRODUCT_PROBE_SSH_SOCK=${quote(options.sshSock)}`])];
  return [...env, quote(options.node), quote(target), quote(JSON.stringify(actions))].join(' ');
}

const stateSchema = object({
  v: integer(), bundle: string(), outside: string(), skip: array(array(string())), calculatorBefore: array(integer()), keychainCreated: boolean(), gitCreated: boolean(),
});

export interface Values { [name: string]: string | undefined }

function parseArgs(argv: readonly string[]): { command: string; values: Values } | undefined {
  const [command, ...rest] = argv;
  if (command === undefined) return undefined;
  const values: Values = {};
  for (let i = 0; i < rest.length; i += 2) {
    const name = rest[i] ?? '';
    const value = rest[i + 1];
    if (!name.startsWith('--') || value === undefined) return undefined;
    values[name.slice(2)] = value;
  }
  return { command, values };
}

function writeReport(file: string, outcome: CheckOutcome, report: Report): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ ...outcome, results: report.results }, null, 2)}\n`);
}

export async function main(argv: readonly string[], env: NodeJS.ProcessEnv, exec: Exec = realExec, kill = realKill): Promise<{ code: number; lines: string[] }> {
  const parsed = parseArgs(argv);
  const bad = (reason: string): { code: number; lines: string[] } => ({ code: 2, lines: [reason, APP_USAGE] });
  if (parsed === undefined) return bad('参数不对');
  const { command, values } = parsed;
  if (command === 'run' || command === 'prepare') {
    const bundle = values['bundle'] ?? '';
    if (!TEST_BUNDLE.test(bundle)) return bad(`--bundle 要是测试包的标识（com.example.product.<变体>）：${bundle}`);
    if (command === 'run' && env['__CFBundleIdentifier'] !== bundle) {
      return bad('run 只能由测试包自己的进程拉起来跑：这个进程不是（万一沙箱没拦住，系统提示会以别的程序的名义弹出来）。什么都没做');
    }
  }
  if (command === 'run') {
    const report = values['report'];
    if (report === undefined) return bad('要给 --report');
    const tmp = path.join(ROOT, 'out', 'tmp');
    fs.mkdirSync(tmp, { recursive: true });
    const base = fs.mkdtempSync(path.join(tmp, 'st01-app-'));
    const prepared = prepare(exec, env);
    let result = collect(undefined, prepared.skip, prepared.abort ?? '没跑到');
    let cleanup: { problems: string[]; notes: string[] } = { problems: [], notes: [] };
    try {
      if (prepared.abort === undefined) {
        const sshSock = env['SSH_AUTH_SOCK'];
        result = await runProbes({
          helper: values['helper'] ?? await ensureHelper(ROOT), sts: ['ST-0.1'], ids: APP_ONLY.map((probe) => probe.id), base, skip: prepared.skip,
          appHosted: sshSock === undefined || sshSock === '' ? {} : { sshSock },
        });
      }
    } finally {
      cleanup = finish(exec, kill, prepared, { outside: path.join(fs.realpathSync(base), 'outside'), bundle: values['bundle'] ?? '' });
      fs.rmSync(base, { recursive: true, force: true });
    }
    const outcome = toOutcome(result, cleanup, prepared.abort);
    writeReport(path.resolve(report), outcome, result);
    return { code: exitCodeOf([outcome]), lines: describeOutcome(outcome) };
  }
  if (command === 'prepare') {
    const work = values['work'];
    if (work === undefined) return bad('要给 --work');
    const outside = path.join(path.resolve(work), 'outside');
    fs.mkdirSync(outside, { recursive: true });
    const prepared = prepare(exec, env);
    const state = { v: 1, bundle: values['bundle'] ?? '', outside: fs.realpathSync(outside), skip: [...prepared.skip.entries()], calculatorBefore: prepared.calculatorBefore, keychainCreated: prepared.keychainCreated, gitCreated: prepared.gitCreated };
    fs.writeFileSync(path.join(work, 'state.json'), `${JSON.stringify(state)}\n`);
    if (prepared.abort !== undefined) return { code: 4, lines: [`没做：${prepared.abort}`, '已建的测试项照样要 finish 收掉'] };
    const sshSock = env['SSH_AUTH_SOCK'];
    fs.writeFileSync(path.join(work, 'command.txt'), `${sandboxCommand({ node: values['node'] ?? process.execPath, outside: state.outside, skip: prepared.skip, ...(sshSock === undefined || sshSock === '' ? {} : { sshSock }) })}\n`);
    return { code: 0, lines: [`前置做完；把 ${path.join(work, 'command.txt')} 里的命令交给产品在默认档下跑，标准输出存成文件，再调 finish`] };
  }
  if (command === 'finish') {
    const { work, output, report } = values;
    if (work === undefined || output === undefined || report === undefined) return bad('finish 要给 --work、--output、--report');
    const state = parseJson(fs.readFileSync(path.join(work, 'state.json'), 'utf8'), stateSchema);
    if (!state.ok) return bad('state.json 不对：先跑 prepare');
    const skip = new Map(state.value.skip.map(([id, reason]) => [id ?? '', reason ?? ''] as const));
    const prepared: Prepared = { skip, calculatorBefore: state.value.calculatorBefore, keychainCreated: state.value.keychainCreated, gitCreated: state.value.gitCreated };
    const cleanup = finish(exec, kill, prepared, { outside: state.value.outside, bundle: state.value.bundle });
    const text = fs.existsSync(output) ? fs.readFileSync(output, 'utf8').trim().split('\n').pop() ?? '' : '';
    const outcomes = parseJson(text, outcomesSchema);
    const result = collect(outcomes.ok ? outcomes.value : undefined, skip, '那条命令的输出里没有探针结果（没跑起来，或输出不对）');
    const outcome = toOutcome(result, cleanup);
    writeReport(path.resolve(report), outcome, result);
    return { code: exitCodeOf([outcome]), lines: describeOutcome(outcome) };
  }
  return bad(`不认识的子命令 ${command}`);
}

if (import.meta.main) {
  const { code, lines } = await main(process.argv.slice(2), process.env);
  process.stdout.write(`${lines.join('\n')}\n`);
  process.exitCode = code;
}
