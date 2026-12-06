import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBinary, lineColAt, listFiles, repoRoot } from '../../../check/lib/files.js';
import { makeTempDir, writeFiles } from '../../support.js';

test('不是仓库根的目录直接遍历：跳过依赖、产物、访达文件和不查的两个目录', () => {
  const dir = makeTempDir('walk');
  writeFiles(dir, {
    'a.txt': 'a\n',
    'sub/b.ts': 'export {};\n',
    'node_modules/x/index.js': '',
    'pkg/dist/y.js': '',
    'out/tmp/z.txt': '',
    '.DS_Store': '',
    'tools/experiments/X0-01/e.ts': '',
    'tools/check/fixtures/text/fail/f.ts': '',
    'tools/check/text.ts': '',
  });
  assert.deepEqual(listFiles(dir), ['a.txt', 'sub/b.ts', 'tools/check/text.ts']);
});

test('仓库根按 git 列：跟踪的和没被忽略的新文件，不含实验目录', () => {
  const files = listFiles(repoRoot);
  assert.ok(files.includes('package.json'));
  assert.ok(files.includes('tsconfig.base.json'));
  assert.equal(files.filter((f) => f.startsWith('tools/experiments/')).length, 0);
  assert.equal(files.filter((f) => f.startsWith('node_modules/') || f.includes('/dist/')).length, 0);
});

test('二进制：已知扩展名，或前 8000 字节里有 NUL', () => {
  assert.equal(isBinary('a/b.png', new TextEncoder().encode('text')), true);
  assert.equal(isBinary('a/b.dat', Uint8Array.from([65, 0, 66])), true);
  assert.equal(isBinary('a/b.ts', new TextEncoder().encode('export {};\n')), false);
});

test('位置换算成从 1 开始的行列', () => {
  const text = 'ab\ncd\nef';
  assert.deepEqual(lineColAt(text, 0), { line: 1, col: 1 });
  assert.deepEqual(lineColAt(text, 4), { line: 2, col: 2 });
  assert.deepEqual(lineColAt(text, 6), { line: 3, col: 1 });
});
