// replay-check diff-run (11) Section 6.1: Two times as opposed to the operation.strict: regularization of each envelope JSON Bytes (serial number, time, hash The whole thing;
// normalized: Normalize with scenery racks (tools/scenarios/normalize.ts, same gold file) and one difference (compare.ts No other copy.
// First place for the difference: serial number and type of event taken A That one.A Short cut.B, field path compare.ts The way it's written.
// normalized. Directory replacement: The data directory takes it to do it yourself. ${DATA♪ Same class ♪ws/, tmp/Do $ {WS},${TMP (Scene shelf layout); event file takes three names in the same directory as the file.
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
    // Expected failure: node:util Unknown options, missing options TypeError, turn to the parameter error.
    if (!(error instanceof TypeError)) throw error;
    return { ok: false, message: error.message };
  }
  const [a, b, ...extra] = parsed.positionals;
  if (a === undefined || b === undefined || extra.length > 0) return { ok: false, message: '要恰给两个来源：<A> <B>（数据目录或事件文件）' };
  const level = parsed.values.level ?? 'strict';
  if (level !== 'strict' && level !== 'normalized') return { ok: false, message: `--level 只能是 strict 或 normalized，收到 ${level}` };
  return { ok: true, value: { a, b, level } };
}
