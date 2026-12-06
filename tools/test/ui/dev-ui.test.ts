import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { apiErrorBody, parseJson } from '@product/protocol';
import { previewResponse, startPreview, PREVIEW_CSP } from '../../dev-ui.js';
import { makeTempDir, writeFiles } from '../support.js';

// Section 9.1: dev:ui First build:ui;when no service is available--preview Only page is available on the loop address, and the interface is always returned to 401, to see the look on the login page.

function dist(): string {
  const dir = makeTempDir('dist-web');
  writeFiles(dir, { 'index.html': '<!doctype html><title>x</title>', 'assets/app-AAAA1111.js': 'console.log(1)', 'assets/styles-BBBB2222.css': 'body{}' });
  return dir;
}

const errorOf = (body: Uint8Array | string): { code: string; reason: unknown } => {
  const parsed = parseJson(bodyText(body), apiErrorBody);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) throw new TypeError('回应体不是 08 第 2.3 节的错误格式');
  return { code: parsed.value.error.code, reason: parsed.value.error.details?.['reason'] };
};

const bodyText = (body: Uint8Array | string): string => (typeof body === 'string' ? body : new TextDecoder().decode(body));

test('[E-01] 预览：/ 回 index.html，不缓存，带 08 第 2.2 节的 CSP', () => {
  const r = previewResponse(dist(), 'GET', '/');
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'text/html; charset=utf-8');
  assert.equal(r.headers['cache-control'], 'no-cache');
  assert.equal(r.headers['content-security-policy'], PREVIEW_CSP);
  assert.match(PREVIEW_CSP, /script-src 'self'/);
  assert.match(bodyText(r.body), /<title>x<\/title>/);
});

test('[E-01] 预览：/assets/ 下的带摘要文件长期缓存，类型对', () => {
  const dir = dist();
  const js = previewResponse(dir, 'GET', '/assets/app-AAAA1111.js');
  assert.equal(js.status, 200);
  assert.equal(js.headers['content-type'], 'text/javascript; charset=utf-8');
  assert.equal(js.headers['cache-control'], 'public, max-age=31536000, immutable');
  assert.equal(previewResponse(dir, 'GET', '/assets/styles-BBBB2222.css').headers['content-type'], 'text/css; charset=utf-8');
});

test('[E-01] 预览：HEAD 当 GET 处理但不带体；别的方法 405', () => {
  const dir = dist();
  const head = previewResponse(dir, 'HEAD', '/');
  assert.equal(head.status, 200);
  assert.equal(head.body.length, 0);
  assert.equal(previewResponse(dir, 'POST', '/').status, 405);
});

test('[E-01] 预览：没有扩展名的未知路径回 index.html（页面内路由）；有扩展名的缺文件回 404', () => {
  const dir = dist();
  assert.equal(previewResponse(dir, 'GET', '/some/view').status, 200);
  assert.match(bodyText(previewResponse(dir, 'GET', '/some/view').body), /<title>x/);
  assert.equal(previewResponse(dir, 'GET', '/assets/missing.js').status, 404);
});

test('[E-01] 预览：路径先规整，出不了目录；不跟随符号链接', () => {
  const dir = dist();
  fs.writeFileSync(path.join(path.dirname(dir), 'secret.txt'), 'x');
  assert.equal(previewResponse(dir, 'GET', '/../secret.txt').status, 404);
  assert.equal(previewResponse(dir, 'GET', '/%2e%2e/secret.txt').status, 404);
  assert.equal(previewResponse(dir, 'GET', '/assets/%2e%2e/%2e%2e/secret.txt').status, 404);
  fs.symlinkSync(path.join(path.dirname(dir), 'secret.txt'), path.join(dir, 'assets', 'link.txt'));
  assert.equal(previewResponse(dir, 'GET', '/assets/link.txt').status, 404);
});

test('[E-01] 预览：/api/ 下一律 401 unauthenticated，不回退到页面；登录接口回 invalid_login_code', () => {
  const dir = dist();
  const whoami = previewResponse(dir, 'GET', '/api/v1/whoami');
  assert.equal(whoami.status, 401);
  assert.deepEqual(errorOf(whoami.body), { code: 'unauthenticated', reason: 'missing' });
  const login = previewResponse(dir, 'POST', '/api/v1/session');
  assert.equal(login.status, 401);
  assert.equal(errorOf(login.body).code, 'invalid_login_code');
  assert.equal(previewResponse(dir, 'GET', '/api/nope').status, 401);
});

test('[E-01] 预览：只绑回环地址，真的能取到页面', async () => {
  const dir = dist();
  const server = await startPreview(dir, 0);
  try {
    assert.equal(server.host, '127.0.0.1');
    const response = await fetch(`http://127.0.0.1:${server.port}/`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<title>x/);
    const api = await fetch(`http://127.0.0.1:${server.port}/api/v1/whoami`);
    assert.equal(api.status, 401);
  } finally {
    await server.close();
  }
});
