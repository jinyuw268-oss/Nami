import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { loadBundleConfig, type BundleConfig } from '../../package/config.js';
import type { Fetcher } from '../../package/download.js';
import { run } from '../../package/exec.js';
import { createSetupStep, ensureNodeArchive, extractMembers, resolveNodeRuntime } from '../../setup/node-runtime.js';
import { makeTempDir, writeFiles } from '../support.js';

const FILE = 'node-v1.2.3-darwin-arm64.tar.gz';
const TOP = 'node-v1.2.3-darwin-arm64';

function realConfig(): BundleConfig {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  return loaded.config;
}

// Really?tar Make a little compression bag: bin/node, LICENSE And there's another file that shouldn't be taken out.
async function makeArchive(): Promise<{ archive: string; digest: string }> {
  const source = makeTempDir('node-src');
  writeFiles(source, { [`${TOP}/bin/node`]: '假的 node\n', [`${TOP}/LICENSE`]: '许可证\n', [`${TOP}/other.txt`]: '别的\n' });
  fs.chmodSync(path.join(source, TOP, 'bin', 'node'), 0o755);
  const archive = path.join(makeTempDir('node-archive'), FILE);
  const made = await run(realConfig().tools.tar, ['-czf', archive, '-C', source, TOP]);
  assert.equal(made.code, 0, made.stderr);
  return { archive, digest: createHash('sha256').update(fs.readFileSync(archive)).digest('hex') };
}

function runtimeJson(over: { sha256?: string; target?: string; baseUrl?: string | null } = {}): string {
  const target = over.target ?? 'darwin-arm64';
  return `${JSON.stringify({
    version: '1.2.3',
    ...(over.baseUrl === null ? {} : { baseUrl: over.baseUrl ?? 'https://nodejs.invalid/dist/v1.2.3/' }),
    targets: { [target]: { file: FILE, sha256: over.sha256 ?? 'a'.repeat(64) } },
  })}\n`;
}

function fakeRoot(label: string, json: string): string {
  const root = makeTempDir(label);
  writeFiles(root, { 'packaging/node-runtime.json': json });
  fs.mkdirSync(path.join(root, 'packaging', 'macos'), { recursive: true });
  fs.copyFileSync(path.join(repoRoot, 'packaging', 'macos', 'bundle.json'), path.join(root, 'packaging', 'macos', 'bundle.json'));
  return root;
}

test('读真的 packaging/node-runtime.json：版本、地址、摘要、要取的成员', () => {
  assert.deepEqual(resolveNodeRuntime(repoRoot), {
    ok: true,
    runtime: {
      version: '26.13.0',
      target: 'darwin-arm64',
      file: 'node-v26.13.0-darwin-arm64.tar.gz',
      url: 'https://nodejs.org/dist/v26.13.0/node-v26.13.0-darwin-arm64.tar.gz',
      sha256: 'd38bd5e5a2ddce6bbb5ce45e46e208337da4d51fffe611e567fd32073d6439f6',
      member: 'node-v26.13.0-darwin-arm64/bin/node',
      licenseMember: 'node-v26.13.0-darwin-arm64/LICENSE',
    },
  });
});

const BROKEN: readonly (readonly [string, Parameters<typeof runtimeJson>[0], RegExp])[] = [
  ['没有 darwin-arm64 这个目标', { target: 'linux-x64' }, /darwin-arm64/],
  ['摘要不是 64 位小写十六进制', { sha256: 'ABC' }, /sha256/],
  ['没有 baseUrl', { baseUrl: null }, /baseUrl/],
  ['baseUrl 不是以 / 结尾的 https 地址', { baseUrl: 'http://nodejs.invalid/dist' }, /baseUrl/],
];

for (const [name, over, expected] of BROKEN) {
  test(`解析失败：${name}`, () => {
    const result = resolveNodeRuntime(fakeRoot('node-broken', runtimeJson(over)));
    assert.ok(!result.ok && expected.test(result.reason), JSON.stringify(result));
  });
}

test('文件不在或不是 JSON：解析失败，不抛错', () => {
  const result = resolveNodeRuntime(makeTempDir('node-nofile'));
  assert.ok(!result.ok && /node-runtime\.json/.test(result.reason), JSON.stringify(result));
});

test('extractMembers 只取指定的成员，放到指定的位置，保留可执行位，临时目录不留', async () => {
  const { archive } = await makeArchive();
  const out = makeTempDir('node-out');
  const scratch = path.join(out, '.scratch');
  const result = await extractMembers({
    tar: realConfig().tools.tar,
    archive,
    extractions: [{ member: `${TOP}/bin/node`, dest: path.join(out, 'node', 'bin', 'node') }, { member: `${TOP}/LICENSE`, dest: path.join(out, 'licenses', 'node.LICENSE') }],
    scratch,
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(fs.readFileSync(path.join(out, 'node', 'bin', 'node'), 'utf8'), '假的 node\n');
  assert.equal(fs.readFileSync(path.join(out, 'licenses', 'node.LICENSE'), 'utf8'), '许可证\n');
  assert.ok((fs.statSync(path.join(out, 'node', 'bin', 'node')).mode & 0o111) !== 0, 'bin/node 要有可执行位');
  assert.deepEqual(fs.readdirSync(out).sort(), ['licenses', 'node']);
});

test('extractMembers：成员不在压缩包里就失败，什么都不留', async () => {
  const { archive } = await makeArchive();
  const out = makeTempDir('node-out-missing');
  const result = await extractMembers({ tar: realConfig().tools.tar, archive, extractions: [{ member: `${TOP}/bin/不存在`, dest: path.join(out, 'x') }], scratch: path.join(out, '.scratch') });
  assert.equal(result.ok, false);
  assert.deepEqual(fs.readdirSync(out), []);
});

test('ensureNodeArchive：按配置的地址取到下载目录，已有就不再取，摘要不符删掉不留', async () => {
  const { archive, digest } = await makeArchive();
  const bytes = fs.readFileSync(archive);
  const root = fakeRoot('node-ensure', runtimeJson({ sha256: digest }));
  const urls: string[] = [];
  const fetcher: Fetcher = async ({ url, output }) => {
    urls.push(url);
    fs.writeFileSync(output, bytes);
    return { ok: true };
  };
  const downloadDir = path.join(root, 'dl');
  const first = await ensureNodeArchive({ root, downloadDir, fetcher });
  assert.ok(first.ok && first.downloaded && first.archive === path.join(downloadDir, FILE), JSON.stringify(first));
  assert.deepEqual(urls, [`https://nodejs.invalid/dist/v1.2.3/${FILE}`]);
  const second = await ensureNodeArchive({ root, downloadDir, fetcher });
  assert.ok(second.ok && !second.downloaded && urls.length === 1);
  const bad = fakeRoot('node-ensure-bad', runtimeJson({ sha256: 'b'.repeat(64) }));
  const refused = await ensureNodeArchive({ root: bad, downloadDir: path.join(bad, 'dl'), fetcher });
  assert.ok(!refused.ok && refused.reason.includes('已删除'), JSON.stringify(refused));
  assert.deepEqual(fs.readdirSync(path.join(bad, 'dl')), []);
});

test('取 Node 这一步：成功说明摘要相符，失败说明原因', async () => {
  const { archive, digest } = await makeArchive();
  const bytes = fs.readFileSync(archive);
  const fetcher: Fetcher = async ({ output }) => {
    fs.writeFileSync(output, bytes);
    return { ok: true };
  };
  const step = createSetupStep({ fetcherFor: () => fetcher });
  assert.equal(step.name, 'node-runtime');
  const root = fakeRoot('node-step', runtimeJson({ sha256: digest }));
  const lines: string[] = [];
  const good = await step.run({ root, downloadDir: path.join(root, 'dl'), log: (line) => lines.push(line) });
  assert.ok(good.ok && good.detail.includes(FILE) && good.detail.includes(digest.slice(0, 8)), JSON.stringify(good));
  const broken = fakeRoot('node-step-bad', runtimeJson({ sha256: 'c'.repeat(64) }));
  const bad = await step.run({ root: broken, downloadDir: path.join(broken, 'dl'), log: () => undefined });
  assert.equal(bad.ok, false);
});
