// src/ 不在 check:tests 的范围里（范围是 packages/*/test/、packages/plugins/*/test/、tools/），下面都不报。
import { test } from 'node:test';

test.skip('x', () => {});
export const where = '/Users/someone';
