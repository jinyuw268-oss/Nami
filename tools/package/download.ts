// Download and check the summary (11 Section 1.2)setup Line one: mirrors are not credible, only in advance.SHA-256
// The summary of the document retrieved is deleted if it is not in conformity with the procedure, and the summary of the document already in place is not in accordance with or...curl) to create fungible parameters and test them for fakes.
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

// -q Play the first one: unread user ~/..curlrc There may be some kind of off-checking options.https (Includes jumping), TLS 1.2 A.M.
// HTTP Error failed, intermittent network retried 3 times less than 1 minute KB/s Just give up.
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
  // Semi-finished process numbers: several lines take the same file without stepping on each other; renames are atoms, and whoever changes name wins is checked.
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
