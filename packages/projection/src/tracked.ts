// 带依据的状态字段（01 第 7.2、7.4 节）：推算规则给 Tracked 字段赋新值时，只用 track() 构造，同时给出依据。
import type { EpochMs, Seq } from '@product/protocol';

/** since：进入这个值的那条事件的时间；basis：依据的事件，至少包含进入这个值的那一条（01 第 7.2 节）。 */
export interface Tracked<T> { value: T; since: EpochMs; basis: Seq[] }

/** 另外的依据：一个序号、一条事件，或别的 Tracked 字段（取它的全部依据，组合状态的依据是各部分的并集）。 */
export type BasisSource = Seq | { readonly seq: Seq } | { readonly basis: readonly Seq[] };

export function track<T>(value: T, event: { readonly seq: Seq; readonly ts: EpochMs }, ...more: readonly BasisSource[]): Tracked<T> {
  const basis = new Set<Seq>([event.seq]);
  for (const source of more) {
    if (typeof source === 'number') basis.add(source);
    else if ('basis' in source) for (const seq of source.basis) basis.add(seq);
    else basis.add(source.seq);
  }
  return { value, since: event.ts, basis: [...basis].sort((a, b) => a - b) };
}

const TRACKED_KEYS = ['basis', 'since', 'value'];

/** 按形状认 Tracked：普通对象，恰好 value、since、basis 三个键，since 是数，basis 是数的数组。 */
export function isTracked(value: unknown): value is Tracked<unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value).sort();
  if (keys.length !== TRACKED_KEYS.length || keys.some((key, i) => key !== TRACKED_KEYS[i])) return false;
  if (!('since' in value) || !('basis' in value)) return false;
  const { since, basis } = value;
  return typeof since === 'number' && Array.isArray(basis) && basis.every((seq: unknown) => typeof seq === 'number');
}
