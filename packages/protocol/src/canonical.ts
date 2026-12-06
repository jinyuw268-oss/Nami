// 规范化 JSON（01 第 6.3 节“哈希链的算法”）：做法同 RFC 8785（JCS）。对象的键按 UTF-16 码元升序（JavaScript 默认的 sort）
// 不留空白；字符串的转义和数字的写法同 JSON.stringify（数字取最短往返写法，-0 写成 0）；数组保持原顺序；字符串不做 Unicode 规范化。
// 哈希链（journal）、02 的 assemblyHash、04 的 argsHash 都用这一份；实现取自 B 线 journal 的 chain.ts（a447be9）。
// 不算摘要：protocol 不引用 node:crypto，各用方对返回的文本取 UTF-8 字节自己算 SHA-256。
import { childPath, isPlainObject, type Checked, type SchemaIssue } from './schema.js';

/** NaN、Infinity、undefined、bigint、函数、非普通对象写不进 JSON：作为问题返回（带路径），不抛错。 */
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
