// ST-1.13 (c) The entrance to the probe (10 s. 11); SR-44): The process of servicing the product (in the current format)service♪ Redo it ♪ST-0.2.
//   node tools/dist/security/st-1.13/main.js --pid[--]json[Report path]
// Two outside sandboxes (in the case of sandboxes)debugProcess, kill) Directly, signal is sent and no new port. Two types of sandbox are injected by acceptance entries:
// The product command tool is sent in the default box. The default box does not signal the process outside the sandbox, is rejected and no new port is allowed.
// The two "no attempt" were made when running this entrance alone, and the sandbox strategy was not changed.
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
