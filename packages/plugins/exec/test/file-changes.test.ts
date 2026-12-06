import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffSnapshots, MAX_LISTED_CHANGES, type FileStamp } from '../src/file-changes.js';

// Section 3.4 "Documental Change": take a snapshot of the order before and after, check it by size and change time, list new, modify, delete.
const snap = (entries: Record<string, [size: number, mtimeMs: number]>): Map<string, FileStamp> =>
  new Map(Object.entries(entries).map(([name, [size, mtimeMs]]) => [name, { size, mtimeMs }]));

test('[V-06-15] diffSnapshots：新建、修改、删除各列各的，没变的不列，完整', () => {
  const before = snap({ 'keep.txt': [1, 10], 'edit.txt': [2, 20], 'gone.txt': [3, 30] });
  const after = snap({ 'keep.txt': [1, 10], 'edit.txt': [2, 21], 'new.txt': [4, 40] });
  assert.deepEqual(diffSnapshots(before, after), {
    created: ['new.txt'], modified: ['edit.txt'], deleted: ['gone.txt'], countedOnly: 0, omitted: 0, complete: true,
  });
});

test('[V-06-15] diffSnapshots：只有大小变或只有修改时间变，都算修改', () => {
  const before = snap({ a: [1, 10], b: [1, 10] });
  const after = snap({ a: [2, 10], b: [1, 11] });
  assert.deepEqual(diffSnapshots(before, after).modified, ['a', 'b']);
});

test('[V-06-15] diffSnapshots：两份一样就没有变化，仍然完整', () => {
  const same = snap({ a: [1, 1] });
  assert.deepEqual(diffSnapshots(same, snap({ a: [1, 1] })), { created: [], modified: [], deleted: [], countedOnly: 0, omitted: 0, complete: true });
  assert.deepEqual(diffSnapshots(new Map(), new Map()), { created: [], modified: [], deleted: [], countedOnly: 0, omitted: 0, complete: true });
});

test('[V-06-15] diffSnapshots：每一类按路径排序，结果不随 Map 的插入顺序变', () => {
  const after = snap({ 'b.txt': [1, 1], 'a.txt': [1, 1], 'c/d.txt': [1, 1] });
  assert.deepEqual(diffSnapshots(new Map(), after).created, ['a.txt', 'b.txt', 'c/d.txt']);
});

test('[V-06-15] diffSnapshots：.git/、node_modules/ 里的变化只计数、不列项，并让结果不完整', () => {
  const before = snap({ 'src/a.ts': [1, 1], '.git/index': [1, 1], 'node_modules/x/y.js': [1, 1] });
  const after = snap({ 'src/a.ts': [1, 1], '.git/index': [2, 2], '.git/new': [1, 1], 'node_modules/x/z.js': [1, 1] });
  const result = diffSnapshots(before, after);
  assert.deepEqual([result.created, result.modified, result.deleted], [[], [], []]);
  assert.equal(result.countedOnly, 4);
  assert.equal(result.complete, false);
});

test('[V-06-15] diffSnapshots：任何一层目录名叫 node_modules 或 .git 都算；名字只是以它开头的不算', () => {
  const after = snap({ 'pkg/node_modules/x.js': [1, 1], 'a/.git/config': [1, 1], 'node_modules_old/x.js': [1, 1], '.github/ci.yml': [1, 1] });
  const result = diffSnapshots(new Map(), after);
  assert.equal(result.countedOnly, 2);
  assert.deepEqual(result.created, ['.github/ci.yml', 'node_modules_old/x.js']);
});

test('[V-06-15] diffSnapshots：Windows 写法的分隔符也认（阶段 10 要用）', () => {
  const result = diffSnapshots(new Map(), snap({ 'pkg\\node_modules\\x.js': [1, 1] }));
  assert.equal(result.countedOnly, 1);
  assert.deepEqual(result.created, []);
});

test('[V-06-15] diffSnapshots：最后一段才是名字：文件叫 .git（是文件，不是目录，如工作树里的指针文件）照常列出', () => {
  const result = diffSnapshots(new Map(), snap({ 'worktree/.git': [1, 1] }));
  assert.equal(result.countedOnly, 0);
  assert.deepEqual(result.created, ['worktree/.git']);
});

test('[V-06-15] diffSnapshots：最多列 500 项，多出来的记在 omitted，结果不完整；新建先于修改先于删除占名额', () => {
  const many: Record<string, [number, number]> = {};
  for (let i = 0; i < 498; i += 1) many[`f${String(i).padStart(4, '0')}`] = [1, 1];
  const created = snap(many);
  const base = snap({ 'm1': [1, 1], 'm2': [1, 1], 'd1': [1, 1] });
  const changed = snap({ 'm1': [2, 1], 'm2': [2, 1] });
  const before = new Map([...base]);
  const after = new Map([...created, ...changed]);
  const result = diffSnapshots(before, after);
  assert.equal(MAX_LISTED_CHANGES, 500);
  assert.equal(result.created.length, 498);
  assert.deepEqual(result.modified, ['m1', 'm2']);
  assert.deepEqual(result.deleted, []);
  assert.equal(result.omitted, 1);
  assert.equal(result.complete, false);
});

test('[V-06-15] diffSnapshots：刚好 500 项还是完整', () => {
  const many: Record<string, [number, number]> = {};
  for (let i = 0; i < MAX_LISTED_CHANGES; i += 1) many[`f${String(i).padStart(4, '0')}`] = [1, 1];
  const result = diffSnapshots(new Map(), snap(many));
  assert.equal(result.created.length, MAX_LISTED_CHANGES);
  assert.equal(result.omitted, 0);
  assert.equal(result.complete, true);
});
