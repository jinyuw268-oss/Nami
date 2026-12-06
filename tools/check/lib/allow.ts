// List of exemptions tools/check/allow/- Your name.json (11) Section 3.1: {"entries": [{ file, match, reason, ref, approvedBy, approvedAt }] }.
// approvedBy Yes "user" (User by article) or "architect"; architect It's...ref There's a bill or a ruling number in there that'll make it look like it's been found.
// Individual checks are available.allowPolicy.approvers Tighten up.
// allowPolicy.rules Limiting only rules to which rules are to be released (the rest of the rules are to be considered).match The government is not going to let the government get the money.allowPolicy.kindOf (a) Limiting one article to one usage; allowPolicy.anchorOf Jean.match It has to be in the language of the problem, not in the same line of issues.
// The file that's the problem is equal to file That line.match, release; the entry itself is a problem (exemptions are loopholes).
// Add the entry and relax with the consent of the architect (11 Section 2.3 item 10).
import fs from 'node:fs';
import path from 'node:path';
import { isRecord, readJsonFile } from './json.js';
import type { AllowPolicy, AllowUse, Finding } from './report.js';

// Account number: one or two capital letters, short and long, numbers, and no other letters.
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
  // One is to let go of the use: it is to use different ways of the problem, and it is not to let go, and it is to be considered a problem.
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
