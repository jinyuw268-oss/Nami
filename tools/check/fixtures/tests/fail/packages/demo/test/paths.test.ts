import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { homedir } from 'node:os';

test('测试里碰主目录和系统目录', () => {
  const a = os.homedir(); // expect: CR-15
  const b = homedir(); // expect: CR-15
  const c = '~/Library/Application Support'; // expect: CR-15
  const d = '/Users/someone/data'; // expect: CR-15
  const e = '/tmp/x'; // expect: CR-15
  const f = `/private/var/folders/${a}`; // expect: CR-15
  const g = 'C:\\Users\\x'; // expect: CR-15
  const h = '/Volumes/Example/team agent/out/tmp/run-1/x';
  const i = '/v1/session.exchange';
  assert.equal([a, b, c, d, e, f, g, h, i].length, 9);
});
