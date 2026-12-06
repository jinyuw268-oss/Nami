import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeByName, type RouteSpec } from '@product/protocol';
import { BODY_LIMITS, decodeParams, decodeQuery } from '../src/index.js';

function route(name: string): RouteSpec {
  const spec = routeByName(name);
  if (spec === undefined) throw new Error(`路由表里没有 ${name}`);
  return spec;
}

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

function codeOf(result: ReturnType<typeof decodeParams>): string {
  return result.ok ? 'ok' : result.error.body.error.code;
}

test('[E-14] 查询串照 client 的写法拆回来：十进制整数成数、true/false 成布尔、同名的几项成数组', () => {
  assert.deepEqual(decodeQuery(new URLSearchParams('at=41&on=true&kind=a&kind=b&name=x')), { at: 41, on: true, kind: ['a', 'b'], name: 'x' });
});

test('[E-14] GET：路径参数加查询串，按登记的形状校验；不合格 422 invalid_body，details.fields 逐项说明', () => {
  assert.deepEqual(decodeParams(route('snapshot.get'), {}, new URLSearchParams('at=41'), undefined, undefined), { ok: true, params: { at: 41 } });
  const bad = decodeParams(route('snapshot.get'), {}, new URLSearchParams('at=-1'), undefined, undefined);
  assert.equal(codeOf(bad), 'invalid_body');
  assert.equal(bad.ok ? 0 : bad.error.status, 422);
  assert.deepEqual(bad.ok ? undefined : Object.keys(bad.error.body.error.details ?? {}), ['fields']);
});

test('[E-14] 写请求：不是 application/json 回 415；超过体积上限 413；不是 JSON 400；请求体要是对象，命令的未知字段 422', () => {
  const login = route('session.exchange');
  const code = `lgc_${'a'.repeat(43)}`;
  assert.deepEqual(decodeParams(login, {}, new URLSearchParams(), 'application/json; charset=utf-8', bytes(JSON.stringify({ loginCode: code }))), { ok: true, params: { loginCode: code } });
  assert.equal(codeOf(decodeParams(login, {}, new URLSearchParams(), 'text/plain', bytes('{}'))), 'unsupported_media_type');
  assert.equal(codeOf(decodeParams(login, {}, new URLSearchParams(), undefined, bytes('{}'))), 'unsupported_media_type');
  assert.equal(codeOf(decodeParams(login, {}, new URLSearchParams(), 'application/json', new Uint8Array(BODY_LIMITS.smallBytes + 1))), 'payload_too_large');
  assert.equal(codeOf(decodeParams(login, {}, new URLSearchParams(), 'application/json', bytes('{oops'))), 'invalid_json');
  assert.equal(codeOf(decodeParams(login, {}, new URLSearchParams(), 'application/json', bytes('[1]'))), 'invalid_body');
  assert.equal(codeOf(decodeParams(login, {}, new URLSearchParams(), 'application/json', bytes(JSON.stringify({ loginCode: code, extra: 1 })))), 'invalid_body');
  assert.equal(codeOf(decodeParams(login, {}, new URLSearchParams(), 'application/json', bytes('{"__proto__":{}}'))), 'invalid_body');
});

test('[E-14] 没登记形状的路由：请求体只要是 JSON 对象就交给领域，字段由归属章校验；路径参数并进去，与请求体同名就 422', () => {
  const confirm = route('plan.confirm');
  const path = { planId: 'pln_01ARYZ6S41TSV4RRFFQ69G5FAV' };
  assert.deepEqual(decodeParams(confirm, path, new URLSearchParams(), 'application/json', bytes('{"revision":2}')), { ok: true, params: { revision: 2, planId: path.planId } });
  assert.equal(codeOf(decodeParams(confirm, path, new URLSearchParams(), 'application/json', bytes('{"planId":"pln_x"}'))), 'invalid_body');
  assert.equal(BODY_LIMITS.defaultBytes, 256 * 1024);
});

test('[E-14] DELETE 不带请求体，参数只来自路径', () => {
  assert.deepEqual(decodeParams(route('session.end'), {}, new URLSearchParams(), undefined, undefined), { ok: true, params: {} });
});

test('[E-14] events.list：数组参数在查询串里只有一项时也拆成数组（protocol 的 QUERY_LIST_PARAMS）', () => {
  const one = decodeParams(route('events.list'), {}, new URLSearchParams('types=task.created&afterSeq=3'), undefined, undefined);
  assert.deepEqual(one, { ok: true, params: { types: ['task.created'], afterSeq: 3 } });
  const seqs = decodeParams(route('events.list'), {}, new URLSearchParams('seqs=5'), undefined, undefined);
  assert.deepEqual(seqs, { ok: true, params: { seqs: [5] } });
});
