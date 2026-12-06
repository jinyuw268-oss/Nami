import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check } from '../../check/trace.js';
import { runCheck } from '../../check/lib/run.js';
import type { Finding } from '../../check/lib/report.js';
import { makeTempDir, writeFiles } from '../support.js';

const REGISTRY = 'tools/check/trace-ids.json';

// Each registration form contains a "phase 99" with two default numbers in the document folder (99-1, ST-99.1 So that the existing tests don't have to write one document for each.
function registry(workPackages: Record<string, string>, ids: Record<string, string[]>): string {
  return `${JSON.stringify({ workPackages: { ...workPackages, '阶段 99': 'pending' }, ids: { ...ids, '阶段 99': ['99-1', 'ST-99.1'] } }, null, 2)}\n`;
}

const PROPOSAL = 'docs/01-立项文档.md';
const SECURITY = 'docs/02-dev-docs/10-安全设计.md';

/** Minimum packaging for section 11: several acceptances, several lines at each stage ST. */
function proposalDoc(items: Record<number, number[]>, extra = ''): string {
  const stages = Object.entries(items).map(([stage, numbers]) => [
    `### 10.${Number(stage) + 3} 阶段 ${stage}：夹具（工作量：小）`, '', '- **做**：', '  1. 做的第一件事，不是验收条目', '- **验收标准**：',
    ...numbers.map((n) => `  ${n}. 第 ${n} 条验收的文字`), '- **依赖**：', '  1. 依赖里的编号列表不算验收条目', '',
  ].join('\n')).join('\n');
  return `# 立项\n\n## 5. 功能\n\n- **验收标准**：\n  1. 第 5 节里的不算\n\n## 10. 开发阶段与验收标准\n\n${stages}${extra}\n## 11. 别的节\n\n### 11.1 阶段 5：不在第 10 节里\n- **验收标准**：\n  1. 不算\n`;
}

function securityDoc(rows: string[], extra = ''): string {
  return `# 10\n\n## 9. 残余风险\n\n| 编号 | 做法 |\n| --- | --- |\n| ST-9.9 | 第 9 节里的行不算 |\n\n## 11. 安全测试清单\n\n| 编号 | 怎么做 | 怎么判定 | 对应 |\n| --- | --- | --- | --- |\n${rows.map((id) => `| ${id} | 做法 | 判定 | 立项 1-1，扩展（ST-8.8） |`).join('\n')}\n${extra}\n## 12. 以后\n\n| ST-9.8 | 第 12 节的行不算 | | |\n`;
}

const DEFAULT_DOCS: Record<string, string> = { [PROPOSAL]: proposalDoc({ 99: [1] }), [SECURITY]: securityDoc(['ST-99.1']) };

function testRun(names: readonly string[], file = 'packages/a/dist/test/a.test.js'): string {
  return names.map((name, i) => `${JSON.stringify({ event: 'pass', name, type: 'test', nesting: 0, file, line: i + 1, column: 1 })}\n`).join('')
    + `${JSON.stringify({ event: 'summary', file, counts: { tests: names.length } })}\n`;
}

async function findings(files: Record<string, string>): Promise<Finding[]> {
  const root = makeTempDir('trace');
  writeFiles(root, { ...DEFAULT_DOCS, ...files });
  const report = await runCheck(check, root, { kind: 'all' });
  assert.equal(report.error, undefined, report.error ?? '');
  return report.findings;
}

test('[CR-18] check:trace：已合并工作包的编号都有带标签的测试、标签都登记过，就通过；没合并的工作包缺测试不报', async () => {
  const result = await findings({
    [REGISTRY]: registry({ 'P1-02': 'merged', 'P1-11': 'pending' }, { 'P1-02': ['CR-15', 'CR-16'], 'P1-11': ['I-01', 'I-05'] }),
    'out/reports/test-20261111-000000-001.ndjson': testRun(['[CR-15] [CR-16] 一个测试', '[I-01] 没合并的也可以先有测试', '[V-06-6] 不是编号族的方括号不管', '没有标签的']),
  });
  assert.deepEqual(result, []);
});

test('[CR-18] check:trace：已合并的编号没有测试、测试名用了没登记的编号，都报；只读最新一次的测试报告', async () => {
  const result = await findings({
    [REGISTRY]: registry({ 'P1-02': 'merged' }, { 'P1-02': ['CR-15', 'CR-16', '1-8'] }),
    'packages/a/test/a.test.ts': 'test("x", () => {});\n',
    'out/reports/test-20261111-000000-001.ndjson': testRun(['[CR-15] [CR-16] [1-8] 旧的那次全都有']),
    'out/reports/test-20261111-000000-002.ndjson': testRun(['[CR-15] 有', '[CR-99] 没登记', '[ST-9.9] 也没登记']),
  });
  assert.deepEqual(result.map((f) => `${f.file} ${f.message.split('：')[0] ?? ''}`).sort(), [
    'packages/a/test/a.test.ts 测试名里的 CR-99 没登记在 trace-ids.json',
    'packages/a/test/a.test.ts 测试名里的 ST-9.9 没登记在 trace-ids.json',
    `${REGISTRY} 1-8 没有测试`,
    `${REGISTRY} CR-16 没有测试`,
  ].sort());
  assert.ok(result.every((f) => f.rule === 'CR-18'));
});

test('[CR-18] check:trace：登记表本身的错——编号重复、工作包没列状态、状态写错、编号不像任何一族——都报', async () => {
  const result = await findings({
    [REGISTRY]: registry({ 'P1-02': 'done', 'P1-03': 'merged' }, { 'P1-02': ['CR-15'], 'P1-03': ['CR-15', 'XYZ'], 'P1-09': ['E-11'] }),
    'out/reports/test-20261111-000000-001.ndjson': testRun(['[CR-15] [E-11] 有']),
  });
  const messages = result.map((f) => f.message);
  assert.equal(result.length, 4, messages.join('\n'));
  assert.ok(messages.some((m) => m.includes('P1-02') && m.includes('done')));
  assert.ok(messages.some((m) => m.includes('CR-15') && m.includes('重复')));
  assert.ok(messages.some((m) => m.includes('XYZ')));
  assert.ok(messages.some((m) => m.includes('P1-09') && m.includes('workPackages')));
});

test('[CR-18] check:trace：还没有测试报告时是脚本出错，提示先跑测试', async () => {
  const root = makeTempDir('trace-none');
  writeFiles(root, { [REGISTRY]: registry({}, {}) });
  const report = await runCheck(check, root, { kind: 'all' });
  assert.equal(report.result, 'error');
  assert.match(report.error ?? '', /test-\*\.ndjson/);
});

// - The receipt and inspection numbers in the document are registered: one-way, some of the documents must be registered, and more of the documents must not be checked.

test('[CR-18] check:trace：立项第 10 节的验收条目（N-M）和 10 第 11 节的 ST 编号，文档里有、登记里没有的，都报，指到文档的行', async () => {
  const result = await findings({
    [REGISTRY]: registry({ 'P1-12': 'pending', 'P1-23': 'pending' }, { 'P1-12': ['1-1'], 'P1-23': ['ST-1.1'] }),
    [PROPOSAL]: proposalDoc({ 1: [1, 2], 10: [1] }),
    [SECURITY]: securityDoc(['ST-1.1', 'ST-1.2', 'ST-10.1']),
    'out/reports/test-20261111-000000-001.ndjson': testRun(['没有标签']),
  });
  const missing = result.filter((f) => f.message.includes('没登记'));
  assert.deepEqual(missing.map((f) => f.message.split('：')[0] ?? '').sort(), ['10-1', '1-2', 'ST-1.2', 'ST-10.1'].map((id) => `文档里的验收编号 ${id} 没登记在 trace-ids.json`).sort());
  assert.deepEqual(missing.map((f) => f.file).sort(), [PROPOSAL, PROPOSAL, SECURITY, SECURITY]);
  assert.ok(missing.every((f) => f.rule === 'CR-18' && f.line > 1 && f.hint.includes('阶段')));
});

test('[CR-18] check:trace：文档里的编号都登记了就通过；登记里有而文档里没有的不查（文档经 A6 进主线会比登记晚）', async () => {
  const result = await findings({
    [REGISTRY]: registry({ 'P1-12': 'pending', 'P1-23': 'pending' }, { 'P1-12': ['1-1', '1-2', '1-3', '7-12'], 'P1-23': ['ST-1.1', 'ST-1.2', 'ST-7.6'] }),
    [PROPOSAL]: proposalDoc({ 1: [1, 2] }),
    [SECURITY]: securityDoc(['ST-1.1']),
    'out/reports/test-20261111-000000-001.ndjson': testRun(['没有标签']),
  });
  assert.deepEqual(result, []);
});

test('[CR-18] check:trace：只认第 10 节“验收标准”下按阶段编号的列表和第 11 节表格第一列；其他地方像编号的文字都不算', async () => {
  const result = await findings({
    [REGISTRY]: registry({ 'P1-12': 'pending' }, { 'P1-12': ['3-1'] }),
    [PROPOSAL]: proposalDoc({ 3: [1] }, '### 10.99 形象制作线\n- **验收标准**：\n  1. 不是阶段，不算\n'),
    [SECURITY]: securityDoc(['ST-99.1'], '| 备注 | ST-5.5 写在第二列不算 | | |\n'),
    'out/reports/test-20261111-000000-001.ndjson': testRun(['没有标签']),
  });
  assert.deepEqual(result, []);
});

test('[CR-18] check:trace：两份文档找不到、或一个编号都解析不出来（格式变了），都报，不静默放过', async () => {
  const gone = await findings({ [REGISTRY]: registry({}, {}), [PROPOSAL]: '', [SECURITY]: '# 空\n', 'out/reports/test-20261111-000000-001.ndjson': testRun(['没有标签']) });
  const messages = gone.map((f) => f.message).join('\n');
  assert.match(messages, /01-立项文档\.md.*没解析出任何「验收编号」/);
  assert.match(messages, /10-安全设计\.md.*没解析出任何「ST 编号」/);
  const root = makeTempDir('trace-nodocs');
  writeFiles(root, { [REGISTRY]: registry({}, {}), 'out/reports/test-20261111-000000-001.ndjson': testRun(['没有标签']) });
  const report = await runCheck(check, root, { kind: 'all' });
  assert.ok(report.findings.some((f) => f.message.includes('找不到') && f.message.includes('立项文档')));
  assert.ok(report.findings.some((f) => f.message.includes('找不到') && f.message.includes('安全设计')));
});
