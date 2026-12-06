import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAcceptArgs } from '../../accept/args.js';

test('accept 命令行：--stage 必填，--item、--profile、--full、--have 可选，缺省 profile 是 local', () => {
  assert.deepEqual(parseAcceptArgs(['--stage', '1']), { stage: 1, profile: 'local', full: false, have: [] });
  assert.deepEqual(parseAcceptArgs(['--stage', '2', '--item', '1-5', '--profile', 'ci', '--full', '--have', 'real_model,phone']), {
    stage: 2, item: '1-5', profile: 'ci', full: true, have: ['real_model', 'phone'],
  });
});

test('accept 命令行：缺 --stage、值不对、不认识的参数、不认识的条件，都给出看得懂的错误', () => {
  const fails = (argv: string[], pattern: RegExp): void => assert.throws(() => parseAcceptArgs(argv), pattern);
  fails([], /--stage/);
  fails(['--stage'], /后面要跟一个值/);
  fails(['--stage', 'x'], /阶段号/);
  fails(['--stage', '1', '--profile', 'prod'], /local 或 ci/);
  fails(['--stage', '1', '--bogus'], /不认识的参数/);
  fails(['--stage', '1', '--have', 'time_machine'], /没有“time_machine”/);
});
