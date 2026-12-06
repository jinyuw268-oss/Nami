// Process numbers will be reused. Old ones.facts-test-Process number--N Still there.out/tmp/And then the next test is to build a directory by the same name.
// (a) Enters an old directory; reader Again.mkdir journal Just...EEXIST Three readings in the whole package have failed.
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { makeTempDir } from './support.js';

// ♪ And when they're compiled ♪packages/plugins/journal/dist/test/Five floors up to the warehouse.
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
