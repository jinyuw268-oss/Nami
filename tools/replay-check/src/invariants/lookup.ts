// I-04, I-05, I-07 to I-11 Common: Offline inspection does not assume data conformity.I-02 (c) The type is not the same as the field name;
// The extrapolation type check is carried out by serial number, and the serial number is not incremental.I-01 It's not a matter of...I-xx, not to be seen as a nonvariant when found by pressing a directory.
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

/** Recording starts with Article 1: none is seen; parts of the export are not certain.*/
export function fromFirst(record: VerifyRecord): boolean {
  return (record.events[0]?.seq ?? 1) === 1;
}

export function bySeq(record: VerifyRecord): Map<Seq, EventEnvelope> {
  return new Map(record.events.map((event) => [event.seq, event]));
}

/** I'll give you two back and forth, one by one.visit The #DataCodeDameAppendix is a very different way of saying that the data is not in the catalogue, but it is a very different way to say that the data is not in the catalogue.I-02 I'll call the caller.*/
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
      // Expected failure: bad record allows extrapolation rules to read missing fields... to be reported as a violation of this rule, not to allow the whole verify When the tool exits by error.
      if (!(error instanceof Error)) throw error;
      return { applied, failed: { seq: event.seq, message: `推算到第 ${event.seq} 条（${event.type}）出错，后面没有查：${error.message}` } };
    }
    visit(event, state, next);
    state = next;
    applied += 1;
  }
  return { applied };
}

/** policy.decided The type of merger and the type of action (05, section 4.2, step 3: the result of the merger is only the one that is the strongest, and the action is also to be seen).*/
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
