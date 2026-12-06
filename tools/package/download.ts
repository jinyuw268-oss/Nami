// 下载并核对摘要（11 第 1.2 节 setup 一行）：镜像不可信，只信事先知道的 SHA-256
// 取回的文件摘要不符就删掉、不留，已有的文件摘要不符也不用。取的办法（curl）做成可替换的参数，测试用假的。
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { run } from './exec.js';

export interface FetchRequest { url: string; output: string }
export type FetchResult = { ok: true } | { ok: false; reason: string };
export type Fetcher = (request: FetchRequest) => Promise<FetchResult>;

export interface EnsureRequest { url: string; sha256: string; file: string; fetcher: Fetcher; log?: (line: string) => void }
export type EnsureResult = { ok: true; file: string; sha256: string; downloaded: boolean } | { ok: false; reason: string };

export async function sha256File(file: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest('hex');
}

// -q 放第一个：不读用户的 ~/.curlrc（里面可能有关掉校验之类的选项）。仅 https（含跳转）、TLS 1.2 起、
// HTTP 错误当失败、断断续续的网络重试 3 次、一分钟低于 1 KB/s 就放弃。
export function curlArguments(request: FetchRequest, protocols: 'https' | 'http'): string[] {
  return [
    '-q', '--fail', '--location', '--silent', '--show-error',
    '--proto', `=${protocols}`, '--proto-redir', `=${protocols}`, '--tlsv1.2',
    '--retry', '3', '--retry-delay', '2', '--connect-timeout', '30', '--speed-limit', '1024', '--speed-time', '60',
    '--output', request.output, request.url,
  ];
}

export function curlFetcher(options: { curl: string; protocols?: 'https' | 'http' }): Fetcher {
  return async (request) => {
    const result = await run(options.curl, curlArguments(request, options.protocols ?? 'https'));
    return result.code === 0 ? { ok: true } : { ok: false, reason: `curl 退出码 ${result.code}：${result.stderr.trim()}` };
  };
}

export async function ensureVerifiedFile(request: EnsureRequest): Promise<EnsureResult> {
  const { url, sha256, file, fetcher } = request;
  const log = request.log ?? ((): void => undefined);
  if (fs.existsSync(file)) {
    const actual = await sha256File(file);
    if (actual === sha256) return { ok: true, file, sha256, downloaded: false };
    log(`${file} 的 SHA-256 是 ${actual}，应为 ${sha256}；删掉重取`);
    fs.rmSync(file, { force: true });
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 半成品带进程号：几条线同时取同一个文件时互不踩；改名是原子的，谁后改名谁赢，内容都是核对过的。
  const part = `${file}.${process.pid}.part`;
  fs.rmSync(part, { force: true });
  log(`下载 ${url}`);
  const fetched = await fetcher({ url, output: part });
  if (!fetched.ok || !fs.existsSync(part)) {
    fs.rmSync(part, { force: true });
    return { ok: false, reason: `下载 ${url} 失败：${fetched.ok ? '取的人说成功，却没有写出文件' : fetched.reason}` };
  }
  const actual = await sha256File(part);
  if (actual !== sha256) {
    fs.rmSync(part, { force: true });
    return { ok: false, reason: `${url} 给的文件 SHA-256 是 ${actual}，应为 ${sha256}；已删除，停下，不要用` };
  }
  fs.renameSync(part, file);
  return { ok: true, file, sha256, downloaded: true };
}
