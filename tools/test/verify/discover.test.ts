import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedPackages, discoverChecks, discoverTests } from '../../verify/discover.js';
import { makeTempDir, writeFiles } from '../support.js';

function workspace(): string {
  const dir = makeTempDir('discover');
  writeFiles(dir, {
    'package.json': '{ "name": "r", "workspaces": ["packages/*", "tools"] }\n',
    'packages/a/package.json': '{ "name": "@x/a" }\n',
    'packages/a/test/one.test.ts': '',
    'packages/a/test/deep/two.test.ts': '',
    'packages/a/test/helper.ts': '',
    'packages/a/dist/test/one.test.js': 'export {};\n',
    'packages/a/dist/test/deep/two.test.js': "export const needs = ['macos_permission', 'phone'];\n",
    'packages/a/dist/test/removed.test.js': 'export {};\n',
    'packages/b/package.json': '{ "name": "@x/b" }\n',
    'packages/b/test/three.test.ts': '',
    'tools/package.json': '{ "name": "@x/tools" }\n',
    'tools/check/text.ts': '',
    'tools/check/size.ts': '',
    'tools/check/lib/run.ts': '',
    'tools/check/types.d.ts': '',
  });
  return dir;
}

test('检查按 tools/check/ 下的 .ts 文件发现，不含 lib/ 与声明文件', () => {
  assert.deepEqual(discoverChecks(workspace()), ['size', 'text']);
});

test('测试按源文件发现编译产物：删掉源文件的旧产物不跑，没编译出来的单列，needs 读出来', () => {
  const found = discoverTests(workspace());
  assert.deepEqual(found.files.map((f) => [f.compiled, f.needs]), [
    ['packages/a/dist/test/deep/two.test.js', ['macos_permission', 'phone']],
    ['packages/a/dist/test/one.test.js', []],
  ]);
  assert.deepEqual(found.missing, ['packages/b/test/three.test.ts']);
  assert.deepEqual(discoverTests(workspace(), ['packages/b']).missing, ['packages/b/test/three.test.ts']);
});

test('改动所在的包；根目录的构建配置一改就是全部', () => {
  const dir = workspace();
  assert.deepEqual(changedPackages(dir, ['packages/a/src/x.ts', 'docs/a.md', 'tools/check/text.ts']), { all: false, dirs: ['packages/a', 'tools'] });
  assert.deepEqual(changedPackages(dir, ['package-lock.json']), { all: true, dirs: [] });
  assert.deepEqual(changedPackages(dir, ['tsconfig.base.json']), { all: true, dirs: [] });
});
