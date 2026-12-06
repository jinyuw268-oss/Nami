// I-04、I-05、I-07 至 I-11 共用：离线检查不假定数据合格（那是 I-02 的事），按字段名取，类型不对就当没有；
// 推算类的检查按序号逐条推，序号不递增的跳过（那是 I-01 的事）。不叫 I-xx，按目录发现时不会被当成一条不变量。
import type { Projected, Projection } from '@product/projection';
import { isPlainObject, type EventEnvelope, type Seq } from '@product/protocol';
import type { VerifyRecord } from '../../record.js';

export function field(event: EventEnvelope, key: string): unknown {
  return isPlainObject(event.data) ? event.data[key] : undefined;
}

export function text(event: EventEnvelope, key: string): string | undefined {
  const value = field(event, key);
  return typeof value === 'string' ? value : undefined;
}

export function seqField(event: EventEnvelope, key: string): Seq | undefined {
  const value = field(event, key);
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
}

/** 记录从第 1 条起：没看到的就是没有；部分导出里前面看不到的不能断定。 */
export function fromFirst(record: VerifyRecord): boolean {
  return (record.events[0]?.seq ?? 1) === 1;
}

export function bySeq(record: VerifyRecord): Map<Seq, EventEnvelope> {
  return new Map(record.events.map((event) => [event.seq, event]));
}

/** 逐条推算，把每条前后两份状态交给 visit；返回推了几条。推算规则抛错（多是数据不合目录，I-02 会报）时停在那一条，交给调用方报出。 */
export function replay<S>(
  projection: Projection<S>, record: VerifyRecord, visit: (event: EventEnvelope, before: Projected<S>, after: Projected<S>) => void,
): { applied: number; failed?: { seq: Seq; message: string } } {
  let state = projection.initial();
  let applied = 0;
  for (const event of record.events) {
    if (event.seq <= state.headSeq) continue;
    let next: Projected<S>;
    try {
      next = projection.apply(state, event);
    } catch (error) {
      // 预期失败：坏记录让推算规则读到缺的字段。报成这一条的违规，不让整个 verify 当工具出错退出。
      if (!(error instanceof Error)) throw error;
      return { applied, failed: { seq: event.seq, message: `推算到第 ${event.seq} 条（${event.type}）出错，后面没有查：${error.message}` } };
    }
    visit(event, state, next);
    state = next;
    applied += 1;
  }
  return { applied };
}

/** policy.decided 的合并类别和各动作的类别（05 第 4.2 节第 3 步：合并结果只记最严的那个，动作里的也要看）。 */
export function categoriesOf(event: EventEnvelope): string[] {
  const found = new Set<string>();
  const top = text(event, 'category');
  if (top !== undefined) found.add(top);
  const actions = field(event, 'actions');
  if (Array.isArray(actions)) {
    for (const action of actions as readonly unknown[]) {
      if (typeof action === 'object' && action !== null && 'category' in action && typeof action.category === 'string') found.add(action.category);
    }
  }
  return [...found].sort();
}
