import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, checkPlatformSource, type ElectronApi } from '../../check/platform.js';
import { runCheck } from '../../check/lib/run.js';
import { makeTempDir, runFixture, writeFiles } from '../support.js';

test('[E-07] [CR-23] check:platform 的 fail 样例：读系统身份的各种写法、系统相关的字面量、清单里的 Electron 接口，都报且不多报', async () => {
  const { report, mismatch, rulesCovered } = await runFixture(check, 'platform', 'fail');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'fail');
  assert.deepEqual(rulesCovered, check.rules);
});

test('[E-07] [CR-23] check:platform 的 pass 样例：叫 platform 的变量、原样传出的 userAgent、小写路径、注释，以及 tools/、helper/、packaging/ 里的写法都不报', async () => {
  const { report, mismatch } = await runFixture(check, 'platform', 'pass');
  assert.equal(mismatch, '');
  assert.equal(report.result, 'pass');
});

test('[E-07] 先存进变量再判断 userAgent 也报；只是原样读出来传给别处不报', async () => {
  const { report } = await runFixture(check, 'platform', 'fail');
  assert.ok(report.findings.some((f) => f.file === 'packages/demo/src/identity.ts' && f.line === 23 && f.message.includes('userAgent')));
});

test('[CR-23] 事件名写成字符串也对清单：on、once、addListener 的第一个参数是字符串字面量时查（11 第 3.2 节，Z-376）', () => {
  const apis: ElectronApi[] = [{ owner: 'app', member: 'activate', systems: ['macOS'], ref: 'https://www.electronjs.org/docs/latest/api/app#event-activate-macos' }];
  const source = [
    "app.on('activate', () => undefined);",
    'app.once("activate", () => undefined);',
    'app.addListener(`activate`, () => undefined);',
    "app['on']('activate', () => undefined);",
    "electron.app.on('activate', () => undefined);",
    "app.on('ready', () => undefined);",
    "win.on('activate', () => undefined);",
    'app.on(eventName, () => undefined);',
    "app.emit('activate');",
    "app.off('activate', handler);",
  ].join('\n');
  const found = checkPlatformSource('packages/demo/src/main.ts', source, apis);
  assert.deepEqual(found.map((f) => `${f.rule}:${f.line}`), ['CR-23:1', 'CR-23:2', 'CR-23:3', 'CR-23:4', 'CR-23:5', 'CR-23:7']);
  assert.ok(found.every((f) => f.message.includes("'activate' 事件")), found.map((f) => f.message).join('\n'));
  const anyOwner = checkPlatformSource('packages/demo/src/main.ts', "win.on('activate', () => undefined);\n", [{ member: 'activate', systems: ['macOS'], ref: 'x' }]);
  assert.deepEqual(anyOwner.map((f) => f.line), [1]);
});

test('[CR-23] 字符串事件名不看接收者：参数上调 .on(\'activate\') 在适配文件里放行、别处报；属性访问仍按归属对象认（Z-406）', () => {
  const apis: ElectronApi[] = [{ owner: 'app', member: 'activate', systems: ['macOS'], ref: 'https://www.electronjs.org/docs/latest/api/app#event-activate-macos' }];
  const source = [
    'export function register(source: { on(e: string, f: () => void): unknown }, f: () => void): void {',
    "  source.on('activate', f);",
    '}',
    'shell.activate();',
    'app.activate;',
  ].join('\n');
  const lines = (file: string): number[] => checkPlatformSource(file, source, apis).map((f) => f.line);
  assert.deepEqual(lines('packages/shell/src/platform/macos.ts'), []);
  assert.deepEqual(lines('packages/shell/src/main.ts'), [2, 5]);
  assert.deepEqual(lines('packages/shell/src/platform/windows.ts'), [2, 5]);
});

test('[CR-23] 清单里的接口只许在平台适配文件里：packages/<包>/src/platform/<系统>.ts 或 <系统>/ 下，系统要和条目标的一致（Z-399）', () => {
  const apis: ElectronApi[] = [
    { owner: 'app', member: 'activate', systems: ['macOS'], ref: 'https://www.electronjs.org/docs/latest/api/app#event-activate-macos' },
    { member: 'setThumbarButtons', systems: ['Windows'], ref: 'https://www.electronjs.org/docs/latest/api/browser-window' },
  ];
  const source = "app.on('activate', () => undefined);\nwin.setThumbarButtons([]);\n";
  const at = (file: string): string[] => checkPlatformSource(file, source, apis).map((f) => `${f.line}:${f.message.includes('platform/') ? 'where' : 'other'}`);
  assert.deepEqual(at('packages/shell/src/platform/macos.ts'), ['2:where']);
  assert.deepEqual(at('packages/shell/src/platform/macos/dock.ts'), ['2:where']);
  assert.deepEqual(at('packages/plugins/desktop/src/platform/macos.ts'), ['2:where']);
  assert.deepEqual(at('packages/shell/src/platform/windows.ts'), ['1:where']);
  assert.deepEqual(at('packages/shell/src/platform/windows/taskbar.tsx'), ['1:where']);
  assert.deepEqual(at('packages/shell/src/platform/linux.ts'), ['1:where', '2:where']);
  for (const elsewhere of ['packages/shell/src/main.ts', 'packages/shell/src/platform.ts', 'packages/shell/src/platform/index.ts', 'packages/shell/src/platform/macos.helper.ts',
    'packages/shell/src/x/platform/macos.ts', 'packages/shell/test/platform/macos.ts', 'packages/shell/test/macos.test.ts', 'packages/platform/macos.ts']) {
    assert.deepEqual(at(elsewhere), ['1:where', '2:where'], elsewhere);
  }
  const wrongSystem = checkPlatformSource('packages/shell/src/platform/windows.ts', source, apis)[0];
  assert.ok(wrongSystem?.message.includes('platform/windows') === true && wrongSystem.message.includes('macos'), wrongSystem?.message ?? '没报');
});

test('[CR-23] 条目的 systems 只认 macos、windows、linux（大小写不论），写错报在清单上（Z-399）', async () => {
  const wrong = await runCheck(check, repoWith('{ "apis": [ { "member": "dock", "systems": ["darwin"], "ref": "x" } ] }\n'), { kind: 'all' });
  assert.deepEqual(wrong.findings.map((f) => `${f.rule} ${f.file}:${f.line}`), ['CR-23 tools/check/electron-platform-apis.json:1']);
  const fine = await runCheck(check, repoWith('{ "apis": [ { "member": "dock", "systems": ["macOS", "linux"], "ref": "x" } ] }\n'), { kind: 'all' });
  assert.equal(fine.result, 'pass');
});

function repoWith(list: string | undefined): string {
  const root = makeTempDir('platform-list');
  writeFiles(root, {
    'package.json': '{ "name": "@product/root", "workspaces": ["packages/*"] }\n',
    'packages/demo/package.json': '{ "name": "@product/demo", "version": "0.0.0" }\n',
    'packages/demo/src/a.ts': 'export const a = 1;\n',
    ...(list === undefined ? {} : { 'tools/check/electron-platform-apis.json': list }),
  });
  return root;
}

test('[CR-23] 清单不在、不是合法 JSON、条目缺字段，都报在清单上，不静默当成空清单', async () => {
  const missing = await runCheck(check, repoWith(undefined), { kind: 'all' });
  assert.deepEqual(missing.findings.map((f) => `${f.rule} ${f.file}`), ['CR-23 tools/check/electron-platform-apis.json']);
  const broken = await runCheck(check, repoWith('{ "apis": [ '), { kind: 'all' });
  assert.deepEqual(broken.findings.map((f) => `${f.rule} ${f.file}`), ['CR-23 tools/check/electron-platform-apis.json']);
  const partial = await runCheck(check, repoWith('{ "apis": [ { "member": "dock" } ] }\n'), { kind: 'all' });
  assert.deepEqual(partial.findings.map((f) => `${f.rule} ${f.file}:${f.line}`), ['CR-23 tools/check/electron-platform-apis.json:1']);
  const empty = await runCheck(check, repoWith('{ "apis": [] }\n'), { kind: 'all' });
  assert.equal(empty.result, 'pass');
});
