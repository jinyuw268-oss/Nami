// I-04 查的是推算规则：规则只经 track() 赋值，记录怎么改都造不出“值变了、依据里没有这条”。
// 所以这里不造坏记录（mutations 为空），改造坏规则：真的世界推算规则，从第 fromSeq 条起把这条事件从依据里抹掉。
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
