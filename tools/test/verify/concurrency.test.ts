import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseTestConcurrency, CONCURRENCY_ENV, describeTestConcurrency, machineSize, nodeTestArgs } from '../../verify/tests.js';

const GIB = 1024 ** 3;

test('跑测试的并行度，没给环境变量时取 max(2, min(可用核数 − 1, floor(物理内存 ÷ 3 GiB)))（Z-498）', () => {
  const pick = (cores: number, memoryGiB: number): number => chooseTestConcurrency(undefined, { cores, memoryBytes: memoryGiB * GIB }).value;
  assert.equal(pick(10, 16), 5);
  assert.equal(pick(10, 32), 9);
  assert.equal(pick(4, 64), 3);
  assert.equal(pick(16, 8), 2);
  assert.equal(pick(1, 2), 2);
  assert.equal(pick(10, 15.9), 5);
  assert.equal(pick(10, 14.9), 4);
  assert.deepEqual(chooseTestConcurrency('', { cores: 10, memoryBytes: 16 * GIB }), { cores: 10, memoryBytes: 16 * GIB, value: 5, from: 'default' });
});

test(`跑测试的并行度：环境变量 ${CONCURRENCY_ENV} 给了就用它，不再按机器算；不是正整数就报错`, () => {
  const machine = { cores: 10, memoryBytes: 16 * GIB };
  assert.deepEqual(chooseTestConcurrency('3', machine), { cores: 10, memoryBytes: 16 * GIB, value: 3, from: 'env' });
  assert.equal(chooseTestConcurrency('12', machine).value, 12);
  assert.equal(chooseTestConcurrency('1', machine).value, 1);
  for (const bad of ['0', '-1', '2.5', 'abc', ' 4', '4 ', '1e3', '99999999999999999999']) {
    assert.throws(() => chooseTestConcurrency(bad, machine), new RegExp(`${CONCURRENCY_ENV} 要是正整数`), bad);
  }
});

test('跑测试的并行度写成一句话，说明取自哪里', () => {
  assert.equal(describeTestConcurrency({ cores: 10, memoryBytes: 16 * GIB, value: 5, from: 'default' }), '同时 5 个测试进程，按可用核数 10、物理内存 16.0 GiB 取的默认值');
  assert.equal(describeTestConcurrency({ cores: 10, memoryBytes: 16 * GIB, value: 3, from: 'env' }), `同时 3 个测试进程，取自环境变量 ${CONCURRENCY_ENV}`);
});

test('node --test 的参数显式带 --test-concurrency，超时照旧 120 秒，测试文件放在最后', () => {
  const args = nodeTestArgs(['p/dist/test/a.test.js', 'p/dist/test/b.test.js'], { concurrency: 5, reporter: 'r.js', ndjson: 'out/reports/test-x.ndjson' });
  assert.ok(args.includes('--test-concurrency=5'));
  assert.ok(args.includes('--test-timeout=120000'));
  assert.equal(args[0], '--test');
  assert.deepEqual(args.slice(-2), ['p/dist/test/a.test.js', 'p/dist/test/b.test.js']);
  assert.ok(args.indexOf('--test-concurrency=5') < args.indexOf('p/dist/test/a.test.js'));
});

test('这台机器的可用核数和物理内存取自 Node 自带的接口，都是正数', () => {
  const machine = machineSize();
  assert.ok(Number.isInteger(machine.cores) && machine.cores >= 1, String(machine.cores));
  assert.ok(machine.memoryBytes > 0, String(machine.memoryBytes));
});
