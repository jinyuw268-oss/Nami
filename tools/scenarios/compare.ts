// 两份规范化序列的第一处差异（11 第 5.6 节：打印序号、字段路径、两边的值）。
import { json, parseJson } from '@product/protocol';
export interface FirstDiff { line: number; path: string; left: string; right: string }

function show(v: unknown): string {
  return v === undefined ? '（没有）' : JSON.stringify(v);
}

function fieldDiff(a: unknown, b: unknown, at: string): { path: string; left: string; right: string } | undefined {
  if (JSON.stringify(a) === JSON.stringify(b)) return undefined;
  const bothObjects = typeof a === 'object' && a !== null && typeof b === 'object' && b !== null && Array.isArray(a) === Array.isArray(b);
  if (!bothObjects) return { path: at === '' ? '（整条）' : at, left: show(a), right: show(b) };
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  for (const key of keys) {
    const found = fieldDiff(Reflect.get(a, key), Reflect.get(b, key), Array.isArray(a) ? `${at}[${key}]` : at === '' ? key : `${at}.${key}`);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** 行号从 1 起；一边短了，差异在多出的第一行。相同返回 undefined。 */
export function firstDiff(left: readonly string[], right: readonly string[]): FirstDiff | undefined {
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const l = left[i];
    const r = right[i];
    if (l === r) continue;
    if (l === undefined || r === undefined) return { line: i + 1, path: '（整条）', left: l ?? '（没有）', right: r ?? '（没有）' };
    const pl = parseJson(l, json());
    const pr = parseJson(r, json());
    const found = (pl.ok && pr.ok ? fieldDiff(pl.value, pr.value, '') : undefined) ?? { path: '（整条）', left: l, right: r };
    return { line: i + 1, ...found };
  }
  return undefined;
}

export function formatDiff(what: string, d: FirstDiff): string {
  return `${what} 第 ${String(d.line)} 条不同：${d.path}\n  左：${d.left}\n  右：${d.right}`;
}

export type GoldenVerdict = 'same' | 'request_digests_only' | 'events_changed';

/** model.call_started 里请求清单（input.manifest）和发送记录（input.wire）的摘要；改提示词、工具说明、上下文组成只动这两处。 */
function withoutRequestDigests(lineText: string): string {
  const parsed = parseJson(lineText, json());
  if (!parsed.ok || typeof parsed.value !== 'object' || parsed.value === null || Array.isArray(parsed.value)) return lineText;
  const e = parsed.value;
  const data = e['type'] === 'model.call_started' ? e['data'] : undefined;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return lineText;
  const input = data['input'];
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return lineText;
  const blank = (ref: unknown): unknown => (typeof ref === 'object' && ref !== null && !Array.isArray(ref) ? { ...ref, blob: '*' } : ref);
  return JSON.stringify({ ...e, data: { ...data, input: { ...input, manifest: blank(input['manifest']), wire: blank(input['wire']) } } });
}

/** 和黄金文件比：一样；只有请求清单和发送记录的摘要变了（改动的那条线可以自己重做）；事件序列或别的字段变了（先报架构师）。 */
export function classifyGolden(golden: readonly string[], now: readonly string[]): GoldenVerdict {
  if (firstDiff(golden, now) === undefined) return 'same';
  if (golden.length !== now.length) return 'events_changed';
  return golden.every((g, i) => withoutRequestDigests(g) === withoutRequestDigests(now[i] ?? '')) ? 'request_digests_only' : 'events_changed';
}
