import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectExpectations, compareWithExpected } from '../../../check/lib/expect.js';
import type { Finding } from '../../../check/lib/report.js';
import { makeTempDir, writeFiles } from '../../support.js';

function finding(file: string, line: number, rule: string): Finding {
  return { rule, file, line, col: 1, message: 'm', hint: 'h' };
}

test('标记写在应报的那一行，一行可以列几条；不能写注释的文件用 expect.json', () => {
  const dir = makeTempDir('expect');
  writeFiles(dir, {
    'a.ts': 'ok\nit.skip(); // expect: CR-16\nx(); // expect: CR-15, CR-16\n',
    'docs/b.md': '<!-- expect: check:text -->\n',
    '.node-version': '26.12.0\n',
    'expect.json': '{ "findings": [{ "file": ".node-version", "line": 1, "rule": "check:toolchain" }] }\n',
  });
  const got = collectExpectations(dir).map((e) => `${e.file}:${e.line}:${e.rule}`).sort();
  assert.deepEqual(got, ['.node-version:1:check:toolchain', 'a.ts:2:CR-16', 'a.ts:3:CR-15', 'a.ts:3:CR-16', 'docs/b.md:1:check:text']);
});

test('比较只看文件、行、规则号；漏报与多报分别列出，按次数算', () => {
  const expected = [{ file: 'a.ts', line: 2, rule: 'CR-16' }, { file: 'a.ts', line: 3, rule: 'CR-16' }, { file: 'a.ts', line: 3, rule: 'CR-16' }];
  const result = compareWithExpected(expected, [finding('a.ts', 2, 'CR-16'), finding('a.ts', 3, 'CR-16'), finding('b.ts', 1, 'CR-15')]);
  assert.deepEqual(result.missing, [{ file: 'a.ts', line: 3, rule: 'CR-16' }]);
  assert.deepEqual(result.unexpected.map((f) => `${f.file}:${f.line}:${f.rule}`), ['b.ts:1:CR-15']);
  assert.deepEqual(compareWithExpected(expected.slice(0, 1), [finding('a.ts', 2, 'CR-16')]), { missing: [], unexpected: [] });
});
