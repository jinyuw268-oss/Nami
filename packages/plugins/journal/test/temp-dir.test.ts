// 进程号会被重用。旧的 facts-test-<进程号>-N 还在 out/tmp/ 里时，下一次测试再按同样的名字建目录，
// 会走进旧目录；reader 再 mkdir journal 就 EEXIST（整套检查里只读读取器三例因此偶发失败）。
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { makeTempDir } from './support.js';

// 编译后在 packages/plugins/journal/dist/test/，往上五层是仓库根。
const repoRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

test('进程号被重用、旧目录还在时，新建的临时目录是空的，里面可以再建 journal', () => {
  const stale = path.join(repoRoot, 'out', 'tmp', `facts-test-${process.pid}-1`, 'reader');
  fs.mkdirSync(path.join(stale, 'journal'), { recursive: true });
  fs.writeFileSync(path.join(stale, 'journal', 'marker'), 'stale');
  const dir = makeTempDir('reader');
  assert.equal(fs.existsSync(path.join(dir, 'journal', 'marker')), false, `${dir} 撞上了旧目录`);
  assert.doesNotThrow(() => fs.mkdirSync(path.join(dir, 'journal')));
  assert.notEqual(path.resolve(dir), path.resolve(stale));
});
