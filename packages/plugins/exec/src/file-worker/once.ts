// 这一次调用获批的路径。契约字段 onceWritable / onceReadable 由 E 加在 ExecBoundary 上
// 这边按字段名读：还没加的时候这两项就是没有，加了以后名字对上就能用，不用再改执行这一侧。
import type { ExecBoundary, PathRule } from '@product/contracts';

function rulesOf(value: unknown): PathRule[] {
  if (!Array.isArray(value)) return [];
  const rules: PathRule[] = [];
  for (const item of value) {
    if (typeof item !== 'object' || item === null || !('path' in item) || !('subtree' in item)) continue;
    if (typeof item.path !== 'string' || item.path === '' || typeof item.subtree !== 'boolean') continue;
    rules.push({ path: item.path, subtree: item.subtree });
  }
  return rules;
}

/** 边界上这一次调用多出来的可写、可读路径。字段不在、或不是路径规则，就当没有。 */
export function oncePaths(boundary: ExecBoundary): { writable: PathRule[]; readable: PathRule[] } {
  const found = new Map<string, unknown>();
  for (const [key, value] of Object.entries(boundary)) found.set(key, value);
  return { writable: rulesOf(found.get('onceWritable')), readable: rulesOf(found.get('onceReadable')) };
}
