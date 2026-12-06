// approval.already_resolved It's...details (05 Section 8.2,08 Section 7.3: resolution It's all the ones that set the results.approval.resolved No, not later.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alreadyResolvedDetails, approvalResolutionSummary, type AlreadyResolvedDetails, type ApprovalResolutionSummary } from '../src/index.js';

const FROM_PHONE: ApprovalResolutionSummary = {
  decision: 'approved', scope: 'task', by: 'user', deviceId: 'dev_01J0000000000000000000000A', at: 1_762_000_000_000, seq: 42,
};

test('[I-08] 已生效的结果：decision、by 同 approval.resolved；scope 批准时才有，deviceId 手机定的才有；at、seq 必填', () => {
  const details: AlreadyResolvedDetails = { resolution: FROM_PHONE };
  assert.equal(alreadyResolvedDetails.check(details).ok, true);
  const { scope: _scope, deviceId: _device, ...denied } = FROM_PHONE;
  assert.equal(approvalResolutionSummary.check({ ...denied, decision: 'denied' }).ok, true);
  for (const by of ['user', 'service_restart', 'reviewer', 'grant', 'mode_change', 'system']) {
    assert.equal(approvalResolutionSummary.check({ ...denied, decision: 'aborted', by }).ok, true, by);
  }
  assert.equal(approvalResolutionSummary.check({ ...FROM_PHONE, by: 'timeout' }).ok, false);
  assert.equal(approvalResolutionSummary.check({ ...FROM_PHONE, decision: 'expired' }).ok, false);
  assert.equal(approvalResolutionSummary.check({ ...FROM_PHONE, deviceId: 'phone-1' }).ok, false);
  assert.equal(approvalResolutionSummary.check({ ...FROM_PHONE, seq: 0 }).ok, false);
  const { at: _at, ...noTime } = FROM_PHONE;
  assert.equal(approvalResolutionSummary.check(noTime).ok, false);
  assert.equal(alreadyResolvedDetails.check({ resolution: FROM_PHONE, extra: 1 }).ok, false);
});
