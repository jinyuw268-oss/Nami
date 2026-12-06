// P2-19 /HelperCommand Yes.06b Section 4.9 img.convert.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HELPER_COMMANDS, helperCommand } from '../src/index.js';

test('HELPER_COMMANDS includes img.convert (06b §4.9, Z-529)', () => {
  assert.equal((HELPER_COMMANDS as readonly string[]).includes('img.convert'), true);
  assert.equal(helperCommand.check('img.convert').ok, true);
});
