import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AssertionError } from 'node:assert';
import path from 'node:path';
import type { TestEvent } from 'node:test/reporters';
import ndjson, { toLine } from '../../reporters/ndjson.js';

const cwd = path.resolve('repo');
const where = { file: path.join(cwd, 'packages/a/dist/test/x.test.js'), line: 3, column: 5 };
const ids = { parentId: undefined, tags: [], testId: 1, testNumber: 1 };

test('通过：带名字、类型、位置（相对仓库根）、耗时', () => {
  const event: TestEvent = { type: 'test:pass', data: { ...where, ...ids, name: '[CR-16] 例子', nesting: 1, details: { duration_ms: 1.5, type: 'test' } } };
  assert.deepEqual(toLine(event, cwd), { event: 'pass', name: '[CR-16] 例子', type: 'test', nesting: 1, file: 'packages/a/dist/test/x.test.js', line: 3, column: 5, durationMs: 1.5 });
});

test('跳过与待办照实记下，由 verify 判失败', () => {
  const event: TestEvent = { type: 'test:pass', data: { ...where, ...ids, name: 's', nesting: 0, skip: true, details: { duration_ms: 0, type: 'test' } } };
  assert.equal(toLine(event, cwd)?.skip, true);
});

test('失败：取出断言错误的说明、期望与实际', () => {
  const cause = new AssertionError({ actual: 1, expected: 2, operator: 'strictEqual' });
  const error = Object.assign(new Error('test failed'), { cause, code: 'ERR_TEST_FAILURE', failureType: 'testCodeFailure' });
  const event: TestEvent = { type: 'test:fail', data: { ...where, ...ids, name: 'f', nesting: 0, details: { duration_ms: 2, type: 'test', error } } };
  const line = toLine(event, cwd);
  assert.equal(line?.event, 'fail');
  assert.deepEqual(line?.error, { message: cause.message, code: 'ERR_TEST_FAILURE', failureType: 'testCodeFailure', expected: '2', actual: '1' });
});

test('汇总与诊断各一行；其余事件不写', () => {
  const counts = { cancelled: 0, passed: 3, skipped: 0, suites: 1, tests: 3, todo: 0, topLevel: 2 };
  assert.deepEqual(toLine({ type: 'test:summary', data: { counts, duration_ms: 9, file: undefined, success: true } }, cwd), { event: 'summary', file: null, counts, durationMs: 9, success: true });
  assert.deepEqual(toLine({ type: 'test:diagnostic', data: { message: 'tests 3', nesting: 0, level: 'info' } }, cwd), { event: 'diagnostic', message: 'tests 3' });
  assert.equal(toLine({ type: 'test:start', data: { ...where, ...ids, name: 'x', nesting: 0 } }, cwd), undefined);
});

test('报告器逐行输出 JSON', async () => {
  async function* events(): AsyncGenerator<TestEvent> {
    yield { type: 'test:diagnostic', data: { message: 'a', nesting: 0, level: 'info' } };
    yield { type: 'test:diagnostic', data: { message: 'b', nesting: 0, level: 'info' } };
  }
  const out: string[] = [];
  for await (const chunk of ndjson(events())) out.push(chunk);
  assert.deepEqual(out, ['{"event":"diagnostic","message":"a"}\n', '{"event":"diagnostic","message":"b"}\n']);
});
