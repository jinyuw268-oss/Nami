// 附带进应用的 Node（11 第 9.3 节第 4 步，00 D-01）：按 packaging/node-runtime.json 取官方压缩包并核对 SHA-256，
// 摘要不符即停；打包时只从压缩包里取 bin/node 与 LICENSE（extractMembers）。同一个模块既供 npm run setup（setupStep），也供打包流水线。
import fs from 'node:fs';
import path from 'node:path';
import { isRecord, readJsonFile, type JsonRecord } from '../check/lib/json.js';
import { loadBundleConfig, TARGET, type BundleConfig } from '../package/config.js';
import { curlFetcher, ensureVerifiedFile, type Fetcher } from '../package/download.js';
import { run } from '../package/exec.js';
import type { SetupStep } from './index.js';

const RUNTIME_FILE = 'packaging/node-runtime.json';

export interface NodeRuntime { version: string; target: string; file: string; url: string; sha256: string; member: string; licenseMember: string }
export type ResolveNodeResult = { ok: true; runtime: NodeRuntime } | { ok: false; reason: string };
export type EnsureNodeResult = { ok: true; runtime: NodeRuntime; archive: string; downloaded: boolean } | { ok: false; reason: string };

export function resolveNodeRuntime(root: string, target: string = TARGET): ResolveNodeResult {
  let doc: JsonRecord;
  try {
    doc = readJsonFile(root, RUNTIME_FILE).value;
  } catch (error) {
    // 预期失败：文件不在或不是合法的 JSON，把原因交给调用方。
    return { ok: false, reason: `读不了 ${RUNTIME_FILE}：${error instanceof Error ? error.message : String(error)}` };
  }
  const fail = (reason: string): ResolveNodeResult => ({ ok: false, reason: `${RUNTIME_FILE} 里${reason}` });
  const { version, baseUrl, targets } = doc;
  if (typeof version !== 'string' || version === '') return fail('没有 version');
  if (typeof baseUrl !== 'string' || !/^https:\/\/\S+\/$/.test(baseUrl)) return fail('baseUrl 要是以 / 结尾的 https 地址');
  const entry = isRecord(targets) ? targets[target] : undefined;
  if (!isRecord(entry)) return fail(`targets 里没有 ${target}`);
  const { file, sha256 } = entry;
  if (typeof file !== 'string' || !file.endsWith('.tar.gz')) return fail(`targets.${target}.file 要是 .tar.gz 的文件名`);
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return fail(`targets.${target}.sha256 要是 64 位小写十六进制`);
  const top = file.slice(0, -'.tar.gz'.length);
  return { ok: true, runtime: { version, target, file, url: `${baseUrl}${file}`, sha256, member: `${top}/bin/node`, licenseMember: `${top}/LICENSE` } };
}

export async function ensureNodeArchive(options: { root: string; downloadDir: string; fetcher: Fetcher; log?: (line: string) => void; target?: string }): Promise<EnsureNodeResult> {
  const resolved = resolveNodeRuntime(options.root, options.target);
  if (!resolved.ok) return resolved;
  const { runtime } = resolved;
  const request = { url: runtime.url, sha256: runtime.sha256, file: path.join(options.downloadDir, runtime.file), fetcher: options.fetcher };
  const ensured = await ensureVerifiedFile(options.log === undefined ? request : { ...request, log: options.log });
  return ensured.ok ? { ok: true, runtime, archive: ensured.file, downloaded: ensured.downloaded } : { ok: false, reason: ensured.reason };
}

export interface Extraction { member: string; dest: string }

// 只从压缩包里取指定的成员：先解到 scratch（调用方给的私有目录），再各自改名到目标位置；scratch 无论成败都删掉。
export async function extractMembers(options: { tar: string; archive: string; extractions: readonly Extraction[]; scratch: string }): Promise<{ ok: true } | { ok: false; reason: string }> {
  const { tar, archive, extractions, scratch } = options;
  fs.mkdirSync(scratch, { recursive: true });
  try {
    const result = await run(tar, ['-xf', archive, '-C', scratch, ...extractions.map((item) => item.member)]);
    if (result.code !== 0) return { ok: false, reason: `从 ${path.basename(archive)} 取成员失败（tar 退出码 ${result.code}）：${result.stderr.trim()}` };
    for (const { member, dest } of extractions) {
      const extracted = path.join(scratch, member);
      if (!fs.existsSync(extracted)) return { ok: false, reason: `${path.basename(archive)} 里没有 ${member}` };
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(extracted, dest);
    }
    return { ok: true };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

export function createSetupStep(options: { fetcherFor(config: BundleConfig): Fetcher }): SetupStep {
  return {
    name: 'node-runtime',
    async run(context) {
      const loaded = loadBundleConfig(context.root);
      if (!loaded.ok) return { ok: false, detail: `bundle.json 有问题：${loaded.problems.join('；')}` };
      const result = await ensureNodeArchive({ root: context.root, downloadDir: context.downloadDir, fetcher: options.fetcherFor(loaded.config), log: context.log });
      if (!result.ok) return { ok: false, detail: result.reason };
      return { ok: true, detail: `${result.downloaded ? '已下载' : '已有'} ${result.archive}，SHA-256 相符（${result.runtime.sha256.slice(0, 8)}…）` };
    },
  };
}

export const setupStep: SetupStep = createSetupStep({ fetcherFor: (config) => curlFetcher({ curl: config.tools.curl }) });
