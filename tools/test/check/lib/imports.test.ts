import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifySpecifier, collectImports } from '../../../check/lib/imports.js';

const names = new Set(['@product/protocol', '@product/contracts', '@product/tools']);

function specifiers(text: string, file = 'a.ts'): string[] {
  return collectImports(file, text).map((ref) => ref.specifier);
}

test('[CR-04] 收集静态导入与转出：默认、具名、整体、只为副作用、仅类型、export … from', () => {
  const text = [
    "import a from './a.js';",
    "import { b } from '@product/protocol';",
    "import * as c from 'node:fs';",
    "import 'side-effect';",
    "import type { D } from '@product/contracts';",
    "export * from './e.js';",
    "export { f } from 'react';",
    "export type { G } from '../g.js';",
    'export const local = 1;',
  ].join('\n');
  assert.deepEqual(specifiers(text), ['./a.js', '@product/protocol', 'node:fs', 'side-effect', '@product/contracts', './e.js', 'react', '../g.js']);
});

test('[CR-04] 收集 require、动态 import()、import x = require()，以及类型位置的 import(…)', () => {
  const text = [
    "const a = require('node:os');",
    "const b = await import('./b.js');",
    'const c = await import(`@product/protocol`);',
    "import d = require('d-pkg');",
    "type E = import('e-pkg').Thing;",
    "type F = typeof import('f-pkg');",
  ].join('\n');
  assert.deepEqual(specifiers(text), ['node:os', './b.js', '@product/protocol', 'd-pkg', 'e-pkg', 'f-pkg']);
});

test('[CR-04] 拼出来的说明符读不出就不算；require、import 不是调用的写法也不算', () => {
  const text = [
    'const name = "x";',
    'await import(name);',
    'require(name);',
    'const require2 = 1;',
    'obj.require("y");',
    'const s = "import(\'z\')";',
  ].join('\n');
  assert.deepEqual(specifiers(text), []);
});

test('[CR-04] 位置指向说明符那段字符串，行列从 1 开始', () => {
  const refs = collectImports('a.ts', "const x = 1;\n  import { y } from 'pkg';\n");
  assert.deepEqual(refs, [{ specifier: 'pkg', line: 2, col: 21, kind: 'module' }]);
});

test('[CR-04] 三斜线指令：types 与 lib 也算引用，写在 kind 里区分', () => {
  const text = '/// <reference types="node" />\n/// <reference lib="dom" />\nexport {};\n';
  assert.deepEqual(collectImports('a.ts', text).map((ref) => `${ref.kind}:${ref.specifier}`), ['types:node', 'lib:dom']);
});

test('[CR-04] .tsx、.js、.mjs 也能解析', () => {
  assert.deepEqual(specifiers("import React from 'react';\nexport const x = <div />;\n", 'v.tsx'), ['react']);
  assert.deepEqual(specifiers("import fs from 'node:fs';\n", 'a.mjs'), ['node:fs']);
  assert.deepEqual(specifiers("const p = require('path');\n", 'a.cjs'), ['path']);
});

test('[CR-04] 说明符分类：相对路径、工作区包（含深层）、没有的 @product 包、Node 内置、外部包', () => {
  assert.deepEqual(classifySpecifier('./a.js', names), { kind: 'relative' });
  assert.deepEqual(classifySpecifier('..', names), { kind: 'relative' });
  assert.deepEqual(classifySpecifier('@product/protocol', names), { kind: 'workspace', name: '@product/protocol', deep: false });
  assert.deepEqual(classifySpecifier('@product/protocol/dist/src/x.js', names), { kind: 'workspace', name: '@product/protocol', deep: true });
  assert.deepEqual(classifySpecifier('@product/nope', names), { kind: 'unknown-workspace', name: '@product/nope' });
  for (const builtin of ['node:fs', 'node:sqlite', 'fs', 'fs/promises', 'path', 'child_process']) {
    assert.deepEqual(classifySpecifier(builtin, names), { kind: 'builtin' }, builtin);
  }
  assert.deepEqual(classifySpecifier('react', names), { kind: 'external', name: 'react' });
  assert.deepEqual(classifySpecifier('react/jsx-runtime', names), { kind: 'external', name: 'react' });
  assert.deepEqual(classifySpecifier('@scope/pkg/sub/file.js', names), { kind: 'external', name: '@scope/pkg' });
});

test('[CR-04] 没有带 @ 的工作区名时，不判断“没有的包”', () => {
  assert.deepEqual(classifySpecifier('@other/x', new Set(['plain'])), { kind: 'external', name: '@other/x' });
});
