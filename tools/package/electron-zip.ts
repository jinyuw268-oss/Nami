// Electron Condensed packs (11 § 1.2)setup Line 1: Text to root package.json (Exact version) check installed electron Package
// - I'm not sure.checksums.json (locking file)integrity Make sure it's not replaced.bundle.json the ratio of the graphs;
// Compressor Package From npmmirror The binary mirror is not credible, it's only a summary.
import path from 'node:path';
import { isRecord, readJsonFile, type JsonRecord } from '../check/lib/json.js';
import { TARGET, type BundleConfig } from './config.js';
import { ensureVerifiedFile, type Fetcher } from './download.js';

export interface ElectronZip { version: string; fileName: string; url: string; sha256: string; file: string }
export type ResolveResult = { ok: true; zip: ElectronZip } | { ok: false; reason: string };
export type EnsureElectronResult = { ok: true; zip: ElectronZip; downloaded: boolean } | { ok: false; reason: string };

function read(root: string, file: string): { ok: true; value: JsonRecord } | { ok: false; reason: string } {
  try {
    return { ok: true, value: readJsonFile(root, file).value };
  } catch (error) {
    // Expected failure: absence of document (not installed)electron♪ I'm not legal ♪JSON Give it to the caller.
    return { ok: false, reason: `读不了 ${file}：${error instanceof Error ? error.message : String(error)}；先运行 npm ci` };
  }
}

export function resolveElectronZip(options: { root: string; config: BundleConfig; downloadDir: string }): ResolveResult {
  const { root, config, downloadDir } = options;
  const manifest = read(root, 'package.json');
  if (!manifest.ok) return manifest;
  const dev = manifest.value['devDependencies'];
  const version = isRecord(dev) ? dev['electron'] : undefined;
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return { ok: false, reason: '根 package.json 的 devDependencies 里 electron 要写精确版本（11 第 1.1 节）' };
  const installed = read(root, 'node_modules/electron/package.json');
  if (!installed.ok) return installed;
  if (installed.value['version'] !== version) return { ok: false, reason: `node_modules 里的 electron 是 ${String(installed.value['version'])}，package.json 锁的是 ${version}；运行 npm ci` };
  const checksums = read(root, 'node_modules/electron/checksums.json');
  if (!checksums.ok) return checksums;
  const fileName = `electron-v${version}-${TARGET}.zip`;
  const sha256 = checksums.value[fileName];
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return { ok: false, reason: `electron 包的 checksums.json 里没有 ${fileName} 的摘要` };
  if (sha256 !== config.electron.zipSha256) {
    return { ok: false, reason: `bundle.json 记的摘要 ${config.electron.zipSha256} 与 electron 包的 checksums.json 给的 ${sha256} 不一致；换 Electron 版本时两处一起改` };
  }
  return { ok: true, zip: { version, fileName, url: `${config.electron.mirror}v${version}/${fileName}`, sha256, file: path.join(downloadDir, `electron-v${version}`, fileName) } };
}

export async function ensureElectronZip(options: { root: string; config: BundleConfig; downloadDir: string; fetcher: Fetcher; log?: (line: string) => void }): Promise<EnsureElectronResult> {
  const resolved = resolveElectronZip(options);
  if (!resolved.ok) return resolved;
  const { zip } = resolved;
  const request = { url: zip.url, sha256: zip.sha256, file: zip.file, fetcher: options.fetcher };
  const ensured = await ensureVerifiedFile(options.log === undefined ? request : { ...request, log: options.log });
  return ensured.ok ? { ok: true, zip, downloaded: ensured.downloaded } : { ok: false, reason: ensured.reason };
}
