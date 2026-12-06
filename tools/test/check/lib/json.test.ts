import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseJsonObject } from '../../../check/lib/json.js';

const text = `{
  // tsconfig 一类文件可以带注释
  "compilerOptions": {
    "strict": false,
    "lib": ["ES2023", "DOM"]
  },
  "references": [{ "path": "a" }, { "path": "b" }]
}
`;

test('读出对象，注释不算错', () => {
  const result = parseJsonObject('tsconfig.json', text);
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.doc.value, { compilerOptions: { strict: false, lib: ['ES2023', 'DOM'] }, references: [{ path: 'a' }, { path: 'b' }] });
});

test('按属性路径取行列：找到哪一层就报哪一层', () => {
  const result = parseJsonObject('tsconfig.json', text);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.doc.positionOf(['compilerOptions', 'strict']), { line: 4, col: 5 });
  assert.deepEqual(result.doc.positionOf(['references', 1]), { line: 7, col: 35 });
  assert.deepEqual(result.doc.positionOf(['compilerOptions', 'types']), { line: 3, col: 3 });
  assert.deepEqual(result.doc.positionOf([]), { line: 1, col: 1 });
});

test('语法错和根不是对象都报出来，带行号', () => {
  const broken = parseJsonObject('a.json', '{\n  "a": 1,\n  "b" 2\n}\n');
  assert.equal(broken.ok, false);
  if (!broken.ok) assert.equal(broken.line, 3);
  const array = parseJsonObject('b.json', '[1, 2]\n');
  assert.equal(array.ok, false);
});
