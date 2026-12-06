// 外部来的 JSON 文本只经这里解析（CR-03：JSON.parse 只许出现在 protocol 的解析函数里），解析完再按 schema 校验，合格才交出去。
import { childPath, isPlainObject, type Checked, type Schema, type SchemaIssue } from './schema.js';

// JSON.parse 把 "__proto__" 当成普通的键；这样的对象再被 Object.assign 一类合并时会改掉原型，所以一律不收。
function protoKeys(value: unknown, at: string, issues: SchemaIssue[]): void {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) protoKeys(value[i], childPath(at, i), issues);
  } else if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      const path = childPath(at, key);
      if (key === '__proto__') issues.push({ path, message: '不允许 __proto__ 键' });
      else protoKeys(item, path, issues);
    }
  }
}

/** 不是合法的 JSON、带 __proto__ 键、不合 schema，都作为问题返回，不抛错；问题里不复述原文（原文可能含密钥）。 */
export function parseJson<T>(text: string, schema: Schema<T>): Checked<T> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    // 预期失败：文本不是合法的 JSON。只收 SyntaxError，别的错误照常抛出。
    if (!(error instanceof SyntaxError)) throw error;
    return { ok: false, issues: [{ path: '', message: '不是合法的 JSON' }] };
  }
  const issues: SchemaIssue[] = [];
  protoKeys(parsed, '', issues);
  return issues.length > 0 ? { ok: false, issues } : schema.check(parsed);
}
