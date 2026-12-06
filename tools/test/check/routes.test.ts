import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../../check/routes.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, writeFiles } from '../support.js';

const DOC_FILE = 'docs/02-dev-docs/08-本机服务接口与手机端.md';
const CODE_FILE = 'packages/protocol/src/api/routes.ts';

const DOC = [
  '## 6. 接口', '',
  '| 名字 | 方法与路径 | 权限 | 说明 |', '| --- | --- | --- | --- |',
  '| `static.get` | GET、HEAD `/`、`/assets/…` | 公开 | 认不出，只算有 |',
  '| `panel.file` | GET `/plugin-ui/{id}`（不在 `/api/v1` 下） | 公开，仅回环 | — |',
  '| `session.end`、`session.mint` | DELETE `/session`；POST `/session/codes` | 桌面 | — |',
  '| `devices.revoke` | DELETE `/devices/{deviceId}?revokeGrants=<bool>` | 设备（只认设备令牌） | — |',
  '',
  '| 名字 | 方法与路径 | 参数 | 效果与归属 |', '| --- | --- | --- | --- |',
  '| `plan.revise`、`plan.discard`（**设备也可**） | POST `/plans/{planId}/revise`、`/discard` | — | — |',
  '| `secret.set`、`secret.remove` | PUT、DELETE `/secrets/{slot}` | `value` | — |',
  '',
  '| `AdminAction.kind` | 命令 | 怎么确认 |', '| --- | --- | --- |', '| `install` | `plugin.install` | 不比 |',
  '',
  '## 7. 别的', '',
  '| 名字 | 方法与路径 | 权限 |', '| --- | --- | --- |', '| `later.one` | GET `/later` | 设备 |', '',
].join('\n');

interface Row { name: string; method: string; path: string; permission: string }

const ROWS: readonly Row[] = [
  { name: 'static.get', method: 'GET', path: '/{path…}', permission: 'public' },
  { name: 'panel.file', method: 'GET', path: '/plugin-ui/{id}', permission: 'public' },
  { name: 'session.end', method: 'DELETE', path: '/session', permission: 'desktop' },
  { name: 'session.mint', method: 'POST', path: '/session/codes', permission: 'desktop' },
  { name: 'devices.revoke', method: 'DELETE', path: '/devices/{deviceId}', permission: 'device' },
  { name: 'plan.revise', method: 'POST', path: '/plans/{planId}/revise', permission: 'device' },
  { name: 'plan.discard', method: 'POST', path: '/plans/{planId}/discard', permission: 'device' },
  { name: 'secret.set', method: 'PUT', path: '/secrets/{slot}', permission: 'desktop' },
  { name: 'secret.remove', method: 'DELETE', path: '/secrets/{slot}', permission: 'desktop' },
];

function codeOf(rows: readonly Row[]): string {
  const line = (r: Row): string => `  { name: '${r.name}', kind: 'command', method: '${r.method}', path: '${r.path}', permission: '${r.permission}', owner: '08' },`;
  return ['export const ROUTES = [', ...rows.map(line), '];', ''].join('\n');
}

function repoWith(code: string, doc = DOC, openItems?: object): string {
  const root = makeTempDir('routes');
  writeFiles(root, { [DOC_FILE]: doc, [CODE_FILE]: code, ...(openItems === undefined ? {} : { 'tools/check/open-items.json': JSON.stringify(openItems, null, 2) }) });
  return root;
}

async function findingsOf(root: string): Promise<string[]> {
  return (await runCheck(check, root, { kind: 'all' })).findings.map((f) => `${f.file}:${f.line} ${f.message}`);
}

const patch = (name: string, change: Partial<Row>): Row[] => ROWS.map((r) => (r.name === name ? { ...r, ...change } : r));

test('[Z-469] check:routes 两边对得上不报：一格几个名字按“；”对应、几个方法共用一条路径、同级路径只写末段、查询串不算路径、括注不算路径、6.4 按“设备也可”认权限、第 7 节和别的表不读、认不出的格子只算有不比', async () => {
  assert.deepEqual(await findingsOf(repoWith(codeOf(ROWS))), []);
});

test('[Z-469] check:routes 文档有代码没有、代码有文档没有、方法、路径、谁能调不同都报：文档一侧的报在 08 那一行，代码独有的报在 routes.ts 那一行', async () => {
  const docOnly = await findingsOf(repoWith(codeOf(ROWS.filter((r) => r.name !== 'session.mint'))));
  assert.deepEqual(docOnly, [`${DOC_FILE}:7 08 有 session.mint（POST /session/codes），routes.ts 里没有`]);
  const codeOnly = await findingsOf(repoWith(codeOf([...ROWS, { name: 'extra.get', method: 'GET', path: '/extra', permission: 'device' }])));
  assert.deepEqual(codeOnly, [`${CODE_FILE}:11 routes.ts 有 extra.get（GET /extra），08 第 6 节的表里没有`]);
  assert.deepEqual(await findingsOf(repoWith(codeOf(patch('secret.remove', { method: 'POST' })))), [`${DOC_FILE}:13 secret.remove 的方法：08 写 DELETE，routes.ts 是 POST`]);
  assert.deepEqual(await findingsOf(repoWith(codeOf(patch('plan.discard', { path: '/plans/{id}/discard' })))), [`${DOC_FILE}:12 plan.discard 的路径：08 写 /plans/{planId}/discard，routes.ts 是 /plans/{id}/discard`]);
  assert.deepEqual(await findingsOf(repoWith(codeOf(patch('devices.revoke', { permission: 'desktop' })))), [`${DOC_FILE}:8 devices.revoke 的权限：08 写 device，routes.ts 是 desktop`]);
  assert.deepEqual(await findingsOf(repoWith(codeOf(patch('static.get', { method: 'POST', path: '/x' })))), []);
});

test('[Z-469] check:routes 在 open-items.json 用 routes 一栏登记了的不报；登记了却已对上的要报，好删掉这一条和它的标记', async () => {
  const item = (id: string, routes: string | string[]): object => ({ id, file: 'tools/check/routes.ts', match: `${'TO'}DO(${id})`, reason: '文档落后', stage: 1, routes });
  const code = codeOf(patch('secret.remove', { method: 'POST' }).filter((r) => r.name !== 'session.mint'));
  const waived = await findingsOf(repoWith(code, DOC, { items: [item('X-1', ['secret.remove method', 'session.mint missing'])] }));
  assert.deepEqual(waived, []);
  const stale = await findingsOf(repoWith(code, DOC, { items: [item('X-1', 'secret.remove method'), item('X-2', ['session.mint missing', 'plan.revise path'])] }));
  assert.deepEqual(stale, ['tools/check/open-items.json:19 条目 X-2 登记的 plan.revise path 已对上，删掉这一项（整条都对上了就连标记一起删）']);
});

test('[Z-469] check:routes 导入 routes.ts 抛错、没有转出 ROUTES 数组，都报在 routes.ts 上，不算检查自己出错；只改别处的文件不报', async () => {
  assert.deepEqual(await findingsOf(repoWith('throw new Error("坏了");\n')), [`${CODE_FILE}:1 导入 routes.ts 失败：坏了`]);
  assert.deepEqual(await findingsOf(repoWith('export const OTHER = 1;\n')), [`${CODE_FILE}:1 routes.ts 没有转出 ROUTES 数组`]);
  const root = repoWith(codeOf(ROWS.filter((r) => r.name !== 'session.mint')));
  writeFiles(root, { 'tools/other.ts': 'export const x = 1;\n' });
  assert.equal((await runCheck(check, root, { kind: 'files', files: ['tools/other.ts'] })).result, 'pass');
  assert.equal((await runCheck(check, root, { kind: 'files', files: [DOC_FILE] })).findings.length, 1);
});
