// replay-check diff-run（11 第 6.1 节）：比两次运行。strict：每条信封的规范化 JSON 逐字节比（序号、时间、hash 都算）；
// normalized：用场景架子的规范化（tools/scenarios/normalize.ts，黄金文件用的同一份）和第一处差异（compare.ts），不另抄一份。
// 差别报第一处：序号和事件类型取 A 那一条（A 短了取 B 的），字段路径照 compare.ts 的写法。
// normalized 的目录替换：数据目录取它自己做 ${DATA}，同级的 ws/、tmp/ 做 ${WS}、${TMP}（场景架子的布局）；事件文件取文件所在目录下同名的三个。
import path from 'node:path';
import { parseArgs } from 'node:util';
import { canonicalJson, type EventEnvelope, type Seq } from '@product/protocol';
import { firstDiff } from '../scenarios/compare.js';
import { normalize, normalizedOrder } from '../scenarios/normalize.js';
import type { Parsed } from './args.js';
import { blobTextOf, type LoadedRun, type RunSource } from './sources.js';

export type DiffLevel = 'strict' | 'normalized';
export interface RunDiff { seq: Seq; type: string; path: string; left: string; right: string }
type Run = Extract<LoadedRun, { ok: true }>;

function strictLines(events: readonly EventEnvelope[]): string[] {
  return events.map((event) => {
    const text = canonicalJson(event);
    if (!text.ok) throw new Error(`第 ${String(event.seq)} 条写不成规范化 JSON`);
    return text.value;
  });
}

function dirsOf(source: RunSource): Record<'WS' | 'TMP' | 'DATA', string> {
  const base = path.dirname(path.resolve(source.path));
  if (source.kind === 'data_dir') return { WS: path.join(base, 'ws'), TMP: path.join(base, 'tmp'), DATA: path.resolve(source.path) };
  return { WS: path.join(base, 'ws'), TMP: path.join(base, 'tmp'), DATA: path.join(base, 'data') };
}

async function normalizedLines(run: Run): Promise<string[]> {
  return normalize({ events: run.events, dirs: dirsOf(run.source), blobText: blobTextOf(run.source) });
}

export async function diffRuns(a: Run, b: Run, level: DiffLevel): Promise<RunDiff | undefined> {
  const [left, right] = level === 'strict' ? [strictLines(a.events), strictLines(b.events)] : [await normalizedLines(a), await normalizedLines(b)];
  const found = firstDiff(left, right);
  if (found === undefined) return undefined;
  const [orderA, orderB] = level === 'strict' ? [a.events, b.events] : [normalizedOrder(a.events), normalizedOrder(b.events)];
  const event = orderA[found.line - 1] ?? orderB[found.line - 1];
  return { seq: event?.seq ?? 0, type: event?.type ?? '', path: found.path, left: found.left, right: found.right };
}

export interface DiffRunOptions { a: string; b: string; level: DiffLevel }

export function parseDiffRunArgs(argv: readonly string[]): Parsed<DiffRunOptions> {
  let parsed;
  try {
    parsed = parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: { level: { type: 'string' } } });
  } catch (error) {
    // 预期失败：node:util 对不认识的选项、缺值的选项抛 TypeError，转成参数错误。
    if (!(error instanceof TypeError)) throw error;
    return { ok: false, message: error.message };
  }
  const [a, b, ...extra] = parsed.positionals;
  if (a === undefined || b === undefined || extra.length > 0) return { ok: false, message: '要恰给两个来源：<A> <B>（数据目录或事件文件）' };
  const level = parsed.values.level ?? 'strict';
  if (level !== 'strict' && level !== 'normalized') return { ok: false, message: `--level 只能是 strict 或 normalized，收到 ${level}` };
  return { ok: true, value: { a, b, level } };
}
