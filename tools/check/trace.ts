// check:trace (11) Section 3.2 trace One line.CR-18; verify Step 6: tools/check/trace-ids.json Each number registered in the Zhui, last test report
// (out/reports/test-Run-in.ndjson) At least once in the test name; the labels in the test name must be registered.
// A further one-way check: the acceptance entry in section 10 (in the first line of the entry)N-M Section 11 of the ST Numbering, if any, in the document, must be in the register (reversely, not checked:
// Document Pass A6 Main lines will be later than registration; the way to resolve them will be found lib/doc-ids.ts; documents cannot be found or a number can not be deciphered.
// Architect: The work packages for each number are not consolidated (state is not)merged) the number of the person is missing and not reported. The label of the number only recognizes the groups in row 11:
// I-xx, E-xx, CR-xx, ST-N.M,Receivable Entry N-M;[V-06-6[06-3.4] Such accounts, chapter citation not numbered.
import fs from 'node:fs';
import path from 'node:path';
import { json, parseJson } from '@product/protocol';
import { proposalAcceptanceIds, securityTestIds, type DocId } from './lib/doc-ids.js';
import { isRecord, readJsonFile } from './lib/json.js';
import type { CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const RULE = 'CR-18';
export const TRACE_IDS = 'tools/check/trace-ids.json';
const REPORTS = 'out/reports';
const TEST_REPORT = /^test-[\w-]+\.ndjson$/;
const ID = /^(?:I-\d{2}|E-\d{2}|CR-\d{2}|ST-\d+\.\d+|\d{1,2}-\d{1,2})$/;
const TAG = /\[([^\]\s]+)\]/g;
const STATUSES = new Set(['merged', 'pending']);

interface Owner { wp: string; at: { line: number; col: number } }
interface Registry { owner: Map<string, Owner>; merged: Set<string>; problems: RawFinding[] }

function finding(file: string, at: { line: number; col: number }, message: string, hint: string): RawFinding {
  return { rule: RULE, file, ...at, message, hint };
}

function loadRegistry(root: string): Registry {
  const doc = readJsonFile(root, TRACE_IDS);
  const owner = new Map<string, Owner>();
  const merged = new Set<string>();
  const problems: RawFinding[] = [];
  const workPackages = doc.value['workPackages'];
  const ids = doc.value['ids'];
  if (!isRecord(workPackages) || !isRecord(ids)) {
    return { owner, merged, problems: [finding(TRACE_IDS, { line: 1, col: 1 }, 'trace-ids.json 要有 workPackages 和 ids 两个对象', '写成 { "workPackages": { "P1-11": "pending" }, "ids": { "P1-11": ["I-01"] } }')] };
  }
  for (const [wp, status] of Object.entries(workPackages)) {
    if (typeof status === 'string' && STATUSES.has(status)) {
      if (status === 'merged') merged.add(wp);
    } else {
      problems.push(finding(TRACE_IDS, doc.positionOf(['workPackages', wp]), `工作包 ${wp} 的状态 ${String(status)} 不认识：只有 merged、pending`, '工作包整个并进 main 后改成 merged'));
    }
  }
  for (const [wp, list] of Object.entries(ids)) {
    if (!(wp in workPackages)) problems.push(finding(TRACE_IDS, doc.positionOf(['ids', wp]), `ids 里的工作包 ${wp} 没在 workPackages 里列状态`, '在 workPackages 里加上它，没合并写 pending'));
    (Array.isArray(list) ? list : []).forEach((id: unknown, i) => {
      const at = doc.positionOf(['ids', wp, i]);
      if (typeof id !== 'string' || !ID.test(id)) {
        problems.push(finding(TRACE_IDS, at, `${String(id)} 不像编号：只认 I-xx、E-xx、CR-xx、ST-N.M、N-M`, '改成文档里的编号'));
        return;
      }
      const first = owner.get(id);
      if (first !== undefined) problems.push(finding(TRACE_IDS, at, `${id} 重复登记（已在 ${first.wp}）`, '一个编号只归一个工作包'));
      else owner.set(id, { wp, at });
    });
  }
  return { owner, merged, problems };
}

function latestTestReport(root: string): string {
  const dir = path.join(root, REPORTS);
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => TEST_REPORT.test(name)).sort() : [];
  const last = names.at(-1);
  if (last === undefined) throw new Error(`${REPORTS} 里没有 test-*.ndjson：先跑 npm run verify（第 4 步写测试报告）`);
  return path.join(dir, last);
}

/** dist The test files in it are re-sourced; the path in the report is not matched.*/
function sourceOf(root: string, compiled: string): string {
  const source = compiled.replace('/dist/test/', '/test/').replace(/\.js$/, '.ts');
  if (fs.existsSync(path.join(root, source))) return source;
  const tsx = `${source}x`;
  return fs.existsSync(path.join(root, tsx)) ? tsx : compiled;
}

const PROPOSAL_DOC = 'docs/01-立项文档.md';
const SECURITY_DOC = 'docs/02-dev-docs/10-安全设计.md';

interface DocSource { file: string; what: string; parse: (text: string) => DocId[] }
const DOC_SOURCES: readonly DocSource[] = [
  { file: PROPOSAL_DOC, what: '验收编号', parse: proposalAcceptanceIds },
  { file: SECURITY_DOC, what: 'ST 编号', parse: securityTestIds },
];

function stageOf(id: string): string {
  const st = /^ST-(\d+)\./.exec(id);
  return st !== null ? (st[1] ?? '') : (id.split('-')[0] ?? '');
}

function docFindings(root: string, registry: Registry): RawFinding[] {
  const found: RawFinding[] = [];
  for (const source of DOC_SOURCES) {
    const full = path.join(root, source.file);
    if (!fs.existsSync(full)) {
      found.push(finding(source.file, { line: 1, col: 1 }, `找不到 ${source.file}：check:trace 要从它取「${source.what}」`, '文档改名或挪位置了就同步改 tools/check/trace.ts 里的路径'));
      continue;
    }
    const ids = source.parse(fs.readFileSync(full, 'utf8'));
    if (ids.length === 0) {
      found.push(finding(source.file, { line: 1, col: 1 }, `${source.file} 里没解析出任何「${source.what}」：文档的写法变了？`, '解析规则见 tools/check/lib/doc-ids.ts 开头的注释'));
      continue;
    }
    for (const { id, line } of ids) {
      if (registry.owner.has(id)) continue;
      found.push(finding(source.file, { line, col: 1 }, `文档里的验收编号 ${id} 没登记在 trace-ids.json：文档里有的编号登记里必须有`, `登记到 ${TRACE_IDS} 所属工作包下；还没分到工作包的挂在“阶段 ${stageOf(id)}”名下，状态 pending`));
    }
  }
  return found;
}

interface Tagged { id: string; file: string; line: number; col: number }

function readTags(root: string, report: string): Tagged[] {
  const tags: Tagged[] = [];
  fs.readFileSync(report, 'utf8').split('\n').forEach((text) => {
    if (text.trim() === '') return;
    const parsed = parseJson(text, json());
    const event = parsed.ok ? parsed.value : undefined;
    if (!isRecord(event) || (event['event'] !== 'pass' && event['event'] !== 'fail') || typeof event['name'] !== 'string') return;
    const file = typeof event['file'] === 'string' ? sourceOf(root, event['file']) : report;
    const line = typeof event['line'] === 'number' ? event['line'] : 1;
    const col = typeof event['column'] === 'number' ? event['column'] : 1;
    for (const match of event['name'].matchAll(TAG)) {
      const id = match[1] ?? '';
      if (ID.test(id)) tags.push({ id, file, line, col });
    }
  });
  return tags;
}

export const check: CheckDefinition = {
  name: 'trace',
  rules: [RULE],
  fileScoped: false,
  run(ctx) {
    const registry = loadRegistry(ctx.root);
    const tags = readTags(ctx.root, latestTestReport(ctx.root));
    const found = [...registry.problems, ...docFindings(ctx.root, registry)];
    const tested = new Set(tags.map((tag) => tag.id));
    const reported = new Set<string>();
    for (const tag of tags) {
      if (registry.owner.has(tag.id) || reported.has(`${tag.file}\n${tag.id}`)) continue;
      reported.add(`${tag.file}\n${tag.id}`);
      found.push(finding(tag.file, tag, `测试名里的 ${tag.id} 没登记在 trace-ids.json：标签必须是登记过的编号`, `核对编号；新编号登记到 ${TRACE_IDS} 所属工作包下`));
    }
    for (const [id, { wp, at }] of registry.owner) {
      if (!registry.merged.has(wp) || tested.has(id)) continue;
      found.push(finding(TRACE_IDS, at, `${id} 没有测试：${wp} 已合并，测试名里要有 [${id}]`, `给覆盖 ${id} 的测试名加上 [${id}]`));
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
