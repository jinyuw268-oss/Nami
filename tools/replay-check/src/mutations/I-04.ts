// I-04 Checking out the rules of the calculations: the rules are only through.track ( ) Value, the record can't be changed. "Values don't change.
// So it's not bad record.mutations"The rules of the world are not the rules of the world."fromSeq We'll erase this from the evidence.
import { createWorldProjection, isTracked, type Projected, type Projection, type WorldState } from '@product/projection';
import { isPlainObject, type Seq } from '@product/protocol';
import type { Mutation } from '../../mutate.js';

export const mutations: readonly Mutation[] = [];

function forget(value: unknown, seq: Seq): unknown {
  if (isTracked(value)) return value.basis.includes(seq) ? { ...value, basis: value.basis.filter((s) => s !== seq) } : value;
  if (Array.isArray(value)) {
    const items: readonly unknown[] = value;
    const next = items.map((item) => forget(item, seq));
    return next.every((item, i) => item === items[i]) ? value : next;
  }
  if (!isPlainObject(value)) return value;
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    next[key] = forget(value[key], seq);
    if (next[key] !== value[key]) changed = true;
  }
  return changed ? next : value;
}

export function forgetfulWorldProjection(fromSeq: Seq): () => Projection<WorldState> {
  return () => {
    const real = createWorldProjection();
    return {
      projectionVersion: real.projectionVersion,
      initial: () => real.initial(),
      apply(state, event) {
        const next = real.apply(state, event);
        return event.seq < fromSeq ? next : (forget(next, event.seq) as Projected<WorldState>);
      },
    };
  };
}
