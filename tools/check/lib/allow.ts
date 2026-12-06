// 豁免清单 tools/check/allow/<名>.json（11 第 3.1 节）：{ "entries": [{ file, match, reason, ref, approvedBy, approvedAt }] }。
// approvedBy 是 "user"（用户逐条点名）或 "architect"；architect 的 ref 里要有台账或裁决编号，让人查得到依据。
// 个别检查可以用 allowPolicy.approvers 收紧。
// allowPolicy.rules 限定只放行哪些规则（其余规则就算 match 对上了也照报）；allowPolicy.kindOf 限定一条只放行一种用法；allowPolicy.anchorOf 让 match 必须落在问题自己的文字里，不会因为同一行里别的问题而对上。
// 问题所在的文件等于 file、那一行含 match，就放行；条目不再放行任何问题时，条目本身算问题（豁免只增不减就是漏洞）。
// 加条目、放宽都要架构师同意（11 第 2.3 节第 10 项）。
import fs from 'node:fs';
import path from 'node:path';
import { isRecord, readJsonFile } from './json.js';
import type { AllowPolicy, AllowUse, Finding } from './report.js';

// 台账编号：一到两个大写字母、短横、数字，前后不连着别的字母数字。
export const LEDGER_ID = /(?<![A-Za-z0-9])[A-Z]{1,2}-\d+(?![A-Za-z0-9])/;

interface AllowEntry { file: string; match: string; reason: string; ref: string; at: { line: number; col: number } }

export function allowFile(check: string): string {
  return `tools/check/allow/${check}.json`;
}

function loadEntries(root: string, check: string, rule: string, approvers: readonly string[]): { entries: AllowEntry[]; problems: Finding[] } {
  const file = allowFile(check);
  if (!fs.existsSync(path.join(root, file))) return { entries: [], problems: [] };
  const doc = readJsonFile(root, file);
  const list = doc.value['entries'];
  const entries: AllowEntry[] = [];
  const problems: Finding[] = [];
  (Array.isArray(list) ? list : []).forEach((item: unknown, i) => {
    const at = doc.positionOf(['entries', i, 'file']);
    const text = (key: string): string => (isRecord(item) && typeof item[key] === 'string' ? String(item[key]) : '');
    const missing = ['file', 'match', 'reason', 'ref', 'approvedAt'].filter((key) => text(key) === '');
    const by = text('approvedBy');
    if (missing.length > 0 || !approvers.includes(by)) {
      problems.push({ rule, file, ...at, message: `豁免条目缺字段或批准人不对：${missing.join('、') || 'approvedBy'}`, hint: `补全条目；approvedBy 只能是 ${approvers.map((who) => `"${who}"`).join(' 或 ')}` });
      return;
    }
    if (by === 'architect' && !LEDGER_ID.test(text('ref'))) {
      problems.push({ rule, file, ...at, message: '架构师批准的豁免条目，ref 里要写依据的台账或裁决编号（如 C-96、Z-216）', hint: 'ref 写成“台账 C-96；P1-16”或“裁决 Z-216”这样，让人能查到依据' });
      return;
    }
    entries.push({ file: text('file'), match: text('match'), reason: text('reason'), ref: text('ref'), at });
  });
  return { entries, problems };
}

export function applyAllowList(
  root: string, check: string, rule: string, findings: readonly Finding[],
  readText: (file: string) => string, reportUnused: boolean, policy?: AllowPolicy,
): { findings: Finding[]; used: AllowUse[] } {
  const { entries, problems } = loadEntries(root, check, rule, policy?.approvers ?? ['user', 'architect']);
  const usedEntries = new Set<AllowEntry>();
  const used: AllowUse[] = [];
  const kept: Finding[] = [];
  const allowedRule = (finding: Finding): boolean => policy?.rules === undefined || policy.rules.includes(finding.rule);
  const matchOf = (finding: Finding): AllowEntry | undefined => {
    if (!allowedRule(finding)) return undefined;
    const lineText = readText(finding.file).split('\n')[finding.line - 1] ?? '';
    const anchor = policy?.anchorOf?.(finding);
    return entries.find((e) => e.file === finding.file && lineText.includes(e.match) && (anchor === undefined || anchor.includes(e.match)));
  };
  // 一条只放行一种用法：它对上的问题分属不同用法，这条就不放行，并且算问题。
  const mixed = new Set<AllowEntry>();
  if (policy?.kindOf !== undefined) {
    const kinds = new Map<AllowEntry, Set<string>>();
    for (const finding of findings) {
      const entry = matchOf(finding);
      if (entry !== undefined) kinds.set(entry, (kinds.get(entry) ?? new Set<string>()).add(policy.kindOf(finding)));
    }
    for (const [entry, set] of kinds) if (set.size > 1) mixed.add(entry);
  }
  for (const entry of mixed) {
    problems.push({ rule, file: allowFile(check), ...entry.at, message: `豁免条目“${entry.match}”放行了不止一种用法：${entry.file}`, hint: '一条只放行一个文件里的一种用法；一行里有两类就拆成两条，片段写得更短（11 第 3.2 节“check:tests 的豁免”）' });
  }
  for (const finding of findings) {
    const entry = matchOf(finding);
    if (entry === undefined || mixed.has(entry)) {
      kept.push(finding);
      continue;
    }
    usedEntries.add(entry);
    used.push({ file: finding.file, entry: entry.match, reason: entry.reason, ref: entry.ref });
  }
  const unused = reportUnused ? entries.filter((e) => !usedEntries.has(e) && !mixed.has(e)) : [];
  for (const entry of unused) {
    kept.push({ rule, file: allowFile(check), ...entry.at, message: `豁免条目已不放行任何问题：${entry.file}“${entry.match}”`, hint: '删掉这一条（改豁免清单要架构师同意，裁决 Z-216；11 第 2.3 节第 10 项）' });
  }
  return { findings: [...kept, ...problems], used };
}
