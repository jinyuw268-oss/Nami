import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { discoverSteps, parseSetupArgs, runSetup } from '../../setup/index.js';
import { makeTempDir, writeFiles } from '../support.js';

const step = (name: string, body: string): string => `export const setupStep = { name: ${JSON.stringify(name)}, run: async (context) => { ${body} } };\n`;
const OK = 'context.log("跑了"); return { ok: true, detail: "好了" };';

const base = (root: string): { root: string; downloadDir: string } => ({ root, downloadDir: path.join(root, 'dl') });

test('按文件名顺序发现同目录的步骤；index、声明文件、映射文件、别的文件都不算', async () => {
  const dir = makeTempDir('setup-discover');
  writeFiles(dir, {
    '20-b.mjs': step('b', OK),
    '10-a.mjs': step('a', OK),
    'index.mjs': step('index', OK),
    'x.d.ts': 'export {};\n',
    'x.js.map': '{}\n',
    'notes.txt': '随便\n',
  });
  const found = await discoverSteps(dir);
  assert.deepEqual(found.steps.map((item) => item.name), ['a', 'b']);
  assert.deepEqual(found.problems, []);
});

test('模块没导出 setupStep、或形状不对：作为问题报出，不抛错，也不拦别的步骤', async () => {
  const dir = makeTempDir('setup-bad');
  writeFiles(dir, {
    '1-none.mjs': 'export const other = 1;\n',
    '2-shape.mjs': 'export const setupStep = { name: 3 };\n',
    '3-good.mjs': step('good', OK),
  });
  const found = await discoverSteps(dir);
  assert.deepEqual(found.steps.map((item) => item.name), ['good']);
  assert.equal(found.problems.length, 2);
  assert.ok(found.problems[0]?.includes('1-none.mjs') && found.problems[1]?.includes('2-shape.mjs'), found.problems.join('；'));
});

test('全部跑完再汇总：一步失败（或抛错）不拦后面的步骤，汇总行写步数和失败数', async () => {
  const dir = makeTempDir('setup-run');
  writeFiles(dir, {
    '1-fail.mjs': step('fail', 'return { ok: false, detail: "摘要不符" };'),
    '2-throw.mjs': step('throw', 'throw new Error("炸了");'),
    '3-ok.mjs': step('ok', OK),
  });
  const lines: string[] = [];
  const outcome = await runSetup(dir, base(dir), (line) => lines.push(line));
  assert.deepEqual(outcome, { pass: false, steps: 3, failed: 2 });
  assert.deepEqual(lines, ['SETUP fail FAIL 摘要不符', 'SETUP throw FAIL 步骤抛出了错误：炸了', '跑了', 'SETUP ok OK 好了', 'SETUP FAIL steps=3 failed=2']);
});

test('步骤都成功：汇总行是 PASS', async () => {
  const dir = makeTempDir('setup-pass');
  writeFiles(dir, { '1-ok.mjs': step('ok', OK) });
  const lines: string[] = [];
  assert.deepEqual(await runSetup(dir, base(dir), (line) => lines.push(line)), { pass: true, steps: 1, failed: 0 });
  assert.equal(lines.at(-1), 'SETUP PASS steps=1 failed=0');
});

test('一个步骤也没有、或有模块不合格：算失败，不会悄悄通过', async () => {
  const empty = makeTempDir('setup-empty');
  const lines: string[] = [];
  assert.equal((await runSetup(empty, base(empty), (line) => lines.push(line))).pass, false);
  assert.ok(lines.some((line) => line.includes('没有找到任何步骤')), lines.join('；'));
  const broken = makeTempDir('setup-broken');
  writeFiles(broken, { '1-none.mjs': 'export const other = 1;\n', '2-ok.mjs': step('ok', OK) });
  const brokenLines: string[] = [];
  const outcome = await runSetup(broken, base(broken), (line) => brokenLines.push(line));
  assert.equal(outcome.pass, false);
  assert.ok(brokenLines.some((line) => line.includes('1-none.mjs')), brokenLines.join('；'));
});

test('真的步骤目录（编译产物）里有取 Node 和取 Electron 两步', async () => {
  const found = await discoverSteps(path.join(repoRoot, 'tools', 'dist', 'setup'));
  assert.deepEqual(found.problems, []);
  for (const name of ['node-runtime', 'electron-zip']) assert.ok(found.steps.some((item) => item.name === name), name);
});

test('命令行：--download-dir 指定下载目录；不认识的参数报错', () => {
  assert.deepEqual(parseSetupArgs([]), { ok: true, downloadDir: undefined });
  assert.deepEqual(parseSetupArgs(['--download-dir', 'out/tmp/dl']), { ok: true, downloadDir: 'out/tmp/dl' });
  assert.equal(parseSetupArgs(['--download-dir']).ok, false);
  assert.equal(parseSetupArgs(['--nope']).ok, false);
});
