// Outside.JSON Text is only parsed here (CR-03: JSON.parse Only in the presence of a man.protocol in the),After the parse, press schema Check, check, check.
import { childPath, isPlainObject, type Checked, type Schema, type SchemaIssue } from './schema.js';

// JSON.parse"Put__proto__" as a normal key; such objects are then made Object.assign One group of mergers changes the prototype, so they don't take it.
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

/** It's not legal.JSON- Yeah.__proto__Key, not fit schema, returns as a problem without error; does not repeat the original (may contain the key) in the question.*/
export function parseJson<T>(text: string, schema: Schema<T>): Checked<T> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    // Expected failure: text not legal JSON..only SyntaxError And all the other mistakes are thrown out.
    if (!(error instanceof SyntaxError)) throw error;
    return { ok: false, issues: [{ path: '', message: '不是合法的 JSON' }] };
  }
  const issues: SchemaIssue[] = [];
  protoKeys(parsed, '', issues);
  return issues.length > 0 ? { ok: false, issues } : schema.check(parsed);
}
