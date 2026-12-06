import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { appNames, loadBundleConfig, type BundleConfig } from '../../package/config.js';
import { run } from '../../package/exec.js';
import { buildBundles, copyResources, extractRuntime, findMissingInputs, prepareStage, writeShellManifest } from '../../package/stage.js';
import { makeTempDir, writeFiles } from '../support.js';

function realConfig(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  return loaded.config;
}

// A small configuration: a shell entry, two copies (one necessary, one optional), a pre-build script.
function smallConfig(): BundleConfig {
  const base = realConfig();
  return {
    ...base,
    prebuild: [{ name: 'build:ui', script: 'tools/dist/build-ui.js' }],
    bundles: [{ name: 'shell', entry: 'src/main.ts', outfile: 'app/main.js', format: 'cjs', target: 'node24', external: ['electron'] }],
    copies: [
      { from: 'web', to: 'ui', required: true },
      { from: 'extra.json', to: 'extra.json', required: false },
    ],
  };
}

function project(files: Record<string, string> = {}): string {
  const root = makeTempDir('proj');
  writeFiles(root, { 'src/main.ts': "import { app } from 'electron';\nconsole.log(app, 'shell-ok');\n", 'web/index.html': '<p>ui</p>\n', 'tools/dist/build-ui.js': '', ...files });
  return root;
}

// Source of the copy entry (e.g.packages/ui/dist-web It's built pre-script, it's not normal until pre-scrambled, so it's not checked here.copyResources Check before you torture him.
test('findMissingInputs：缺的一次列全，不是遇到一个就停', () => {
  const root = makeTempDir('empty');
  const problems = findMissingInputs({ root, config: smallConfig(), nodeArchive: path.join(root, 'node.tar.gz'), electronZip: path.join(root, 'electron.zip') });
  assert.equal(problems.length, 4, problems.join('\n'));
  assert.ok(problems.some((line) => line.includes('src/main.ts')));
  assert.ok(problems.some((line) => line.includes('tools/dist/build-ui.js')));
  assert.ok(problems.some((line) => line.includes('node.tar.gz') && line.includes('npm run setup')));
  assert.ok(problems.some((line) => line.includes('electron.zip') && line.includes('npm run setup')));
  assert.equal(problems.some((line) => line.includes('extra.json')), false);
});

test('findMissingInputs：都在就是空的', () => {
  const root = project();
  writeFiles(root, { 'node.tar.gz': 'n', 'electron.zip': 'e' });
  assert.deepEqual(findMissingInputs({ root, config: smallConfig(), nodeArchive: path.join(root, 'node.tar.gz'), electronZip: path.join(root, 'electron.zip') }), []);
});

test('buildBundles：esbuild 打成单文件，electron 留作外部，写输入清单', async () => {
  const root = project();
  const stage = path.join(makeTempDir('stage'), 'stage');
  const metafiles = makeTempDir('meta');
  const result = await buildBundles({ root, config: smallConfig(), stageDir: stage, metafileDir: metafiles });
  assert.ok(result.ok, result.ok ? '' : result.reason);
  const text = fs.readFileSync(path.join(stage, 'app', 'main.js'), 'utf8');
  assert.match(text, /require\("electron"\)/);
  assert.match(text, /shell-ok/);
  assert.deepEqual(result.inputs, ['src/main.ts']);
  const meta = fs.readFileSync(path.join(metafiles, 'shell.json'), 'utf8');
  assert.match(meta, /"src\/main\.ts"/);
});

test('buildBundles：源码有语法错误，返回问题，不抛异常', async () => {
  const root = project({ 'src/main.ts': 'const = ;\n' });
  const result = await buildBundles({ root, config: smallConfig(), stageDir: path.join(makeTempDir('stage-bad'), 'stage'), metafileDir: makeTempDir('meta-bad') });
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.reason, /shell/);
});

test('writeShellManifest 写外壳的 package.json（入口 main.js）', () => {
  const stage = makeTempDir('manifest');
  const names = appNames(realConfig(), 'h-test');
  assert.ok(names.ok);
  writeShellManifest({ stageDir: stage, config: realConfig(), names: names.names });
  const written = fs.readFileSync(path.join(stage, 'app', 'package.json'), 'utf8');
  assert.equal(written, `${JSON.stringify({ name: 'Product-h-test', productName: 'Product-h-test', version: '0.0.0', private: true, main: 'main.js' }, null, 2)}\n`);
});

test('copyResources：拷贝存在的项，必需项不在时报问题，可选项不在就跳过，.DS_Store 不拷', () => {
  const root = project({ 'web/.DS_Store': 'junk', 'web/sub/a.js': 'a' });
  const stage = makeTempDir('copy-stage');
  const result = copyResources({ root, config: smallConfig(), stageDir: stage });
  assert.deepEqual(result, { ok: true, copied: ['ui'], skipped: ['extra.json'] });
  assert.equal(fs.readFileSync(path.join(stage, 'ui', 'index.html'), 'utf8'), '<p>ui</p>\n');
  assert.equal(fs.existsSync(path.join(stage, 'ui', 'sub', 'a.js')), true);
  assert.equal(fs.existsSync(path.join(stage, 'ui', '.DS_Store')), false);
  const missing = copyResources({ root: makeTempDir('nothing'), config: smallConfig(), stageDir: makeTempDir('copy-stage2') });
  assert.equal(missing.ok, false);
  assert.match(missing.ok ? '' : missing.reason, /web/);
});

test('copyResources：单个文件也能拷', () => {
  const root = project({ 'extra.json': '{}' });
  const stage = makeTempDir('copy-file');
  const result = copyResources({ root, config: smallConfig(), stageDir: stage });
  assert.deepEqual(result, { ok: true, copied: ['ui', 'extra.json'], skipped: [] });
  assert.equal(fs.readFileSync(path.join(stage, 'extra.json'), 'utf8'), '{}');
});

const TOP = 'node-v1.2.3-darwin-arm64';

async function archives(): Promise<{ nodeArchive: string; electronZip: string }> {
  const tar = realConfig().tools.tar;
  const nodeSrc = makeTempDir('node-src');
  writeFiles(nodeSrc, { [`${TOP}/bin/node`]: '假的 node\n', [`${TOP}/LICENSE`]: 'node 许可证\n', [`${TOP}/other.txt`]: '别的\n' });
  fs.chmodSync(path.join(nodeSrc, TOP, 'bin', 'node'), 0o755);
  const nodeArchive = path.join(makeTempDir('node-arch'), `${TOP}.tar.gz`);
  assert.equal((await run(tar, ['-czf', nodeArchive, '-C', nodeSrc, TOP])).code, 0);
  // Electron The compression package is...zip There's a top floor in there.LICENSE and LICENSES.chromium.html; bsdtar Can read.zip Make it with it.
  const electronSrc = makeTempDir('electron-src');
  writeFiles(electronSrc, { LICENSE: 'electron 许可证\n', 'LICENSES.chromium.html': '<p>chromium</p>\n', 'Electron.app/x': 'x' });
  const electronZip = path.join(makeTempDir('electron-arch'), 'electron.zip');
  assert.equal((await run(tar, ['-cf', electronZip, '--format', 'zip', '-C', electronSrc, 'LICENSE', 'LICENSES.chromium.html', 'Electron.app'])).code, 0);
  return { nodeArchive, electronZip };
}

test('extractRuntime：取 bin/node（保留可执行位）与各份许可证，临时目录不留', async () => {
  const { nodeArchive, electronZip } = await archives();
  const stage = makeTempDir('rt-stage');
  const config = realConfig();
  const result = await extractRuntime({ config, stageDir: stage, nodeArchive, electronZip, nodeMember: `${TOP}/bin/node`, nodeLicenseMember: `${TOP}/LICENSE` });
  assert.ok(result.ok, result.ok ? '' : result.reason);
  const node = path.join(stage, 'node', 'bin', 'node');
  assert.equal(fs.readFileSync(node, 'utf8'), '假的 node\n');
  assert.ok((fs.statSync(node).mode & 0o111) !== 0);
  assert.equal(fs.readFileSync(path.join(stage, 'licenses', 'node-LICENSE'), 'utf8'), 'node 许可证\n');
  assert.equal(fs.readFileSync(path.join(stage, 'licenses', 'electron-LICENSE'), 'utf8'), 'electron 许可证\n');
  assert.equal(fs.readFileSync(path.join(stage, 'licenses', 'electron-LICENSES.chromium.html'), 'utf8'), '<p>chromium</p>\n');
  assert.equal(fs.existsSync(path.join(stage, 'other.txt')), false);
  assert.deepEqual(fs.readdirSync(stage).sort(), ['licenses', 'node']);
});

test('extractRuntime：压缩包里没有要的成员，返回问题', async () => {
  const { nodeArchive, electronZip } = await archives();
  const result = await extractRuntime({ config: realConfig(), stageDir: makeTempDir('rt-bad'), nodeArchive, electronZip, nodeMember: `${TOP}/bin/不存在`, nodeLicenseMember: `${TOP}/LICENSE` });
  assert.equal(result.ok, false);
});

test('prepareStage：暂存目录每次先清空，再依次备齐', async () => {
  const root = project();
  const { nodeArchive, electronZip } = await archives();
  const stage = path.join(makeTempDir('prep'), 'stage');
  writeFiles(stage, { 'stale/old.txt': '上次留下的' });
  const names = appNames(realConfig(), 'h-test');
  assert.ok(names.ok);
  const result = await prepareStage({
    root,
    config: smallConfig(),
    names: names.names,
    stageDir: stage,
    metafileDir: makeTempDir('prep-meta'),
    nodeArchive,
    electronZip,
    nodeMember: `${TOP}/bin/node`,
    nodeLicenseMember: `${TOP}/LICENSE`,
    runPrebuild: async () => ({ ok: true }),
  });
  assert.ok(result.ok, result.ok ? '' : result.reason);
  assert.equal(fs.existsSync(path.join(stage, 'stale')), false);
  assert.deepEqual(fs.readdirSync(stage).sort(), ['app', 'licenses', 'node', 'ui']);
  assert.deepEqual(result.inputs, ['src/main.ts']);
});

test('prepareStage：预构建失败就停，不往下做', async () => {
  const root = project();
  const { nodeArchive, electronZip } = await archives();
  const stage = path.join(makeTempDir('prep-fail'), 'stage');
  const names = appNames(realConfig(), 'h-test');
  assert.ok(names.ok);
  const result = await prepareStage({
    root,
    config: smallConfig(),
    names: names.names,
    stageDir: stage,
    metafileDir: makeTempDir('prep-fail-meta'),
    nodeArchive,
    electronZip,
    nodeMember: `${TOP}/bin/node`,
    nodeLicenseMember: `${TOP}/LICENSE`,
    runPrebuild: async () => ({ ok: false, reason: 'build:ui 退出码 1' }),
  });
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.reason, /build:ui/);
  assert.equal(fs.existsSync(path.join(stage, 'app')), false);
});

test('prepareStage：缺输入时一次列全并且不动暂存目录', async () => {
  const root = makeTempDir('prep-missing');
  const stage = path.join(makeTempDir('prep-missing-stage'), 'stage');
  const names = appNames(realConfig(), undefined);
  assert.ok(names.ok);
  const result = await prepareStage({
    root,
    config: smallConfig(),
    names: names.names,
    stageDir: stage,
    metafileDir: makeTempDir('prep-missing-meta'),
    nodeArchive: path.join(root, 'n.tar.gz'),
    electronZip: path.join(root, 'e.zip'),
    nodeMember: 'x',
    nodeLicenseMember: 'y',
    runPrebuild: async () => ({ ok: true }),
  });
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.reason, /src\/main\.ts[\s\S]*n\.tar\.gz[\s\S]*e\.zip/);
  assert.equal(fs.existsSync(stage), false);
});
