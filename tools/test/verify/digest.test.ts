import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { computeDigest } from '../../verify/digest.js';
import { makeTempDir, writeFiles } from '../support.js';

function tempRepo(): string {
  const dir = makeTempDir('digest');
  execFileSync('git', ['init', '--quiet', dir]);
  writeFiles(dir, {
    '.gitignore': 'out/\nnode_modules/\n',
    'a.txt': 'a\n',
    'tools/check/fixtures/text/fail/x.ts': 'x\n',
    'tools/experiments/X0-01/e.txt': 'e\n',
    'out/reports/r.json': '{}\n',
    'node_modules/m/index.js': '',
  });
  return dir;
}

test('摘要覆盖跟踪的和没被忽略的新文件，排除 out/ 与 tools/experiments/，样例目录照算', () => {
  const dir = tempRepo();
  const digest = computeDigest(dir);
  assert.deepEqual(Object.keys(digest.files).sort(), ['.gitignore', 'a.txt', 'tools/check/fixtures/text/fail/x.ts']);
  assert.match(digest.value, /^[0-9a-f]{64}$/);
});

test('同样的内容同样的摘要；改一个字节摘要就变', () => {
  const dir = tempRepo();
  const first = computeDigest(dir).value;
  assert.equal(computeDigest(dir).value, first);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'b\n');
  assert.notEqual(computeDigest(dir).value, first);
});
