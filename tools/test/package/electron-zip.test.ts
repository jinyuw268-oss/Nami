import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { loadBundleConfig, type BundleConfig } from '../../package/config.js';
import type { Fetcher } from '../../package/download.js';
import { ensureElectronZip, resolveElectronZip } from '../../package/electron-zip.js';
import { makeTempDir, writeFiles } from '../support.js';

const ZIP_BYTES = Buffer.from('假的 electron 压缩包');
const ZIP_DIGEST = createHash('sha256').update(ZIP_BYTES).digest('hex');
const FILE_NAME = 'electron-v45.2.3-darwin-arm64.zip';

function realConfig(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  return loaded.config;
}

// Fake warehouse: root package.json It's loaded.electron Pack it with it.checksums.json.
function fakeRepo(label: string, over: { declared?: string; installed?: string; checksums?: Record<string, string> | null } = {}): { root: string; config: BundleConfig } {
  const root = makeTempDir(label);
  writeFiles(root, {
    'package.json': `${JSON.stringify({ devDependencies: { electron: over.declared ?? '45.2.3' } })}\n`,
    'node_modules/electron/package.json': `${JSON.stringify({ name: 'electron', version: over.installed ?? '45.2.3' })}\n`,
  });
  if (over.checksums !== null) writeFiles(root, { 'node_modules/electron/checksums.json': `${JSON.stringify(over.checksums ?? { [FILE_NAME]: ZIP_DIGEST })}\n` });
  const base = realConfig();
  return { root, config: { ...base, electron: { ...base.electron, zipSha256: ZIP_DIGEST } } };
}

test('文件名、地址、摘要和落点：版本取根 package.json，摘要取 electron 包的 checksums.json，地址是镜像加版本目录', () => {
  const { root, config } = fakeRepo('electron-resolve');
  const result = resolveElectronZip({ root, config, downloadDir: path.join(root, 'dl') });
  assert.deepEqual(result, {
    ok: true,
    zip: {
      version: '45.2.3',
      fileName: FILE_NAME,
      url: `https://cdn.npmmirror.com/binaries/electron/v45.2.3/${FILE_NAME}`,
      sha256: ZIP_DIGEST,
      file: path.join(root, 'dl', 'electron-v45.2.3', FILE_NAME),
    },
  });
});

test('仓库里 bundle.json 记的压缩包摘要，和装着的 electron 包的 checksums.json 一致', () => {
  const result = resolveElectronZip({ root: repoRoot, config: realConfig(), downloadDir: path.join(makeTempDir('electron-real'), 'dl') });
  assert.ok(result.ok, JSON.stringify(result));
  assert.equal(result.zip.version, '45.2.3');
});

const BROKEN: readonly (readonly [string, Parameters<typeof fakeRepo>[1], RegExp])[] = [
  ['根 package.json 写的不是精确版本', { declared: '^45.2.3' }, /精确版本/],
  ['已装的 electron 版本和 package.json 不同', { installed: '45.3.0' }, /45\.3\.0.*45\.2\.3|45\.2\.3.*45\.3\.0/],
  ['没有 checksums.json（没装 electron 包）', { checksums: null }, /npm ci/],
  ['checksums.json 里没有这个文件', { checksums: { 'electron-v1.0.0-darwin-arm64.zip': ZIP_DIGEST } }, new RegExp(FILE_NAME)],
  ['bundle.json 记的摘要和 checksums.json 对不上', { checksums: { [FILE_NAME]: 'a'.repeat(64) } }, /不一致/],
];

for (const [name, over, expected] of BROKEN) {
  test(`解析失败：${name}`, () => {
    const { root, config } = fakeRepo('electron-broken', over);
    const result = resolveElectronZip({ root, config, downloadDir: path.join(root, 'dl') });
    assert.ok(!result.ok && expected.test(result.reason), JSON.stringify(result));
  });
}

test('没有已装的 electron 包：说明先 npm ci，不抛错', () => {
  const root = makeTempDir('electron-none');
  writeFiles(root, { 'package.json': `${JSON.stringify({ devDependencies: { electron: '45.2.3' } })}\n` });
  const result = resolveElectronZip({ root, config: realConfig(), downloadDir: path.join(root, 'dl') });
  assert.ok(!result.ok && /npm ci/.test(result.reason), JSON.stringify(result));
});

test('ensureElectronZip：按镜像地址取，摘要相符才留下', async () => {
  const { root, config } = fakeRepo('electron-ensure');
  const urls: string[] = [];
  const fetcher: Fetcher = async ({ url, output }) => {
    urls.push(url);
    fs.writeFileSync(output, ZIP_BYTES);
    return { ok: true };
  };
  const result = await ensureElectronZip({ root, config, downloadDir: path.join(root, 'dl'), fetcher });
  assert.ok(result.ok, JSON.stringify(result));
  assert.equal(result.downloaded, true);
  assert.deepEqual(urls, [`https://cdn.npmmirror.com/binaries/electron/v45.2.3/${FILE_NAME}`]);
  assert.deepEqual(fs.readFileSync(result.zip.file), ZIP_BYTES);
  const again = await ensureElectronZip({ root, config, downloadDir: path.join(root, 'dl'), fetcher });
  assert.ok(again.ok && !again.downloaded && urls.length === 1);
});

test('ensureElectronZip：镜像给的内容摘要不符，删掉、不留、报失败', async () => {
  const { root, config } = fakeRepo('electron-tampered');
  const fetcher: Fetcher = async ({ output }) => {
    fs.writeFileSync(output, '被换掉的内容');
    return { ok: true };
  };
  const result = await ensureElectronZip({ root, config, downloadDir: path.join(root, 'dl'), fetcher });
  assert.ok(!result.ok && result.reason.includes('已删除'), JSON.stringify(result));
  assert.deepEqual(fs.readdirSync(path.join(root, 'dl', 'electron-v45.2.3')), []);
});
