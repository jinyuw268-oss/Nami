import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyServiceExit, JOURNAL_WRITE_FAILED, SERVICE_EXIT } from '@product/protocol';
import { describeExitCode } from '../src/exit-codes.js';

// 4 exit codes; values and classifications taken from protocol (a) The shell is no longer written by itself; tools The post-package process test is checking the real machine service.
test('说法跟着 protocol 的分类走：protocol 认得的码（SERVICE_EXIT 的四个）都有专门的说法，认不得的只报数字', () => {
  for (let code = 0; code < 256; code += 1) {
    const known = classifyServiceExit(code) !== 'unexpected';
    assert.equal(describeExitCode(code) !== `退出码 ${code}`, known, `退出码 ${code}`);
  }
  assert.deepEqual(Object.values(SERVICE_EXIT).map((code) => classifyServiceExit(code)).sort(), ['normal', 'start_failed', 'start_failed', 'write_failed']);
  assert.equal(SERVICE_EXIT.writeFailed, JOURNAL_WRITE_FAILED.exitCode);
});

test('退出码的说法：四个约定的码各有说法，别的码和被信号结束只报数字或信号', () => {
  assert.equal(describeExitCode(0), '本机服务自己退出了（退出码 0）');
  assert.equal(describeExitCode(1), '本机服务启动失败（退出码 1）');
  assert.equal(describeExitCode(2), '启动参数不对（退出码 2）');
  assert.equal(describeExitCode(74), '执行记录写不进去（退出码 74）');
  assert.equal(describeExitCode(137), '退出码 137');
  assert.equal(describeExitCode(null), '退出码 null');
});
