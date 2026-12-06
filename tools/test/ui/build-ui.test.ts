import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildUi, defaultOptions, workspaceAlias, type BuildUiOptions } from '../../build-ui.js';
import { repoRoot } from '../../check/lib/files.js';
import { makeTempDir, writeFiles } from '../support.js';

// Section 2.4: Summary of the contents JS and CSS, index.html No interconnected scripts and styles. Not in the product.eval It's a small sample of a temporary catalogue.out/tmp/.

function fixture(): { root: string; options: BuildUiOptions } {
  const root = makeTempDir('build-ui');
  writeFiles(root, {
    'src/entry.ts': "import { greeting } from './greeting.js';\nexport const message: string = greeting('界面');\n",
    'src/greeting.ts': 'export const greeting = (name: string): string => `你好，${name}`;\n',
    'src/styles.css': ':root { --c: #123456; }\nbody { color: var(--c); }\n',
  });
  return { root, options: { root, entry: 'src/entry.ts', styles: 'src/styles.css', outDir: 'dist-web', title: '本产品 <测试>', alias: {} } };
}

test('[E-01] 产出 index.html、带摘要的 JS 和 CSS；文件名里的摘要来自内容', async () => {
  const { root, options } = fixture();
  const result = await buildUi(options);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.match(result.js, /^app-[A-Z0-9]{8}\.js$/);
  assert.match(result.css, /^styles-[A-Z0-9]{8}\.css$/);
  assert.deepEqual(fs.readdirSync(path.join(root, 'dist-web')).sort(), ['assets', 'favicon.ico', 'index.html']);
  assert.deepEqual(fs.readdirSync(path.join(root, 'dist-web', 'assets')).sort(), [result.js, result.css].sort());
});

test('[E-01] index.html 引用它们；没有内联脚本、内联样式、样式属性；标题经过转义', async () => {
  const { root, options } = fixture();
  const result = await buildUi(options);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const html = fs.readFileSync(path.join(root, 'dist-web', 'index.html'), 'utf8');
  assert.match(html, new RegExp(`<script type="module" src="/assets/${result.js}"></script>`));
  assert.match(html, new RegExp(`<link rel="stylesheet" href="/assets/${result.css}">`));
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/);
  assert.doesNotMatch(html, /<style/);
  assert.doesNotMatch(html, / style=/);
  assert.match(html, /<title>本产品 &lt;测试&gt;<\/title>/);
});

test('[E-01] favicon.ico 是合法的 ICO（浏览器默认会要 /favicon.ico，不能回 404）；页面里也指明它', async () => {
  const { root, options } = fixture();
  const result = await buildUi(options);
  assert.equal(result.ok, true);
  const ico = fs.readFileSync(path.join(root, 'dist-web', 'favicon.ico'));
  assert.deepEqual([...ico.subarray(0, 6)], [0, 0, 1, 0, 1, 0], 'ICONDIR：类型 1、一幅图');
  const size = ico.readUInt32LE(14);
  const offset = ico.readUInt32LE(18);
  assert.equal(offset + size, ico.length, '图像数据正好到文件尾');
  assert.equal(ico.readUInt32LE(offset), 40, 'BMP 信息头 40 字节');
  assert.match(fs.readFileSync(path.join(root, 'dist-web', 'index.html'), 'utf8'), /<link rel="icon" href="\/favicon\.ico">/);
});

test('[E-01] 同样的源码打两次，文件名一样（构建可复现）', async () => {
  const { options } = fixture();
  const a = await buildUi(options);
  const b = await buildUi(options);
  assert.deepEqual(a, b);
});

test('[E-01] 产物里没有 eval 和 new Function（CSP 禁止，08 第 2.2 节）', async () => {
  const { root, options } = fixture();
  const result = await buildUi(options);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const js = fs.readFileSync(path.join(root, 'dist-web', 'assets', result.js), 'utf8');
  assert.doesNotMatch(js, /\beval\(|new Function\(/);
});

test('[E-01] 入口不存在：不抛，说清缺哪一个', async () => {
  const { options } = fixture();
  const result = await buildUi({ ...options, entry: 'src/missing.ts' });
  assert.deepEqual(result, { ok: false, reason: '入口 src/missing.ts 还不存在' });
});

test('[E-01] 源码有错：交回 esbuild 的说明，不抛', async () => {
  const { root, options } = fixture();
  writeFiles(root, { 'src/entry.ts': 'export const = ;\n' });
  const result = await buildUi(options);
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.reason, /esbuild 打包失败/);
});

test('[E-01] 别名：@product/<包名> 指向包的源码入口，没有源码入口的包不列', () => {
  const root = makeTempDir('alias');
  writeFiles(root, { 'packages/a/src/index.ts': 'export {};\n', 'packages/b/package.json': '{}\n' });
  assert.deepEqual(workspaceAlias(root), { '@product/a': path.join(root, 'packages', 'a', 'src', 'index.ts') });
});

test('[E-01] 真实的入口：能打包，产物没有 eval，也没有引用 node: 内置模块；写在 out/tmp 里，不动 packages/ui/dist-web', async () => {
  const outDir = path.join('out', 'tmp', 'build-ui-real');
  const result = await buildUi({ ...defaultOptions(repoRoot), outDir });
  assert.equal(result.ok, true, result.ok ? '' : result.reason);
  if (!result.ok) return;
  const js = fs.readFileSync(path.join(repoRoot, outDir, 'assets', result.js), 'utf8');
  assert.doesNotMatch(js, /\beval\(|new Function\(/);
  assert.doesNotMatch(js, /from\s*["']node:/);
});
