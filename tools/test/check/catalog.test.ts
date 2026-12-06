import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/catalog.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, runFixture, writeFiles } from '../support.js';

test('[CR-11] check:catalog 的 fail 样例：重名、文档两边缺、说明缺项或取值不对、modelText 不是 ModelText、名字与领域、ext.*、v2 缺 upcast 与测试，都报且不多报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'catalog', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[CR-11] check:catalog 的 pass 样例：互为子集；停用的、ext.*、没有“产生者”一栏的表不比；联合与数组里的 ModelText 路径走得通', async () => {
  const { report, mismatch } = await runFixture(check, 'catalog', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});

const DOMAIN_TABLE = [
  '| 领域 | 管什么 | 归属章 | 主要产生模块 |', '| --- | --- | --- | --- |', '| `demo` | 样例 | 01 | journal |', '',
  '| 类型 | 什么时候产生 | 产生者 | 关键数据 |', '| --- | --- | --- | --- |', '| `demo.started` | 开始 | journal | — |', '',
].join('\n');

function repoWith(index: string, doc = DOMAIN_TABLE): string {
  const root = makeTempDir('catalog');
  writeFiles(root, { 'docs/02-dev-docs/01-execution-log-and-events.md': doc, 'packages/protocol/src/index.ts': index });
  return root;
}

test('[CR-11] 被查的目录导入就抛错、没有转出 CORE_EVENT_SPECS，都报在 packages/protocol/src/index.ts 上，不算检查自己出错', async () => {
  const broken = await runCheck(check, repoWith('throw new Error("坏了");\nexport const CORE_EVENT_SPECS = [];\n'), { kind: 'all' });
  assert.equal(broken.result, 'fail');
  assert.deepEqual(broken.findings.map((f) => `${f.file}:${f.line}`), ['packages/protocol/src/index.ts:1']);
  assert.match(broken.findings[0]?.message ?? '', /导入事件目录失败：坏了/);
  const missing = await runCheck(check, repoWith('export const OTHER = 1;\n'), { kind: 'all' });
  assert.deepEqual(missing.findings.map((f) => `${f.file}:${f.line} ${f.message}`), ['packages/protocol/src/index.ts:1 packages/protocol 没有转出 CORE_EVENT_SPECS 数组']);
});

test('[CR-11] 01 里找不到领域表要报：没有它就认不出哪些是核心领域', async () => {
  const noDomains = '| 类型 | 什么时候产生 | 产生者 | 关键数据 |\n| --- | --- | --- | --- |\n';
  const report = await runCheck(check, repoWith('export const CORE_EVENT_SPECS = [];\n', noDomains), { kind: 'all' });
  assert.deepEqual(report.findings.map((f) => `${f.file}:${f.line}`), ['docs/02-dev-docs/01-execution-log-and-events.md:1']);
});

test('[CR-11] 只查改动的文件时：改了文档或目录代码，问题照报（问题牵涉两边）；只改别处不报', async () => {
  const root = repoWith('export const CORE_EVENT_SPECS = [];\n');
  writeFiles(root, { 'tools/other.ts': 'export const x = 1;\n' });
  const byDoc = await runCheck(check, root, { kind: 'files', files: ['docs/02-dev-docs/01-execution-log-and-events.md'] });
  assert.deepEqual(byDoc.findings.map((f) => f.message), ['文档里有 demo.started，事件目录里没有']);
  const byCode = await runCheck(check, root, { kind: 'files', files: ['packages/protocol/src/index.ts'] });
  assert.equal(byCode.findings.length, 1);
  const elsewhere = await runCheck(check, root, { kind: 'files', files: ['tools/other.ts'] });
  assert.equal(elsewhere.result, 'pass');
});

const NAMED_DOC = [
  '| 领域 | 管什么 | 归属章 | 主要产生模块 |', '| --- | --- | --- | --- |', '| `demo` | 样例 | 01 | journal |', '',
  '| 类型 | 中文名（暂定） | 什么时候产生 | 产生者 | 关键数据 |', '| --- | --- | --- | --- | --- |',
  '| `demo.started`、`demo.stopped` | 开始了 / 停下了 | 开始、停下 | journal | — |', '',
].join('\n');

function namedIndex(labels: string | undefined): string {
  const payload = "{ check: () => ({ ok: true }), shape: { kind: 'object', fields: {}, unknownKeys: 'reject' } }";
  const base = `{ v: 1, owner: '01', producers: ['journal'], provenance: ['observed'], scope: [], corr: 'none', modelText: [], blobs: 'none', durable: true, payload: ${payload} }`;
  return [
    `export const CORE_EVENT_SPECS = [{ ...${base}, type: 'demo.started' }, { ...${base}, type: 'demo.stopped' }];`,
    ...(labels === undefined ? [] : [`export const EVENT_TYPE_LABELS = ${labels};`]),
  ].join('\n') + '\n';
}

test('[CR-11] 01 的“中文名”一列与 EVENT_TYPE_LABELS 逐个对：一格几个名字按“ / ”和类型对应，对不上、个数不符、没转出都报（Z-400）', async () => {
  const same = await runCheck(check, repoWith(namedIndex("{ 'demo.started': '开始了', 'demo.stopped': '停下了' }"), NAMED_DOC), { kind: 'all' });
  assert.deepEqual(same.findings.map((f) => f.message), []);
  const differ = await runCheck(check, repoWith(namedIndex("{ 'demo.started': '开始了', 'demo.stopped': '停了' }"), NAMED_DOC), { kind: 'all' });
  assert.deepEqual(differ.findings.map((f) => `${f.file}:${f.line}`), ['docs/02-dev-docs/01-execution-log-and-events.md:7']);
  assert.match(differ.findings[0]?.message ?? '', /demo\.stopped.*停下了.*停了/);
  const fewer = await runCheck(check, repoWith(namedIndex("{ 'demo.started': '开始了', 'demo.stopped': '停下了' }"), NAMED_DOC.replace('开始了 / 停下了', '开始了')), { kind: 'all' });
  assert.deepEqual(fewer.findings.map((f) => `${f.file}:${f.line}`), ['docs/02-dev-docs/01-execution-log-and-events.md:7']);
  assert.match(fewer.findings[0]?.message ?? '', /1 个名字.*2 种类型/);
  const missing = await runCheck(check, repoWith(namedIndex(undefined), NAMED_DOC), { kind: 'all' });
  assert.deepEqual(missing.findings.map((f) => `${f.file}:${f.line} ${f.message}`), ['packages/protocol/src/index.ts:1 packages/protocol 没有转出 EVENT_TYPE_LABELS（01 第 3 节有“中文名”一列）']);
  const noColumn = await runCheck(check, repoWith(namedIndex(undefined)), { kind: 'all' });
  assert.deepEqual(noColumn.findings.filter((f) => f.message.includes('中文名') || f.message.includes('EVENT_TYPE_LABELS')), []);
});

const RULE_DOC = [
  '| 规则 | 中文名 | 规则 | 中文名 |', '| --- | --- | --- | --- |',
  '| `C-44` | C-44：未授权的软件 | `allow.grant` | 已有授权 |', '| `budget` | 预算到上限（8.5，Z-375） | — | — |', '',
].join('\n');

function withRuleTable(labels: string): string {
  const root = repoWith(`export const CORE_EVENT_SPECS = [];\nexport const RULE_CODE_LABELS = ${labels};\n`, DOMAIN_TABLE.split('\n').slice(0, 4).join('\n'));
  writeFiles(root, { 'docs/02-dev-docs/05-审批与权限.md': RULE_DOC });
  return root;
}

test('[CR-11] 05 第 3.3 节的三张名称表与 protocol 的三张表逐个对：名字不一致、两边多出或缺的都报；名字后面带裁决号的括注不算名字（Z-407）', async () => {
  const at = async (labels: string): Promise<string[]> => (await runCheck(check, withRuleTable(labels), { kind: 'all' })).findings.map((f) => `${f.file}:${f.line} ${f.message}`);
  assert.deepEqual(await at("{ 'C-44': 'C-44：未授权的软件', 'allow.grant': '已有授权', budget: '预算到上限' }"), []);
  const differ = await at("{ 'C-44': 'C-44：未授权的软件', 'allow.grant': '你授权过', budget: '预算到上限' }");
  assert.deepEqual(differ.map((f) => f.split(' ')[0]), ['docs/02-dev-docs/05-审批与权限.md:3']);
  assert.match(differ[0] ?? '', /allow\.grant.*已有授权.*你授权过/);
  const extra = await at("{ 'C-44': 'C-44：未授权的软件', 'allow.grant': '已有授权', budget: '预算到上限', 'C-99': '新的' }");
  assert.deepEqual(extra.map((f) => f.split(' ')[0]), ['docs/02-dev-docs/05-审批与权限.md:1']);
  assert.match(extra[0] ?? '', /C-99/);
  const fewer = await at("{ 'C-44': 'C-44：未授权的软件', budget: '预算到上限' }");
  assert.deepEqual(fewer.map((f) => f.split(' ')[0]), ['docs/02-dev-docs/05-审批与权限.md:3']);
  const unexported = (await runCheck(check, repoWith('export const CORE_EVENT_SPECS = [];\n', DOMAIN_TABLE.split('\n').slice(0, 4).join('\n')), { kind: 'all' })).findings;
  assert.deepEqual(unexported.map((f) => f.message), []);
});

const VALUE_DOC = (cell: string): string => [
  '| 领域 | 管什么 | 归属章 | 主要产生模块 |', '| --- | --- | --- | --- |', '| `demo` | 样例 | 01 | journal |', '',
  '| 类型 | 什么时候产生 | 产生者 | 关键数据 |', '| --- | --- | --- | --- |', `| \`demo.started\`、\`demo.stopped\` | 开始、停下 | journal | ${cell} |`, '',
].join('\n');

function valueIndex(): string {
  const lit = (v: string): string => `{ name: '${v}', shape: { kind: 'literal', value: '${v}' }, check: () => ({ ok: true }) }`;
  const union = (vs: string[]): string => `{ name: 'u', shape: { kind: 'union', options: [${vs.map(lit).join(', ')}] }, check: () => ({ ok: true }) }`;
  const text = "{ name: 'string', shape: { kind: 'string' }, check: () => ({ ok: true }) }";
  const obj = (fields: string): string => `{ name: 'object', shape: { kind: 'object', fields: { ${fields} }, unknownKeys: 'reject' }, check: () => ({ ok: true }) }`;
  const base = "v: 1, owner: '01', producers: ['journal'], provenance: ['observed'], scope: [], corr: 'none', modelText: [], blobs: 'none', durable: true";
  const started = obj(`mode: { schema: ${union(['desktop', 'standalone'])}, optional: false }, note: { schema: ${text}, optional: true }, inner: { schema: ${obj(`level: { schema: ${union(['low', 'high'])}, optional: false }`)}, optional: true }`);
  const stopped = obj(`reason: { schema: ${union(['user', 'signal'])}, optional: false }`);
  return `export const CORE_EVENT_SPECS = [{ ${base}, type: 'demo.started', payload: ${started} }, { ${base}, type: 'demo.stopped', payload: ${stopped} }];\n`;
}

test('[CR-11] 01“关键数据”里写成“字段（值 / 值）”的与代码的取值清单比：对得上不报，多了、少了、字段没有、不是取值清单都报；带说明的括注、只在同一行另一种类型上的字段照常认（Z-442）', async () => {
  const at = async (cell: string): Promise<string[]> => (await runCheck(check, repoWith(valueIndex(), VALUE_DOC(cell)), { kind: 'all' })).findings.map((f) => `${f.line} ${f.message}`);
  assert.deepEqual(await at('`mode`（desktop / standalone）、`reason`（user / signal；signal 是收到信号）、`inner.level`（low / high）、`note`（随便写的说明）'), []);
  const fewer = await at('`mode`（desktop）、`reason`（user / signal / crash）');
  assert.deepEqual(fewer.map((f) => f.split(' ')[0]), ['7']);
  assert.match(fewer[0] ?? '', /reason.*文档.*crash/);
  const more = await at('`mode`（desktop / standalone / headless）');
  assert.match(more.join('\n'), /mode.*headless/);
  const noted = await at('`mode`（desktop / headless，standalone 以后另加）');
  assert.equal(noted.length, 1);
  assert.match(noted[0] ?? '', /文档多 headless）/);
  const missing = await at('`kind`（a / b）');
  assert.match(missing.join('\n'), /kind.*代码里没有这个字段/);
  const notList = await at('`note`（a / b）');
  assert.match(notList.join('\n'), /note.*不是取值清单/);
});

test('[CR-11] 取值对不上的、在 open-items.json 里用 catalog 一栏登记了的不报；登记了却已对上的要报，好删掉（Z-442）', async () => {
  const root = repoWith(valueIndex(), VALUE_DOC('`mode`（desktop / standalone / headless）、`reason`（user / signal）'));
  const item = (id: string, catalog: string): object => ({ id, file: 'packages/protocol/src/index.ts', match: `${'TO'}DO(${id})`, reason: '文档落后', stage: 2, catalog });
  writeFiles(root, { 'tools/check/open-items.json': JSON.stringify({ items: [item('X-1', 'demo.started mode'), item('X-2', 'demo.stopped reason')] }, null, 2) });
  const result = await runCheck(check, root, { kind: 'all' });
  assert.deepEqual(result.findings.map((f) => `${f.file} ${f.message}`), ['tools/check/open-items.json 条目 X-2 登记的 demo.stopped reason 取值已对上，删掉这一条和它的标记']);
});
