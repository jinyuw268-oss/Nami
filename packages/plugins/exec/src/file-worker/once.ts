// This time call the approved path. Compact field onceWritable / onceReadable By E Add ExecBoundary Go, go, go!
// Read this by field: these two are not here before they are added, and they can be used with the name on the top, without changing the side.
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

/** This time, the multiple-trip, readable paths... fields are not here, or not path rules, so let's just say no.*/
export function oncePaths(boundary: ExecBoundary): { writable: PathRule[]; readable: PathRule[] } {
  const found = new Map<string, unknown>();
  for (const [key, value] of Object.entries(boundary)) found.set(key, value);
  return { writable: rulesOf(found.get('onceWritable')), readable: rulesOf(found.get('onceReadable')) };
}
