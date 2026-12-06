// Normative JSON Section 6.3 "Hashi chain algorithm": same approach RFC 8785(JCS). The object's key is pressed UTF-16 Code scale up (in thousands of years)JavaScript Default sort)
// no blanks;relationship of strings and synonym of numbers JSON.stringify (numbers take short rounding, -0 written to 0); arrays keep the order; string is not done Unicode Normative.
// Hash chain (Hash chain)journal Photo by Flickr user @Daves.com assemblyHash 04 argsHash This is the one you're using; it's from B Line journal It's...chain.ts (a447be9).
// Not summary: protocol Do Not Reference node:crypto, the user takes the text of the return UTF-8 Byte counts.SHA-256.
import { childPath, isPlainObject, type Checked, type SchemaIssue } from './schema.js';

/** NaN, Infinity, undefined, bigint function, non-ordinary object not written JSON: return as a problem (with path), without error.*/
export function canonicalJson(value: unknown): Checked<string> {
  const issues: SchemaIssue[] = [];
  const text = write(value, '', issues);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: text };
}

function write(value: unknown, at: string, issues: SchemaIssue[]): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return JSON.stringify(value);
    issues.push({ path: at, message: '不是有限数' });
    return '';
  }
  if (Array.isArray(value)) return `[${value.map((item: unknown, i) => write(item, childPath(at, i), issues)).join(',')}]`;
  if (isPlainObject(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${write(value[key], childPath(at, key), issues)}`).join(',')}}`;
  }
  issues.push({ path: at, message: `不能写进 JSON 的值（${value === undefined ? 'undefined' : typeof value}）` });
  return '';
}
