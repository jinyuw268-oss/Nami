import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { repoRoot } from '../../check/lib/files.js';
import { loadBundleConfig } from '../../package/config.js';
import { curlArguments, curlFetcher, ensureVerifiedFile, sha256File, type Fetcher } from '../../package/download.js';
import { makeTempDir } from '../support.js';

const BYTES = Buffer.from('hello download\n');
const DIGEST = createHash('sha256').update(BYTES).digest('hex');
const URL_OF_FILE = 'https://example.invalid/pkg.bin';

function writing(content: Buffer, urls: string[] = []): Fetcher {
  return async ({ url, output }) => {
    urls.push(url);
    fs.writeFileSync(output, content);
    return { ok: true };
  };
}

function leftovers(dir: string): string[] {
  return fs.readdirSync(dir).sort();
}

test('sha256File 给出文件内容的 SHA-256（小写十六进制）', async () => {
  const dir = makeTempDir('sha');
  fs.writeFileSync(path.join(dir, 'a.bin'), BYTES);
  assert.equal(await sha256File(path.join(dir, 'a.bin')), DIGEST);
});

test('文件已在且摘要相符：不联网，原样留着', async () => {
  const dir = makeTempDir('have');
  const file = path.join(dir, 'pkg.bin');
  fs.writeFileSync(file, BYTES);
  const urls: string[] = [];
  const result = await ensureVerifiedFile({ url: URL_OF_FILE, sha256: DIGEST, file, fetcher: writing(Buffer.from('另一份'), urls) });
  assert.deepEqual(result, { ok: true, file, sha256: DIGEST, downloaded: false });
  assert.deepEqual(urls, []);
  assert.deepEqual(fs.readFileSync(file), BYTES);
});

test('文件已在但摘要不符：删掉重新取，取回相符就用', async () => {
  const dir = makeTempDir('stale');
  const file = path.join(dir, 'pkg.bin');
  fs.writeFileSync(file, 'broken');
  const urls: string[] = [];
  const result = await ensureVerifiedFile({ url: URL_OF_FILE, sha256: DIGEST, file, fetcher: writing(BYTES, urls) });
  assert.equal(result.ok, true);
  assert.deepEqual(urls, [URL_OF_FILE]);
  assert.deepEqual(fs.readFileSync(file), BYTES);
  assert.deepEqual(leftovers(dir), ['pkg.bin']);
});

test('取回的文件摘要不符：目标和半成品都不留，原因里有两个摘要', async () => {
  const dir = makeTempDir('mismatch');
  const file = path.join(dir, 'pkg.bin');
  const wrong = Buffer.from('被换掉的内容');
  const result = await ensureVerifiedFile({ url: URL_OF_FILE, sha256: DIGEST, file, fetcher: writing(wrong) });
  assert.equal(result.ok, false);
  const wrongDigest = createHash('sha256').update(wrong).digest('hex');
  assert.ok(!result.ok && result.reason.includes(wrongDigest) && result.reason.includes(DIGEST), JSON.stringify(result));
  assert.deepEqual(leftovers(dir), []);
});

test('取不下来：不留半成品，原因带上取的人说的话', async () => {
  const dir = makeTempDir('fail');
  const file = path.join(dir, 'sub', 'pkg.bin');
  const failing: Fetcher = async ({ output }) => {
    fs.writeFileSync(output, '半截');
    return { ok: false, reason: '连接被重置' };
  };
  const result = await ensureVerifiedFile({ url: URL_OF_FILE, sha256: DIGEST, file, fetcher: failing });
  assert.ok(!result.ok && result.reason.includes('连接被重置') && result.reason.includes(URL_OF_FILE), JSON.stringify(result));
  assert.deepEqual(leftovers(path.dirname(file)), []);
});

test('取成功：目录自动建好，目标在，没有 .part', async () => {
  const dir = makeTempDir('ok');
  const file = path.join(dir, 'a', 'b', 'pkg.bin');
  const result = await ensureVerifiedFile({ url: URL_OF_FILE, sha256: DIGEST, file, fetcher: writing(BYTES) });
  assert.deepEqual(result, { ok: true, file, sha256: DIGEST, downloaded: true });
  assert.deepEqual(leftovers(path.dirname(file)), ['pkg.bin']);
});

test('取的人说成功却没写出文件：当作失败', async () => {
  const dir = makeTempDir('nofile');
  const file = path.join(dir, 'pkg.bin');
  const result = await ensureVerifiedFile({ url: URL_OF_FILE, sha256: DIGEST, file, fetcher: async () => ({ ok: true }) });
  assert.equal(result.ok, false);
  assert.deepEqual(leftovers(dir), []);
});

test('curl 的参数：不读 curlrc、只许 https、失败就报错、输出到半成品、网址在最后', () => {
  const args = curlArguments({ url: URL_OF_FILE, output: 'out.part' }, 'https');
  assert.equal(args[0], '-q');
  for (const flag of ['--fail', '--location', '--silent', '--show-error']) assert.ok(args.includes(flag), flag);
  assert.deepEqual(args.slice(args.indexOf('--proto'), args.indexOf('--proto') + 2), ['--proto', '=https']);
  assert.deepEqual(args.slice(args.indexOf('--proto-redir'), args.indexOf('--proto-redir') + 2), ['--proto-redir', '=https']);
  assert.deepEqual(args.slice(args.indexOf('--tlsv1.2'), args.indexOf('--tlsv1.2') + 1), ['--tlsv1.2']);
  assert.deepEqual(args.slice(args.indexOf('--output'), args.indexOf('--output') + 2), ['--output', 'out.part']);
  assert.equal(args.at(-1), URL_OF_FILE);
  assert.ok(curlArguments({ url: URL_OF_FILE, output: 'o' }, 'http').includes('=http'));
});

test('真的 curl 从回环服务器取文件：内容一致；404 当失败，什么都不留', async () => {
  const loaded = loadBundleConfig(repoRoot);
  assert.ok(loaded.ok, JSON.stringify(loaded));
  const server = http.createServer((request, response) => {
    if (request.url === '/pkg.bin') {
      response.writeHead(200, { 'content-type': 'application/octet-stream' });
      response.end(BYTES);
    } else {
      response.writeHead(404);
      response.end('没有');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    const fetcher = curlFetcher({ curl: loaded.config.tools.curl, protocols: 'http' });
    const dir = makeTempDir('curl');
    const good = await ensureVerifiedFile({ url: `http://127.0.0.1:${port}/pkg.bin`, sha256: DIGEST, file: path.join(dir, 'good', 'pkg.bin'), fetcher });
    assert.equal(good.ok, true, JSON.stringify(good));
    const bad = await ensureVerifiedFile({ url: `http://127.0.0.1:${port}/nope.bin`, sha256: DIGEST, file: path.join(dir, 'bad', 'nope.bin'), fetcher });
    assert.ok(!bad.ok && bad.reason.includes('22'), JSON.stringify(bad));
    assert.deepEqual(leftovers(path.join(dir, 'bad')), []);
    // Default only https: Same address, default withdrawal to be rejected
    const refused = await ensureVerifiedFile({ url: `http://127.0.0.1:${port}/pkg.bin`, sha256: DIGEST, file: path.join(dir, 'plain', 'pkg.bin'), fetcher: curlFetcher({ curl: loaded.config.tools.curl }) });
    assert.equal(refused.ok, false);
    assert.deepEqual(leftovers(path.join(dir, 'plain')), []);
  } finally {
    server.close();
  }
});
