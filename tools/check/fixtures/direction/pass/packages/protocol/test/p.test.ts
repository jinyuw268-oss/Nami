import test from 'node:test';
import assert from 'node:assert/strict';
import { v } from '../src/index.js';
test('v', () => assert.equal(v, 1));
