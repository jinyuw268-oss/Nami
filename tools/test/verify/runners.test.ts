import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { runCheckScripts, VERIFY_CHECK_ARGS } from '../../verify/checks.js';
import { makeRunId, runProcess } from '../../verify/proc.js';
import { runTestFiles, summarizeNdjson } from '../../verify/tests.js';
import { makeTempDir, writeFiles } from '../support.js';

const reporter = `${repoRoot}/tools/dist/reporters/ndjson.js`;

test('子进程：收齐标准输出与标准错误，带回退出码', async () => {
  const result = await runProcess(process.execPath, ['-e', 'console.log("甲"); console.error("乙"); process.exitCode = 3'], { cwd: repoRoot });
  assert.equal(result.code, 3);
  assert.match(result.output, /甲/);
  assert.match(result.output, /乙/);
});

test('运行号：日期、时间、毫秒', () => {
  assert.match(makeRunId(new Date(2026, 10, 11, 14, 5, 9, 7)), /^20261111-140509-007$/);
});

test('测试报告计数：只数 test，跳过与待办算失败，套件不算', () => {
  const lines = [
    { event: 'pass', name: 'a', type: 'test', file: 'x.test.js' },
    { event: 'pass', name: 'b', type: 'test', file: 'x.test.js', skip: true },
    { event: 'fail', name: 'c', type: 'test', file: 'x.test.js' },
    { event: 'fail', name: 'g', type: 'suite', file: 'x.test.js' },
    { event: 'summary', counts: {} },
  ].map((line) => JSON.stringify(line)).join('\n');
  assert.deepEqual(summarizeNdjson(lines), { total: 3, pass: 1, fail: 2, failures: ['x.test.js b（跳过）', 'x.test.js c'] });
});

test('跑检查脚本：并行，读回 JSON 报告里的问题数；没写出报告的非零退出算脚本出错', async () => {
  const root = makeTempDir('checks');
  writeFiles(root, {
    'tools/dist/check/good.js': "import fs from 'node:fs'; fs.mkdirSync('out/reports', { recursive: true }); fs.writeFileSync(process.argv[3], JSON.stringify({ findings: [], allowUsed: [] })); console.log('CHECK good PASS findings=0 allow_used=0');\n",
    'tools/dist/check/bad.js': "import fs from 'node:fs'; fs.mkdirSync('out/reports', { recursive: true }); fs.writeFileSync(process.argv[3], JSON.stringify({ findings: [{}, {}], allowUsed: [{}] })); process.exitCode = 1;\n",
    'tools/dist/check/broken.js': 'throw new Error("坏了");\n',
    'package.json': '{ "type": "module" }\n',
  });
  const runs = await runCheckScripts(root, ['good', 'bad', 'broken'], 'r1', ['--changed']);
  assert.deepEqual(runs.map((r) => [r.name, r.status, r.findings, r.allowUsed]), [['good', 'pass', 0, 0], ['bad', 'fail', 2, 1], ['broken', 'error', 0, 0]]);
});

test('跑测试文件：local 档全跑；ci 档不跑声明了 needs 的文件，记 not_run；没编译出来的算失败', async () => {
  const root = makeTempDir('tests');
  writeFiles(root, {
    'p/dist/test/a.test.mjs': "import { test } from 'node:test'; import assert from 'node:assert/strict'; test('一', () => { assert.equal(1 + 1, 2); }); test('二', () => { assert.equal(1 + 1, 3); });\n",
    'p/dist/test/b.test.mjs': "export const needs = ['macos_permission']; import { test } from 'node:test'; import assert from 'node:assert/strict'; test('三', () => { assert.equal(2, 2); });\n",
  });
  const files = [
    { pkgDir: 'p', source: 'p/test/a.test.mts', compiled: 'p/dist/test/a.test.mjs', needs: [] },
    { pkgDir: 'p', source: 'p/test/b.test.mts', compiled: 'p/dist/test/b.test.mjs', needs: ['macos_permission'] },
  ];
  const local = await runTestFiles(root, files, ['p/test/c.test.ts'], { profile: 'local', runId: 'r1', reporter, echo: false, concurrency: 2 });
  assert.deepEqual([local.total, local.pass, local.fail, local.notRun], [4, 2, 2, 0]);
  const ci = await runTestFiles(root, files, [], { profile: 'ci', runId: 'r2', reporter, echo: false, concurrency: 2 });
  assert.deepEqual([ci.total, ci.pass, ci.fail, ci.notRun], [2, 1, 1, 1]);
  assert.deepEqual(ci.notRunFiles, [{ file: 'p/dist/test/b.test.mjs', needs: ['macos_permission'] }]);
});

test('跑测试文件：借用执行器的（验收条目跑语料测试）把逐行报告写到自己给的位置，不在 out/reports 留 test-*.ndjson（check:trace 取那里最新的一份）', async () => {
  const root = makeTempDir('tests-elsewhere');
  writeFiles(root, { 'p/dist/test/a.test.mjs': "import { test } from 'node:test'; import assert from 'node:assert/strict'; test('一', () => { assert.equal(1, 1); });\n" });
  const files = [{ pkgDir: 'p', source: 'p/test/a.test.mts', compiled: 'p/dist/test/a.test.mjs', needs: [] }];
  const run = await runTestFiles(root, files, [], { profile: 'local', runId: 'r3', reporter, echo: false, concurrency: 1, ndjson: 'ev/corpus.ndjson' });
  assert.deepEqual([run.total, run.pass, run.fail, run.ndjson], [1, 1, 0, 'ev/corpus.ndjson']);
  assert.ok(fs.existsSync(path.join(root, 'ev', 'corpus.ndjson')));
  assert.equal(fs.existsSync(path.join(root, 'out', 'reports', 'test-r3.ndjson')), false);
});

test('verify 给 secrets 带上 --artifacts out/reports（11 第 3.2 节：由跑它的脚本指过来）；别的检查不带', async () => {
  assert.deepEqual(VERIFY_CHECK_ARGS['secrets'], ['--artifacts', 'out/reports']);
  const root = makeTempDir('checks-args');
  const echo = "import fs from 'node:fs'; fs.mkdirSync('out/reports', { recursive: true }); fs.writeFileSync(process.argv[3], JSON.stringify({ findings: [], allowUsed: [] })); console.log('ARGS ' + process.argv.slice(2).join(' '));\n";
  writeFiles(root, { 'tools/dist/check/secrets.js': echo, 'tools/dist/check/other.js': echo, 'package.json': '{ "type": "module" }\n' });
  const runs = await runCheckScripts(root, ['secrets', 'other'], 'r2', ['--changed'], VERIFY_CHECK_ARGS);
  assert.match(runs.find((run) => run.name === 'secrets')?.output ?? '', /ARGS --json out\/reports\/check-secrets-r2\.json --changed --artifacts out\/reports/);
  assert.doesNotMatch(runs.find((run) => run.name === 'other')?.output ?? '', /--artifacts/);
});
