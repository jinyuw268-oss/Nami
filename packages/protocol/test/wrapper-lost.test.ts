// The packaging process was not accompanied by late interception (01 § 3,04 § 5.5, 5.7, 06 § 4.4,4.5): event shapes were taken into the document.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sandboxDeniedData, toolCallFailedData } from '../src/index.js';

const TCL = 'tcl_01J0000000000000000000000A';

test('[I-02] tool.call_failed：sandbox_wrapper_lost 是工具提供者的错误种类，带 started: true、outcome: unknown；started 必填', () => {
  const lost = { toolCallId: TCL, error: { kind: 'sandbox_wrapper_lost', message: '命令可能已经运行，结果未知' }, started: true, outcome: 'unknown' };
  assert.equal(toolCallFailedData.check(lost).ok, true);
  const { started: _started, ...noStarted } = lost;
  assert.equal(toolCallFailedData.check(noStarted).ok, false);
  assert.equal(toolCallFailedData.check({ ...lost, outcome: 'maybe' }).ok, false);
});

test('[1-6] sandbox.denied：late 可省，结果定下以后才到的写 true', () => {
  const denied = {
    denialId: 'dny_01J0000000000000000000000A', subject: { kind: 'tool_call', toolCallId: TCL, agentId: 'agt_01J0000000000000000000000A' },
    op: 'write', target: 'unknown', detectedBy: 'os_report', held: false,
  };
  assert.equal(sandboxDeniedData.check(denied).ok, true);
  assert.equal(sandboxDeniedData.check({ ...denied, late: true }).ok, true);
  assert.equal(sandboxDeniedData.check({ ...denied, late: 'yes' }).ok, false);
});
