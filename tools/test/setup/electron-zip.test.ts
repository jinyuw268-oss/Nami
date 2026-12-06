import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { isRecord, readJsonFile } from '../../check/lib/json.js';
import type { Fetcher } from '../../package/download.js';
import { createSetupStep } from '../../setup/electron-zip.js';
import { makeTempDir, writeFiles } from '../support.js';

const BYTES = Buffer.from('假的 electron 压缩包');
const DIGEST = createHash('sha256').update(BYTES).digest('hex');
const FILE = 'electron-v45.2.3-darwin-arm64.zip';

// Fake warehouse: root package.json It's loaded.electron The bag. It's a fake summary.bundle.json.
function fakeRoot(label: string): string {
  const root = makeTempDir(label);
  const bundle = readJsonFile(repoRoot, 'packaging/macos/bundle.json').value;
  const electron = bundle['electron'];
  writeFiles(root, {
    'package.json': `${JSON.stringify({ devDependencies: { electron: '45.2.3' } })}\n`,
    'node_modules/electron/package.json': `${JSON.stringify({ version: '45.2.3' })}\n`,
    'node_modules/electron/checksums.json': `${JSON.stringify({ [FILE]: DIGEST })}\n`,
    'packaging/macos/bundle.json': `${JSON.stringify({ ...bundle, electron: { ...(isRecord(electron) ? electron : {}), zipSha256: DIGEST } })}\n`,
  });
  return root;
}

test('取 Electron 这一步：成功说明摘要相符；镜像给的内容不符就失败', async () => {
  const good: Fetcher = async ({ output }) => {
    fs.writeFileSync(output, BYTES);
    return { ok: true };
  };
  const step = createSetupStep({ fetcherFor: () => good });
  assert.equal(step.name, 'electron-zip');
  const root = fakeRoot('electron-step');
  const first = await step.run({ root, downloadDir: path.join(root, 'dl'), log: () => undefined });
  assert.ok(first.ok && first.detail.includes(FILE) && first.detail.includes(DIGEST.slice(0, 8)), JSON.stringify(first));
  const tampered: Fetcher = async ({ output }) => {
    fs.writeFileSync(output, '被换掉的内容');
    return { ok: true };
  };
  const other = fakeRoot('electron-step-bad');
  const bad = await createSetupStep({ fetcherFor: () => tampered }).run({ root: other, downloadDir: path.join(other, 'dl'), log: () => undefined });
  assert.ok(!bad.ok && bad.detail.includes('已删除'), JSON.stringify(bad));
});

test('取 Electron 这一步：bundle.json 读不了就失败并说明', async () => {
  const root = makeTempDir('electron-step-noconfig');
  const result = await createSetupStep({ fetcherFor: () => async () => ({ ok: true }) }).run({ root, downloadDir: path.join(root, 'dl'), log: () => undefined });
  assert.ok(!result.ok && result.detail.includes('bundle.json'), JSON.stringify(result));
});
