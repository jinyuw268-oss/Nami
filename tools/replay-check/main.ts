// npm run replay-check -- <命令> …（11 第 6.1 节）。现在有 verify、recompute、diff-run；export 留到阶段 9。
// 退出码：0 通过，1 有不一致或违规，2 工具出错（参数不对、读不了来源）。--json 另写一份报告。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseVerifyArgs } from './args.js';
import { diffRuns, parseDiffRunArgs } from './diff-run.js';
import { discoverInvariants } from './invariant.js';
import { parseRecomputeArgs, recompute } from './recompute.js';
import { loadRun } from './sources.js';
import { exitCodeOf, formatVerifyReport } from './verify-report.js';
import { runVerify } from './verify.js';

const INVARIANTS_DIR = fileURLToPath(new URL('./src/invariants/', import.meta.url));
const COMMANDS = ['verify', 'recompute', 'diff-run'];

async function verifyCommand(rest: readonly string[]): Promise<number> {
  const parsed = parseVerifyArgs(rest);
  if (!parsed.ok) {
    process.stderr.write(`replay-check verify: ${parsed.message}\n`);
    return 2;
  }
  const report = await runVerify(parsed.value, await discoverInvariants(INVARIANTS_DIR));
  process.stdout.write(`${formatVerifyReport(report)}\n`);
  if (parsed.value.json !== undefined) {
    fs.mkdirSync(path.dirname(path.resolve(parsed.value.json)), { recursive: true });
    fs.writeFileSync(parsed.value.json, `${JSON.stringify(report, null, 2)}\n`);
  }
  return exitCodeOf(report);
}

/** 不给 --out：标准输出只有状态那一行，总结写标准错误；给了：状态写文件，总结写标准输出。 */
function recomputeCommand(rest: readonly string[]): number {
  const fail = (message: string): number => {
    process.stderr.write(`replay-check recompute: ${message}\n`);
    return 2;
  };
  const parsed = parseRecomputeArgs(rest);
  if (!parsed.ok) return fail(parsed.message);
  const run = loadRun(parsed.value.source);
  if (!run.ok) return fail(run.message);
  const result = recompute(run.events, parsed.value.atSeq === undefined ? {} : { atSeq: parsed.value.atSeq });
  if (!result.ok) return fail(result.message);
  const summary = `REPLAY-CHECK recompute OK headSeq=${String(result.headSeq)} source=${run.source.kind} events=${String(run.events.length)}\n`;
  const out = parsed.value.out;
  if (out === undefined) {
    process.stdout.write(`${result.text}\n`);
    process.stderr.write(summary);
    return 0;
  }
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, `${result.text}\n`);
  process.stdout.write(summary);
  return 0;
}

/** 有差别：先打第一处差别（DIFF 序号 类型 路径，下面两行是两边的值），末行总结，退出码 1；没差别 0。 */
async function diffRunCommand(rest: readonly string[]): Promise<number> {
  const fail = (message: string): number => {
    process.stderr.write(`replay-check diff-run: ${message}\n`);
    return 2;
  };
  const parsed = parseDiffRunArgs(rest);
  if (!parsed.ok) return fail(parsed.message);
  const a = loadRun(parsed.value.a);
  if (!a.ok) return fail(`A：${a.message}`);
  const b = loadRun(parsed.value.b);
  if (!b.ok) return fail(`B：${b.message}`);
  const diff = await diffRuns(a, b, parsed.value.level);
  const counts = `events=${String(a.events.length)}/${String(b.events.length)}`;
  if (diff === undefined) {
    process.stdout.write(`REPLAY-CHECK diff-run SAME level=${parsed.value.level} ${counts}\n`);
    return 0;
  }
  process.stdout.write(`DIFF seq=${String(diff.seq)} type=${diff.type} path=${diff.path}\n  A：${diff.left}\n  B：${diff.right}\n`);
  process.stdout.write(`REPLAY-CHECK diff-run DIFFERENT level=${parsed.value.level} ${counts}\n`);
  return 1;
}

async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === 'verify') return verifyCommand(rest);
  if (command === 'recompute') return recomputeCommand(rest);
  if (command === 'diff-run') return diffRunCommand(rest);
  process.stderr.write(`replay-check: 不认识的命令 ${command ?? '（没给）'}；现在可用：${COMMANDS.join('、')}\n`);
  return 2;
}

process.exitCode = await main(process.argv.slice(2));
