// 08 Section 6.2 static.get: read-only --ui-dir to directory; path set, no directory, no symbol link; unknown path returned without extension index.html;with 2.2 CSP.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '@product/testkit';
import { PAGE_CSP, Pages, type ApiResponse, type Outcome } from '../src/index.js';
import { dispatchHarness, request } from './fake-host.js';

const INDEX = '<!doctype html><title>登录</title>';
const SCRIPT = 'console.log(1)';

function uiDir(): { dir: string; outside: string } {
  const root = tempDir('gateway-pages');
  const dir = path.join(root, 'ui');
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), INDEX);
  fs.writeFileSync(path.join(dir, 'assets', 'index-3f9a1c2b.js'), SCRIPT);
  fs.writeFileSync(path.join(dir, 'assets', 'notes.bin'), 'x');
  fs.writeFileSync(path.join(dir, '.env'), 'NOT_A_PAGE=1');
  const outside = path.join(root, 'secret.txt');
  fs.writeFileSync(outside, 'outside');
  fs.symlinkSync(outside, path.join(dir, 'assets', 'link.js'));
  return { dir, outside };
}

function text(response: ApiResponse): string {
  return response.bytes === undefined ? '' : new TextDecoder().decode(response.bytes);
}

function codeOf(response: ApiResponse): string {
  const body = response.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return '';
  const error = body['error'];
  return error !== null && typeof error === 'object' && !Array.isArray(error) && typeof error['code'] === 'string' ? error['code'] : '';
}

test('[E-14] static.get：/ 和无扩展名的页面内路由回 index.html，不缓存；带哈希的资源长期缓存；都带 08 第 2.2 节的 CSP 和 nosniff', async () => {
  const pages = new Pages({ dir: uiDir().dir });
  const index = await pages.serve('/');
  assert.deepEqual([index.status, text(index), index.headers['Content-Type'], index.headers['Cache-Control']], [200, INDEX, 'text/html; charset=utf-8', 'no-store']);
  assert.equal(index.headers['Content-Security-Policy'], PAGE_CSP);
  assert.equal(index.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(index.headers['Content-Length'], String(Buffer.byteLength(INDEX)));
  assert.equal(text(await pages.serve('/tasks/tsk_01ARYZ6S41TSV4RRFFQ69G5FAV')), INDEX);
  const script = await pages.serve('/assets/index-3f9a1c2b.js');
  assert.deepEqual([script.status, text(script), script.headers['Content-Type']], [200, SCRIPT, 'text/javascript; charset=utf-8']);
  assert.equal(script.headers['Cache-Control'], 'public, max-age=31536000, immutable');
  assert.equal(script.headers['Content-Security-Policy'], PAGE_CSP);
});

test('[Z-487] 页面的 CSP 不放开内联样式：style-src 只有 self（V-07-4 实测界面不需要 unsafe-inline）', () => {
  const directives = new Map(PAGE_CSP.split(';').map((part) => part.trim().split(/\s+/)).map(([name = '', ...values]) => [name, values]));
  assert.deepEqual(directives.get('style-src'), ["'self'"]);
  assert.equal(PAGE_CSP.includes("'unsafe-inline'"), false);
  assert.deepEqual(directives.get('script-src'), ["'self'"]);
});

test('[E-14] static.get：出目录、符号链接、点开头的文件、不认识的类型、带扩展名的不存在路径都 404，不回退到 index.html', async () => {
  const pages = new Pages({ dir: uiDir().dir });
  for (const probe of ['/../secret.txt', '/assets/%2e%2e/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/assets/link.js', '/.env', '/assets/notes.bin', '/assets/missing.js', '/a%00b', '/%E0%A4%A']) {
    const response = await pages.serve(probe);
    assert.deepEqual([response.status, codeOf(response)], [404, 'not_found'], probe);
    assert.equal(response.bytes, undefined, probe);
  }
});

test('[E-14] 经过分发：GET / 不要凭据就回页面；HEAD 同样的头；/api/ 下没登记的路径不回退到页面；没给页面目录时 static.get 回 501', async () => {
  const h = dispatchHarness({ pages: new Pages({ dir: uiDir().dir }) });
  const page = (outcome: Outcome): ApiResponse => {
    if (outcome.kind !== 'response') throw new Error('应是普通响应');
    return outcome.response;
  };
  const got = page(await h.dispatcher.handle(request('GET', '/')));
  assert.deepEqual([got.status, text(got)], [200, INDEX]);
  const head = page(await h.dispatcher.handle(request('HEAD', '/')));
  assert.deepEqual([head.status, head.headers['Content-Length'], head.headers['Content-Security-Policy']], [200, String(Buffer.byteLength(INDEX)), PAGE_CSP]);
  assert.equal(page(await h.dispatcher.handle(request('GET', '/api/v1/nope'))).status, 401);
  const bare = dispatchHarness();
  assert.equal(page(await bare.dispatcher.handle(request('GET', '/'))).status, 501);
  assert.deepEqual(h.host.calls, []);
});
