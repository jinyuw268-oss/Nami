// replay-check recompute（11 第 6.1 节；12 的 1-8）：用 projection 的推算（createWorldProjection，不另写一套）从第 1 条推起，
// --at-seq 推到那一条为止（0 是初始状态），输出 protocol 的规范化 JSON。记录末条比 N 小是出错：推不到 N，不拿较短的状态冒充。
// 重启只在后面追加，所以重启前后的记录推到同一个 N 应逐字节相同（1-8 比的就是它）。
import { parseArgs } from 'node:util';
import { createWorldProjection } from '@product/projection';
import { canonicalJson, isPlainObject, type Checked, type EventEnvelope, type Seq } from '@product/protocol';
import type { Parsed } from './args.js';

export type Recomputed = { ok: true; headSeq: Seq; text: string } | { ok: false; message: string };

/** 可选字段推算成 undefined（如 failure.stage）时当作没有，同 derived.db 存快照的 JSON.stringify；别的写不进 JSON 的值仍报错。 */
function withoutUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutUndefined);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, withoutUndefined(v)]));
}

/** 推算状态写成 recompute 输出的那种文字；运行中的服务的 view() 也用它写，才能和 recompute 的结果逐字节比。 */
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
    // 预期失败：序号重复或乱序时推算框架抛错，记录有问题，作为工具出错报出。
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
    // 预期失败：node:util 对不认识的选项、缺值的选项抛 TypeError，转成参数错误。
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
