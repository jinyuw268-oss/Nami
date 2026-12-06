import { it } from 'node:test';
import assert from 'node:assert/strict';

it.only('插件包的测试也查', () => { assert.equal(Math.min(1, 2), 1); }); // expect: CR-16
