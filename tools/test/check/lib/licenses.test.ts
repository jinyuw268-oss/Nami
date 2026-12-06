import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLicense } from '../../../check/lib/licenses.js';

const allowed = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD', 'BlueOak-1.0.0']);

test('[CR-25] 单个许可证：在表内放行，不分大小写；不在表内的列出来', () => {
  assert.deepEqual(checkLicense('MIT', allowed), { ok: true, outside: [] });
  assert.deepEqual(checkLicense('blueoak-1.0.0', allowed), { ok: true, outside: [] });
  assert.deepEqual(checkLicense('GPL-3.0-only', allowed), { ok: false, outside: ['GPL-3.0-only'] });
});

test('[CR-25] OR 取其一在表内即可，AND 要全部在表内，AND 比 OR 结合得紧，括号照括号', () => {
  assert.deepEqual(checkLicense('(MIT OR GPL-3.0-only)', allowed), { ok: true, outside: [] });
  assert.deepEqual(checkLicense('(GPL-2.0-only OR GPL-3.0-only)', allowed), { ok: false, outside: ['GPL-2.0-only', 'GPL-3.0-only'] });
  assert.deepEqual(checkLicense('MIT AND BSD-3-Clause', allowed), { ok: true, outside: [] });
  assert.deepEqual(checkLicense('MIT AND GPL-2.0-only', allowed), { ok: false, outside: ['GPL-2.0-only'] });
  assert.equal(checkLicense('MIT OR GPL-3.0-only AND GPL-2.0-only', allowed).ok, true);
  assert.equal(checkLicense('(MIT OR GPL-3.0-only) AND GPL-2.0-only', allowed).ok, false);
});

test('[CR-25] WITH 例外只加许可，按它前面的许可证判断', () => {
  assert.equal(checkLicense('Apache-2.0 WITH LLVM-exception', allowed).ok, true);
  assert.deepEqual(checkLicense('GPL-2.0-only WITH Classpath-exception-2.0', allowed), { ok: false, outside: ['GPL-2.0-only'] });
});

test('[CR-25] 读不懂的写法一律不放行，并把原文列出来：空、星号、缺操作数、“SEE LICENSE IN”', () => {
  for (const expression of ['', 'MIT*', 'MIT OR', 'SEE LICENSE IN LICENSE.md', 'UNLICENSED and', '(MIT']) {
    const verdict = checkLicense(expression, allowed);
    assert.equal(verdict.ok, false, expression);
    assert.deepEqual(verdict.outside, [expression], expression);
  }
  assert.deepEqual(checkLicense('UNLICENSED', allowed), { ok: false, outside: ['UNLICENSED'] });
});
