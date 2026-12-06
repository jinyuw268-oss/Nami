import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { isRecord, parseJsonObject } from '../../check/lib/json.js';
import { appNames, loadBundleConfig, type BundleConfig } from '../../package/config.js';
import { run } from '../../package/exec.js';
import { sha256File } from '../../package/download.js';
import type { Runner } from '../../package/inspect.js';
import { buildInfo, gitCommit, packageVersion, writeOutputs, writeSha256Sums, zipApp } from '../../package/outputs.js';
import { makeTempDir, writeFiles } from '../support.js';

function realConfig(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  return loaded.config;
}

function fakeApp(): { dir: string; app: string } {
  const dir = makeTempDir('outputs');
  const app = path.join(dir, 'Product-h-test.app');
  writeFiles(app, { 'Contents/Info.plist': 'plist', 'Contents/MacOS/Product-h-test': '#!/bin/sh\n', 'Contents/Resources/ui/index.html': '<p>ui</p>\n' });
  return { dir, app };
}

test('zipApp：ditto 打的 zip 能解开，文件齐', async () => {
  const { dir, app } = fakeApp();
  const zip = path.join(dir, 'Product-h-test.zip');
  const result = await zipApp({ ditto: realConfig().tools.ditto, app, zip, run });
  assert.deepEqual(result, { ok: true });
  const out = path.join(dir, 'unzipped');
  const unzip = await run(realConfig().tools.ditto, ['-x', '-k', zip, out]);
  assert.equal(unzip.code, 0, unzip.stderr);
  assert.equal(fs.readFileSync(path.join(out, 'Product-h-test.app', 'Contents', 'Resources', 'ui', 'index.html'), 'utf8'), '<p>ui</p>\n');
});

test('zipApp：app 不在，返回问题，不留 zip', async () => {
  const dir = makeTempDir('outputs-missing');
  const zip = path.join(dir, 'x.zip');
  const result = await zipApp({ ditto: realConfig().tools.ditto, app: path.join(dir, '没有.app'), zip, run });
  assert.equal(result.ok, false);
  assert.equal(fs.existsSync(zip), false);
});

test('writeSha256Sums：每行“摘要  文件名”，摘要与文件相符', async () => {
  const dir = makeTempDir('sums');
  writeFiles(dir, { 'a.zip': 'aaa', 'b.json': '{}' });
  const file = await writeSha256Sums(dir, ['a.zip', 'b.json']);
  assert.equal(file, path.join(dir, 'SHA256SUMS'));
  const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n');
  assert.deepEqual(lines, [`${await sha256File(path.join(dir, 'a.zip'))}  a.zip`, `${await sha256File(path.join(dir, 'b.json'))}  b.json`]);
  assert.equal(fs.readFileSync(file, 'utf8').endsWith('\n'), true);
});

test('packageVersion：读 node_modules 里包的版本，没装返回 null', () => {
  assert.equal(packageVersion(repoRoot, 'esbuild'), '0.28.2');
  assert.equal(packageVersion(repoRoot, '没有这个包'), null);
});

test('gitCommit：真仓库里给出短提交号（可带 -dirty）', async () => {
  const commit = await gitCommit({ git: realConfig().tools.git, root: repoRoot, run });
  assert.match(commit ?? '', /^[0-9a-f]{7,}(-dirty)?$/);
});

test('gitCommit：干净、有改动、不是仓库三种情形（用假的 git）', async () => {
  const fake = (head: number, status: string): Runner => async (_command, args) =>
    args.includes('rev-parse') ? { code: head, stdout: head === 0 ? 'abc1234\n' : '', stderr: '' } : { code: 0, stdout: status, stderr: '' };
  const git = '/fake/git';
  assert.equal(await gitCommit({ git, root: 'r', run: fake(0, '') }), 'abc1234');
  assert.equal(await gitCommit({ git, root: 'r', run: fake(0, ' M tools/x.ts\n') }), 'abc1234-dirty');
  assert.equal(await gitCommit({ git, root: 'r', run: fake(128, '') }), null);
});

test('buildInfo：字段齐全，版本取自传入的值', () => {
  const names = appNames(realConfig(), 'h-test');
  assert.ok(names.ok);
  const info = buildInfo({
    config: realConfig(),
    names: names.names,
    mode: 'local',
    electronVersion: '45.2.3',
    nodeVersion: '26.13.0',
    tools: { esbuild: '0.28.2', packager: '20.3.0', fuses: '2.1.3' },
    commit: 'abc1234',
    builtAt: '2026-11-12T01:00:00.000Z',
    fuses: { RunAsNode: 'disabled' },
    app: 'Product-h-test.app',
    zip: 'Product-h-test.zip',
    metafiles: 'metafiles',
    bytes: 123,
  });
  assert.deepEqual(info, {
    schema: 1,
    mode: 'local',
    appName: 'Product-h-test',
    bundleId: 'com.example.product.h-test',
    appVersion: '0.0.0',
    electronVersion: '45.2.3',
    nodeVersion: '26.13.0',
    tools: { esbuild: '0.28.2', packager: '20.3.0', fuses: '2.1.3' },
    commit: 'abc1234',
    builtAt: '2026-11-12T01:00:00.000Z',
    fuses: { RunAsNode: 'disabled' },
    app: 'Product-h-test.app',
    zip: 'Product-h-test.zip',
    metafiles: 'metafiles',
    bytes: 123,
  });
});

test('writeOutputs：zip、SHA256SUMS、build-info.json 都写在 app 旁边，build-info 能读回', async () => {
  const { dir, app } = fakeApp();
  const names = appNames(realConfig(), 'h-test');
  assert.ok(names.ok);
  const result = await writeOutputs({
    root: repoRoot,
    config: realConfig(),
    names: names.names,
    mode: 'local',
    app,
    outDir: dir,
    metafiles: 'metafiles',
    nodeVersion: '26.13.0',
    fuses: { RunAsNode: 'disabled' },
    bytes: 1,
    run,
  });
  assert.ok(result.ok, result.ok ? '' : result.reason);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Product-h-test.app', 'Product-h-test.zip', 'SHA256SUMS', 'build-info.json']);
  const parsed = parseJsonObject('build-info.json', fs.readFileSync(path.join(dir, 'build-info.json'), 'utf8'));
  assert.ok(parsed.ok);
  assert.equal(parsed.doc.value['app'], 'Product-h-test.app');
  assert.ok(isRecord(parsed.doc.value['tools']));
  assert.equal(parsed.doc.value['electronVersion'], '45.2.3');
  const sums = fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8');
  assert.match(sums, /^[0-9a-f]{64} {2}Product-h-test\.zip\n$/);
});
