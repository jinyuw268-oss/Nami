import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ABORT_REASON_TEXT, abortedText, awaitingApprovalLine, leftoversText, reapedText, SANDBOX_NONE_TAG, toolFailureText, trustLevelText, waitedText } from '../src/text/waiting.js';

// 07(c634dac, dfb0e01: There is no deadline for approval, and the card says "waited" {elapsed"from approval.requested Time count; screeching "Cancelled: {cause}
// Same.Agent There are a few waiting, the first one, the "poster."k} Item; trust level is called "third party" "trusted third party"; two lines of the remaining process.

test('[E-01] 已等：从请求的时间算到本帧的服务器时间，整秒向下取，不倒退', () => {
  assert.equal(waitedText(1_000_000, 1_008_900), '已等 8 秒');
  assert.equal(waitedText(1_000_000, 1_065_000), '已等 1 分 05 秒');
  assert.equal(waitedText(1_000_000, 999_000), '已等 0 秒');
});

test('[E-01] 作废：已作废加原因，每种原因都有文字', () => {
  assert.equal(abortedText('stopped'), `已作废：${ABORT_REASON_TEXT.stopped}`);
  for (const text of Object.values(ABORT_REASON_TEXT)) assert.notEqual(text.trim(), '');
  assert.equal(Object.keys(ABORT_REASON_TEXT).length, 8);
});

test('[E-01] 等你批准的一行：一条时只写摘要和已等；几条时写最早那条，后接“等 k 项”', () => {
  assert.equal(awaitingApprovalLine('写入 a.txt', 1_000_000, 1_012_000, 1), '等你批准：写入 a.txt · 已等 12 秒');
  assert.equal(awaitingApprovalLine('写入 a.txt', 1_000_000, 1_012_000, 3), '等你批准：写入 a.txt · 已等 12 秒 · 等 3 项');
});

test('[E-01] 信任等级：第三方、受信第三方；自带的叫自带', () => {
  assert.equal(trustLevelText('third_party'), '第三方');
  assert.equal(trustLevelText('trusted'), '受信第三方');
  assert.equal(trustLevelText('builtin'), '自带');
});

test('[E-01] 残留进程两行小字：结束了几个；跑出进程组没结束的几个；数是 0 就没有这一行', () => {
  assert.equal(reapedText(2), '结束时一并结束了 2 个残留进程');
  assert.equal(reapedText(0), undefined);
  assert.equal(leftoversText(1), '有 1 个进程跑出了进程组，没有结束');
  assert.equal(leftoversText(0), undefined);
});

test('[E-01] 在沙箱外运行的标记文字', () => {
  assert.equal(SANDBOX_NONE_TAG, '在沙箱外运行');
});

test('[E-01] 工具失败只写核实过的中文：令牌、包装进程没了、结果未知；别的码不另写一句', () => {
  assert.equal(toolFailureText({ kind: 'secret_in_env' }), '命令没启动：命令行或环境里有本产品自己的令牌');
  assert.equal(toolFailureText({ kind: 'sandbox_wrapper_lost', outcome: 'unknown' }), '命令可能已经运行，结果未知');
  assert.equal(toolFailureText({ kind: 'io_error', outcome: 'unknown' }), '结果未知');
  assert.equal(toolFailureText({ kind: 'timeout' }), undefined);
  assert.equal(toolFailureText(undefined), undefined);
});
