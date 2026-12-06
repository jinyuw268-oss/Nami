// check:placeholders (11) Section 3.2, CR-22): packages/, tools/To-do tags in the to-do must be registered in tools/check/open-items.json;
// Registered entries that are not found are also problematic.id, file, match, reason, stage }: file Same, same line.match Even if it's registered.
import fs from 'node:fs';
import path from 'node:path';
import { isBinary, underAny } from './lib/files.js';
import { isRecord, parseJsonObject, type JsonDoc } from './lib/json.js';
import type { CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const RULE = 'CR-22';
export const OPEN_ITEMS = 'tools/check/open-items.json';
const SCOPE = ['packages/', 'tools/'];
// 11 The seven character classes in Section 3.2 are written in such a way that the document's own source text does not hit the rules.
const MARKERS: readonly RegExp[] = [/\bT[O]DO\b/g, /\bF[I]XME\b/g, /\bX[X]X\b/g, /\bH[A]CK\b/g, /not[ ]implemented/gi, /未[实]现/g, /占[位]/g];

interface Occurrence { file: string; line: number; col: number; token: string; text: string }
interface Item { id: string; file: string; match: string; at: { line: number; col: number } }

function scan(file: string, text: string): Occurrence[] {
  const found: Occurrence[] = [];
  text.split('\n').forEach((line, i) => {
    for (const marker of MARKERS) {
      for (const match of line.matchAll(marker)) found.push({ file, line: i + 1, col: match.index + 1, token: match[0], text: line });
    }
  });
  return found;
}

function finding(file: string, at: { line: number; col: number }, message: string, hint: string, related?: string[]): RawFinding {
  return related === undefined ? { rule: RULE, file, ...at, message, hint } : { rule: RULE, file, ...at, message, hint, related };
}

function loadItems(doc: JsonDoc): { items: Item[]; problems: RawFinding[] } {
  const list = doc.value['items'];
  const items: Item[] = [];
  const problems: RawFinding[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(list)) return { items, problems: [finding(OPEN_ITEMS, { line: 1, col: 1 }, 'open-items.json 要有 items 数组', '写成 { "items": [] }')] };
  list.forEach((item: unknown, i) => {
    const at = doc.positionOf(['items', i, 'id']);
    const text = (key: string): string => (isRecord(item) && typeof item[key] === 'string' ? String(item[key]) : '');
    const stage = isRecord(item) ? item['stage'] : undefined;
    const missing = ['id', 'file', 'match', 'reason'].filter((key) => text(key) === '');
    if (!(typeof stage === 'number' && Number.isInteger(stage) && stage >= 1)) missing.push('stage');
    const id = text('id');
    if (missing.length > 0) {
      problems.push(finding(OPEN_ITEMS, at, `第 ${i + 1} 条（${id || '没有编号'}）缺字段或取值不对：${missing.join('、')}`, '补全编号、位置（file 与 match）、原因、预计阶段（正整数）'));
    } else if (seen.has(id)) {
      problems.push(finding(OPEN_ITEMS, at, `编号 ${id} 重复`, '换一个编号，建议写成 <工作包编号>-<序号>'));
    } else {
      seen.add(id);
      items.push({ id, file: text('file'), match: text('match'), at });
    }
  });
  return { items, problems };
}

export const check: CheckDefinition = {
  name: 'placeholders',
  rules: [RULE],
  run(ctx) {
    const occurrences: Occurrence[] = [];
    for (const file of ctx.allFiles()) {
      if (!underAny(file, SCOPE) || file === OPEN_ITEMS) continue;
      const bytes = fs.readFileSync(path.join(ctx.root, file));
      if (!isBinary(file, bytes)) occurrences.push(...scan(file, new TextDecoder().decode(bytes)));
    }
    let items: Item[] = [];
    const found: RawFinding[] = [];
    if (fs.existsSync(path.join(ctx.root, OPEN_ITEMS))) {
      const parsed = parseJsonObject(OPEN_ITEMS, ctx.readText(OPEN_ITEMS));
      if (parsed.ok) {
        const loaded = loadItems(parsed.doc);
        items = loaded.items;
        found.push(...loaded.problems);
      } else {
        found.push(finding(OPEN_ITEMS, parsed, `open-items.json 不是合法的 JSON 对象：${parsed.message}`, '改成合法的 JSON'));
      }
    }
    const used = new Set<Item>();
    for (const occ of occurrences) {
      const item = items.find((candidate) => candidate.file === occ.file && occ.text.includes(candidate.match));
      if (item !== undefined) used.add(item);
      else found.push(finding(occ.file, occ, `有未登记的待办标记“${occ.token}”`, `做完它，或在 ${OPEN_ITEMS} 登记编号、位置、原因、预计阶段`));
    }
    for (const item of items.filter((candidate) => !used.has(candidate))) {
      found.push(finding(OPEN_ITEMS, item.at, `条目 ${item.id} 已找不到对应的标记（${item.file}“${item.match}”）`, '标记已经做完就删掉这一条', [item.file]));
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
