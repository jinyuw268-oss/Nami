import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyServiceExit, HANDSHAKE_FAILURES, JOURNAL_WRITE_FAILED, serviceExitCodeFor, SERVICE_EXIT, type ServiceExitKind,
} from '../../src/index.js';

// 08 Section 9.5 exit code table: values are copied from the document individually and not taken from the detected code.
test('[08 第 9.5 节] 四个退出码：0 正常、1 其他启动失败、2 启动参数不对、74 执行记录写入失败', () => {
  assert.deepEqual({ ...SERVICE_EXIT }, { ok: 0, failed: 1, badArguments: 2, writeFailed: 74 });
  assert.equal(SERVICE_EXIT.writeFailed, JOURNAL_WRITE_FAILED.exitCode);
  assert.equal(Object.isFrozen(SERVICE_EXIT), true);
});

test('[08 第 9.5 节] 退出码属于哪一种：0 正常；1、2 启动失败；74 写入失败；其余和没有退出码都按意外退出', () => {
  const expected: ReadonlyArray<readonly [number | null, ServiceExitKind]> = [
    [0, 'normal'], [1, 'start_failed'], [2, 'start_failed'], [74, 'write_failed'],
    [3, 'unexpected'], [73, 'unexpected'], [75, 'unexpected'], [127, 'unexpected'], [137, 'unexpected'], [143, 'unexpected'], [255, 'unexpected'], [-1, 'unexpected'],
    [1.5, 'unexpected'], [Number.NaN, 'unexpected'], [null, 'unexpected'],
  ];
  for (const [code, kind] of expected) assert.equal(classifyServiceExit(code), kind, String(code));
});

test('[08 第 9.5 节] 握手失败的码对应的退出码：bad_arguments 是 2，journal_write_failed 是 74，其余都是 1', () => {
  assert.equal(serviceExitCodeFor('bad_arguments'), 2);
  assert.equal(serviceExitCodeFor(JOURNAL_WRITE_FAILED.code), 74);
  for (const code of HANDSHAKE_FAILURES.filter((entry) => entry !== 'bad_arguments')) assert.equal(serviceExitCodeFor(code), 1, code);
});

test('[08 第 9.5 节] 退出码对应的种类和失败码对得上：启动失败的码退出后都被认成启动失败，写入失败被认成写入失败', () => {
  for (const code of HANDSHAKE_FAILURES) assert.equal(classifyServiceExit(serviceExitCodeFor(code)), 'start_failed', code);
  assert.equal(classifyServiceExit(serviceExitCodeFor(JOURNAL_WRITE_FAILED.code)), 'write_failed');
});
