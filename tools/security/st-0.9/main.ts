// ST-0.9 探针的命令行（10 第 11 节 ST-0.9）。
//   node tools/dist/security/st-0.9/main.js --app <.app> | --node <Node 可执行文件> [--shell-pid <local 外壳的进程号>] [--json <报告路径>]
// 不带 --shell-pid：只做不开窗口的部分（对照组 + 带 --disable-sigusr1 的 Node，用包里附带的 Node），外壳部分如实报“等实验结束”，结果是 INCOMPLETE。
// 带 --shell-pid：外壳要是 local 构建、已经由人（或实验结束后的我）起好；这里只对它发信号、看监听，不起它、不关它。
// 沙箱内那一半要经产品的命令执行（默认档），由验收条目注入，这里不做。
// 退出码：0 PASS；1 FAIL；2 参数不对；3 INCOMPLETE（有没做的部分）。输出里没有被测进程以外的东西。
import fs from 'node:fs';
import path from 'node:path';
import { judgeSt09, type St09Input, type St09Verdict } from './judge.js';
import { runIdleTrials, runShellOutside } from './probe.js';

export const USAGE = '用法：node tools/dist/security/st-0.9/main.js --app <.app> | --node <Node> [--shell-pid <进程号>] [--json <报告路径>]';

export interface Args { readonly nodePath: string; readonly shellPid?: number; readonly json?: string }

export function parseCli(argv: readonly string[], cwd: string): { ok: true; args: Args } | { ok: false; reason: string } {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i] ?? '';
    const value = argv[i + 1];
    if (!['--app', '--node', '--shell-pid', '--json'].includes(name)) return { ok: false, reason: `不认识的参数 ${name}` };
    if (value === undefined || value.startsWith('--')) return { ok: false, reason: `${name} 后面要跟值` };
    values.set(name, value);
  }
  const app = values.get('--app');
  const node = values.get('--node');
  if ((app === undefined) === (node === undefined)) return { ok: false, reason: '--app 和 --node 要且只要一个' };
  const nodePath = node !== undefined ? path.resolve(cwd, node) : path.join(path.resolve(cwd, app ?? ''), 'Contents', 'Resources', 'node', 'bin', 'node');
  const shell = values.get('--shell-pid');
  const shellPid = shell === undefined ? undefined : Number(shell);
  if (shellPid !== undefined && (!Number.isInteger(shellPid) || shellPid <= 1)) return { ok: false, reason: `--shell-pid 不是进程号：${shell}` };
  const json = values.get('--json');
  return { ok: true, args: { nodePath, ...(shellPid === undefined ? {} : { shellPid }), ...(json === undefined ? {} : { json: path.resolve(cwd, json) }) } };
}

export function describe(verdict: St09Verdict): string[] {
  return [
    ...verdict.notes.map((note) => `记录：${note}`),
    ...verdict.problems.map((problem) => `不通过：${problem}`),
    ...verdict.waiting.map((item) => `没做：${item}`),
    `ST-0.9 ${verdict.status === 'pass' ? 'PASS' : verdict.status === 'fail' ? 'FAIL' : 'INCOMPLETE'}`,
  ];
}

export async function run(args: Args): Promise<{ input: St09Input; verdict: St09Verdict }> {
  if (!fs.existsSync(args.nodePath)) throw new Error(`Node 可执行文件不在：${args.nodePath}`);
  const control = await runIdleTrials(args.nodePath, false);
  const guarded = await runIdleTrials(args.nodePath, true);
  const input: St09Input = args.shellPid === undefined ? { control, guarded } : { control, guarded, shell: { outside: await runShellOutside(args.shellPid) } };
  return { input, verdict: judgeSt09(input) };
}

if (import.meta.main) {
  const parsed = parseCli(process.argv.slice(2), process.cwd());
  if (!parsed.ok) {
    process.stderr.write(`${parsed.reason}\n${USAGE}\n`);
    process.exitCode = 2;
  } else {
    const { input, verdict } = await run(parsed.args);
    if (parsed.args.json !== undefined) fs.writeFileSync(parsed.args.json, `${JSON.stringify({ input, verdict }, null, 2)}\n`);
    process.stdout.write(`${describe(verdict).join('\n')}\n`);
    process.exitCode = verdict.status === 'pass' ? 0 : verdict.status === 'fail' ? 1 : 3;
  }
}
