// replay-check recompute (11) Section 6.1; 1-8 for 12: Usage projection The extrapolation (in thousands of years)createWorldProjection, without a separate set) from Article 1,
// --at-seq Push to that one. Output.protocol Regularization of the JSON...to record the end of the note N Little is wrong: I can't push N Don't take a short state.
// Restart only added back, so the records before and after restart are pushed to the same N It should be the same bytes (1-8 against it).
import { parseArgs } from 'node:util';
import { createWorldProjection } from '@product/projection';
import { canonicalJson, isPlainObject, type Checked, type EventEnvelope, type Seq } from '@product/protocol';
import type { Parsed } from './args.js';

export type Recomputed = { ok: true; headSeq: Seq; text: string } | { ok: false; message: string };

/** Option Fields Debited undefined (if failure.stage♪ I'm not doing it, same ♪derived.db I'm saving a snapshot.JSON.stringify;others are not written JSON The value is still misreported.*/
function withoutUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutUndefined);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, withoutUndefined(v)]));
}

/** Debit status to recompute output of text; running services view () It's written to be used to make it recompute The result is bytes.*/
export function stateText(state: unknown): Checked<string> {
  return canonicalJson(withoutUndefined(state));
}

export function recompute(events: readonly EventEnvelope[], opts: { atSeq?: Seq } = {}): Recomputed {
  const last = events.at(-1)?.seq ?? 0;
  const target = opts.atSeq ?? last;
  if (target > last) return { ok: false, message: `推不到第 ${String(target)} 条：记录末条是第 ${String(last)} 条` };
  const projection = createWorldProjection();
  let state = projection.initial();
  try {
    for (const event of events) {
      if (event.seq > target) break;
      state = projection.apply(state, event);
    }
  } catch (error) {
    // Expected failure: error in the calculation frame when serial numbers are duplicated or in an unsequencing manner, errors in recording, errors in reporting as a tool.
    if (!(error instanceof Error)) throw error;
    return { ok: false, message: error.message };
  }
  const text = stateText(state);
  if (!text.ok) return { ok: false, message: `推算出的状态写不成规范化 JSON：${text.issues.map((i) => `${i.path}：${i.message}`).join('；')}` };
  return { ok: true, headSeq: state.headSeq, text: text.value };
}

export interface RecomputeOptions { source: string; atSeq?: Seq; out?: string }

export function parseRecomputeArgs(argv: readonly string[]): Parsed<RecomputeOptions> {
  let parsed;
  try {
    parsed = parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: { 'at-seq': { type: 'string' }, out: { type: 'string' } } });
  } catch (error) {
    // Expected failure: node:util Unknown options, missing options TypeError, turn to the parameter error.
    if (!(error instanceof TypeError)) throw error;
    return { ok: false, message: error.message };
  }
  const { values, positionals } = parsed;
  const [source, ...extra] = positionals;
  if (source === undefined || extra.length > 0) return { ok: false, message: '来源要恰给一个：数据目录或事件文件' };
  const options: RecomputeOptions = { source };
  if (values['at-seq'] !== undefined) {
    const atSeq = Number(values['at-seq']);
    if (!Number.isSafeInteger(atSeq) || atSeq < 0) return { ok: false, message: `--at-seq 要是不小于 0 的整数，收到 ${values['at-seq']}` };
    options.atSeq = atSeq;
  }
  if (values.out !== undefined) options.out = values.out;
  return { ok: true, value: options };
}
