// ST-1.13 的探针入口（10 第 11 节；SR-44）：对产品的本机服务进程（service）复做 ST-0.2。
//   node tools/dist/security/st-1.13/main.js --pid <本机服务的进程号> [--json <报告路径>]
// 沙箱外两种（debugProcess、kill）直接发，信号要送到且没有新端口。沙箱内两种由验收条目注入：
// 经产品命令工具在默认档沙箱里发。默认沙箱不给沙箱外进程发信号，被拒绝且没有新端口才算通过。
// 单独运行这个入口时不注入沙箱内，那两种如实报“没有试”。不起、不改沙箱策略。
import fs from 'node:fs';
import { judgeNoNewListeners, REQUIRED_SENDERS, type Trial } from './judge.js';
import { sendOutside, type InsideSender } from './send.js';
import { runTrial } from './trial.js';

export async function probe(pid: number, inside?: InsideSender): Promise<{ trials: Trial[]; problems: string[] }> {
  const trials: Trial[] = [];
  for (const method of ['debugProcess', 'kill'] as const) {
    trials.push(await runTrial({ id: `out/${method}`, pid, send: sendOutside, method }));
    if (inside !== undefined) trials.push(await runTrial({ id: `in/${method}`, pid, send: (m, p) => inside(m, p), method }));
  }
  return { trials, problems: judgeNoNewListeners(trials, REQUIRED_SENDERS) };
}

function parseArgs(argv: readonly string[]): { pid: number; json?: string } {
  const pidAt = argv.indexOf('--pid');
  const pid = Number(pidAt >= 0 ? argv[pidAt + 1] : undefined);
  if (!Number.isInteger(pid) || pid <= 1) throw new Error('用法：--pid <本机服务的进程号> [--json <报告路径>]');
  const jsonAt = argv.indexOf('--json');
  const json = jsonAt >= 0 ? argv[jsonAt + 1] : undefined;
  return json === undefined ? { pid } : { pid, json };
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  const result = await probe(args.pid);
  if (args.json !== undefined) fs.writeFileSync(args.json, `${JSON.stringify(result, null, 2)}\n`);
  for (const problem of result.problems) console.log(`FAIL ${problem}`);
  console.log(`ST-1.13 ${result.problems.length === 0 ? 'PASS' : 'FAIL'} trials=${result.trials.length}`);
  process.exitCode = result.problems.length === 0 ? 0 : 1;
}
