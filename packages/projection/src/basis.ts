// 开发和测试时的依据检查（01 第 7.4 节最后一条，不变量 I-04）：推算器每处理一条事件，值变了的 Tracked 字段，依据里必须有这条事件。
// 只比较 Tracked 的值，不往值里找；没变的子树是同一个引用，直接跳过。
import { childPath, isPlainObject, type Seq } from '@product/protocol';
import { isTracked } from './tracked.js';

/** 前后两份状态里，新出现或值变了、依据里却没有第 seq 条的 Tracked 字段的路径；没有就是空数组。 */
export function basisViolations(before: unknown, after: unknown, seq: Seq): string[] {
  const found: string[] = [];
  walk(before, after, seq, '', found);
  return found;
}

function walk(before: unknown, after: unknown, seq: Seq, at: string, found: string[]): void {
  if (before === after) return;
  if (isTracked(after)) {
    const changed = !isTracked(before) || !sameValue(before.value, after.value);
    if (changed && !after.basis.includes(seq)) found.push(at);
    return;
  }
  if (Array.isArray(after)) {
    const items: readonly unknown[] = after;
    const previous: readonly unknown[] = Array.isArray(before) ? before : [];
    items.forEach((item, i) => walk(previous[i], item, seq, childPath(at, i), found));
    return;
  }
  if (!isPlainObject(after)) return;
  const previous = isPlainObject(before) ? before : {};
  for (const key of Object.keys(after).sort()) walk(previous[key], after[key], seq, childPath(at, key), found);
}

/** 结构相等：普通对象（键的集合相同，与顺序无关）、数组（按顺序）、原始值；NaN 等于 NaN。 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b || (Number.isNaN(a) && Number.isNaN(b))) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    const left: readonly unknown[] = a;
    const right: readonly unknown[] = b;
    return left.length === right.length && left.every((item, i) => sameValue(item, right[i]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a).sort();
  const others = Object.keys(b).sort();
  return keys.length === others.length && keys.every((key, i) => key === others[i] && sameValue(a[key], b[key]));
}

/** 冻住普通对象和数组的每一层，推算规则原地修改上一份状态时立刻抛错。已冻结的不再进去：经这里冻结的子树本来就整棵冻住了。 */
export function deepFreeze<T>(value: T): T {
  if (Object.isFrozen(value)) return value;
  if (isPlainObject(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value).sort()) deepFreeze(value[key]);
  } else if (Array.isArray(value)) {
    Object.freeze(value);
    const items: readonly unknown[] = value;
    for (const item of items) deepFreeze(item);
  }
  return value;
}
