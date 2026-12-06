import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkWorkspacePath, isInside, resolveReal, sameLocation, toCompareForm } from '../src/paths.js';

// Section 3.1: Pure rules for path standardization and work folder check.out/tmp/Down (%1)CR-15).
const TMP_ROOT = fileURLToPath(new URL('../../../../../out/tmp/', import.meta.url));
fs.mkdirSync(TMP_ROOT, { recursive: true });
const BASE = fs.realpathSync(fs.mkdtempSync(path.join(TMP_ROOT, 'exec-paths-')));
after(() => { fs.rmSync(BASE, { recursive: true, force: true }); });

const at = (...parts: string[]): string => path.join(BASE, ...parts);
const make = (...parts: string[]): string => { const dir = at(...parts); fs.mkdirSync(dir, { recursive: true }); return dir; };

test('[V-06-6] toCompareForm：统一成 NFC，分解形式与组合形式的同一个文件名比出同一个键', () => {
  const composed = 'caf\u00e9';
  const decomposed = 'cafe\u0301';
  assert.notEqual(composed, decomposed);
  assert.equal(toCompareForm(decomposed), toCompareForm(composed));
  assert.equal(toCompareForm(composed), composed);
});

test('[V-06-6] isInside：按路径段比较，兄弟目录名只是前缀相同不算在里面；自己算在里面', () => {
  const ws = at('work');
  assert.equal(isInside(ws, at('work')), true);
  assert.equal(isInside(ws, at('work', 'a', 'b.txt')), true);
  assert.equal(isInside(ws, at('work2', 'a')), false);
  assert.equal(isInside(ws, at('wor')), false);
  assert.equal(isInside(ws, BASE), false);
  assert.equal(isInside(ws + path.sep, at('work', 'x')), true);
});

test('[V-06-6] isInside：NFC 规范化后再比（macOS 文件名常是分解形式）', () => {
  assert.equal(isInside(at('caf\u00e9'), at('cafe\u0301', 'x.txt')), true);
  assert.equal(sameLocation(at('caf\u00e9'), at('cafe\u0301')), true);
  assert.equal(sameLocation(at('a'), at('b')), false);
});

test('[V-06-6] isInside：只收绝对路径，相对路径一律不在里面', () => {
  assert.equal(isInside('work', path.join('work', 'a')), false);
  assert.equal(isInside(at('work'), 'a'), false);
});

test('[V-06-6] resolveReal：相对路径以基准为准，先消去 ..，已存在的目录取真实路径', () => {
  const dir = make('ws', 'sub');
  const result = resolveReal(path.join('sub', '..', 'sub', 'x.txt'), at('ws'));
  assert.equal(result.real, path.join(dir, 'x.txt'));
  assert.equal(result.exists, false);
  assert.equal(result.kind, undefined);
});

test('[V-06-6] resolveReal：存在的文件与目录给出 exists 与 kind', () => {
  const dir = make('ws2');
  fs.writeFileSync(path.join(dir, 'f.txt'), 'x');
  assert.deepEqual(resolveReal('f.txt', dir), { real: path.join(dir, 'f.txt'), exists: true, kind: 'file' });
  assert.deepEqual(resolveReal('.', dir), { real: dir, exists: true, kind: 'dir' });
});

test('[V-06-6] resolveReal：符号链接解析成真实路径；不存在的余下部分接在真实前缀后面', () => {
  const real = make('real-target');
  const link = at('link-to-target');
  fs.symlinkSync(real, link);
  const viaLink = resolveReal(path.join('new-dir', 'file.txt'), link);
  assert.equal(viaLink.real, path.join(real, 'new-dir', 'file.txt'));
  assert.equal(viaLink.exists, false);
  assert.equal(resolveReal('.', link).real, real);
  assert.equal(resolveReal('.', link).kind, 'dir');
});

test('[V-06-6] resolveReal：悬空的符号链接按它指向的位置算（往它写会写到目标处），目标不存在就是不存在', () => {
  const dir = make('ws3');
  fs.symlinkSync(path.join(dir, 'nowhere'), path.join(dir, 'dangling'));
  const result = resolveReal('dangling', dir);
  assert.equal(result.exists, false);
  assert.equal(result.real, path.join(dir, 'nowhere'));
});

test('[V-06-6] resolveReal：悬空链接指向外面时，结果落在外面（不会被当成工作文件夹里的新文件）', () => {
  const ws = make('ws3b', 'work');
  const outside = make('ws3b', 'outside');
  fs.symlinkSync(path.join(outside, 'planted.txt'), path.join(ws, 'trap'));
  const result = resolveReal('trap', ws);
  assert.equal(result.real, path.join(outside, 'planted.txt'));
  assert.equal(isInside(ws, result.real), false);
});

test('[V-06-6] resolveReal：符号链接绕成圈时不死循环，按不存在返回原样拼接结果', () => {
  const dir = make('ws3c');
  fs.symlinkSync(path.join(dir, 'b'), path.join(dir, 'a'));
  fs.symlinkSync(path.join(dir, 'a'), path.join(dir, 'b'));
  const result = resolveReal('a', dir);
  assert.equal(result.exists, false);
});

test('[V-06-6] resolveReal：.. 越过基准向上走，结果就是上面的真实路径（是否在工作文件夹里由 isInside 判）', () => {
  const dir = make('ws4', 'inner');
  const result = resolveReal(path.join('..', '..', 'ws4'), dir);
  assert.equal(result.real, at('ws4'));
  assert.equal(isInside(dir, result.real), false);
});

test('[V-06-6] resolveReal：绝对路径不看基准；NFC 文件名按磁盘上的写法找到', () => {
  const dir = make('ws5');
  fs.writeFileSync(path.join(dir, 'caf\u00e9.txt'), 'x');
  const result = resolveReal(path.join(dir, 'cafe\u0301.txt'), at('elsewhere'));
  assert.equal(result.exists, true);
  assert.equal(result.kind, 'file');
  assert.equal(sameLocation(result.real, path.join(dir, 'caf\u00e9.txt')), true);
});

const machine = () => ({
  home: make('machine', 'home'),
  dataDir: make('machine', 'data'),
  appRoot: make('machine', 'app'),
  sensitive: [make('machine', 'home', '.credentials-dir')],
});

test('[C-25] checkWorkspacePath：普通的子目录通过', () => {
  const m = machine();
  const ws = make('machine', 'home', 'projects', 'one');
  assert.deepEqual(checkWorkspacePath(ws, m), { ok: true, real: ws });
});

test('[C-25] checkWorkspacePath：不存在的、不是目录的拒绝并说明原因', () => {
  const m = machine();
  const missing = checkWorkspacePath(at('machine', 'home', 'nope'), m);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.reason, 'not_a_directory');
  const file = path.join(m.home, 'a.txt');
  fs.writeFileSync(file, 'x');
  const notDir = checkWorkspacePath(file, m);
  assert.equal(notDir.ok, false);
  if (!notDir.ok) assert.equal(notDir.reason, 'not_a_directory');
});

test('[C-25] checkWorkspacePath：文件系统的根、主目录本身拒绝', () => {
  const m = machine();
  const root = checkWorkspacePath(path.parse(BASE).root, m);
  assert.equal(root.ok, false);
  if (!root.ok) assert.equal(root.reason, 'filesystem_root');
  const home = checkWorkspacePath(m.home, m);
  assert.equal(home.ok, false);
  if (!home.ok) assert.equal(home.reason, 'home_directory');
});

test('[C-25] checkWorkspacePath：数据目录、里面的位置、包含数据目录的目录（含主目录的上一级）都拒绝', () => {
  const m = machine();
  const inData = make('machine', 'data', 'sub');
  for (const dir of [m.dataDir, inData]) {
    const result = checkWorkspacePath(dir, m);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, 'data_directory');
  }
  const parent = checkWorkspacePath(at('machine'), m);
  assert.equal(parent.ok, false);
  if (!parent.ok) assert.equal(parent.reason, 'contains_protected');
});

test('[C-25] checkWorkspacePath：应用包与平台清单里的敏感位置：在里面、等于、或包含它们都拒绝', () => {
  const m = machine();
  const inApp = make('machine', 'app', 'Contents');
  const app = checkWorkspacePath(inApp, m);
  assert.equal(app.ok, false);
  if (!app.ok) assert.equal(app.reason, 'app_bundle');
  const sensitiveInside = make('machine', 'home', '.credentials-dir', 'deep');
  const inside = checkWorkspacePath(sensitiveInside, m);
  assert.equal(inside.ok, false);
  if (!inside.ok) assert.equal(inside.reason, 'sensitive_location');
  const sensitiveSelf = checkWorkspacePath(m.sensitive[0] ?? '', m);
  assert.equal(sensitiveSelf.ok, false);
  const wrapper = make('machine', 'wrapper-of-sensitive');
  const m2 = { ...m, sensitive: [make('machine', 'wrapper-of-sensitive', 'secret-place')] };
  const containing = checkWorkspacePath(wrapper, m2);
  assert.equal(containing.ok, false);
  if (!containing.ok) assert.equal(containing.reason, 'contains_protected');
});

test('[C-25] checkWorkspacePath：按真实路径判断，指向受保护位置的符号链接也拒绝', () => {
  const m = machine();
  const link = at('machine', 'home', 'innocent-link');
  fs.symlinkSync(m.dataDir, link);
  const result = checkWorkspacePath(link, m);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'data_directory');
});

test('[C-25] checkWorkspacePath：相对路径不收（工作文件夹要给绝对路径）', () => {
  const result = checkWorkspacePath('relative/dir', machine());
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'not_absolute');
});
