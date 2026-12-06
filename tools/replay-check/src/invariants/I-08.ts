// I-08 Pre-judgement and enforcement (Section 10): Each article tool.call_started The same call was made before (toolCallId It's a "B"policy.decided;as determined ask I'm sorry.
// There's a warrant for both.approval.resolved; same call has been made deny, handover or the most recent approval was rejected, cancelled and no longer available tool.call_started.
// Approval by approvalId Return to Call: approval.requested It's...toolCallId Or the parts of the verdict.approvalId.
// No: The pre-design review is done first. No bottom input or navigation is sent before approval.browser.page_loaded Stage four is not there, not here.
// Partial Export: Call tool.call_requested Not in the range. Not in the range.
import type { EventEnvelope } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';
import { fromFirst, text } from './lookup.js';

interface Call { decisions: EventEnvelope[]; approvals: EventEnvelope[]; requested: boolean }

export const invariant: InvariantCheck = {
  id: 'I-08',
  check(record) {
    const violations: Violation[] = [];
    const calls = new Map<string, Call>();
    const callOfApproval = new Map<string, string>();
    const callOf = (id: string): Call => {
      let call = calls.get(id);
      if (call === undefined) calls.set(id, (call = { decisions: [], approvals: [], requested: false }));
      return call;
    };
    let checked = 0;
    for (const event of record.events) {
      const toolCallId = text(event, 'toolCallId');
      const approvalId = text(event, 'approvalId');
      if (event.type === 'tool.call_requested' && toolCallId !== undefined) callOf(toolCallId).requested = true;
      else if (event.type === 'policy.decided' && toolCallId !== undefined) {
        callOf(toolCallId).decisions.push(event);
        if (approvalId !== undefined) callOfApproval.set(approvalId, toolCallId);
      } else if (event.type === 'approval.requested' && approvalId !== undefined && toolCallId !== undefined) callOfApproval.set(approvalId, toolCallId);
      else if (event.type === 'approval.resolved' && approvalId !== undefined) {
        const owner = callOfApproval.get(approvalId);
        if (owner !== undefined) callOf(owner).approvals.push(event);
      } else if (event.type === 'tool.call_started' && toolCallId !== undefined) {
        const call = callOf(toolCallId);
        if (!call.requested && !fromFirst(record)) continue;
        checked += 1;
        const last = call.decisions.at(-1);
        const refused = call.decisions.find((d) => text(d, 'decision') === 'deny' || text(d, 'decision') === 'handover');
        const askedAt = call.decisions.findLast((d) => text(d, 'decision') === 'ask')?.seq ?? 0;
        const answer = call.approvals.filter((a) => a.seq > askedAt).at(-1);
        let problem: string | undefined;
        if (last === undefined) problem = '之前没有这个调用的 policy.decided';
        else if (refused !== undefined) problem = `第 ${refused.seq} 条判定为 ${text(refused, 'decision') ?? ''}，之后不该开始`;
        else if (text(last, 'decision') === 'ask' && text(answer ?? last, 'decision') !== 'approved') {
          problem = answer === undefined ? `第 ${last.seq} 条判定为 ask，开始前没有批准` : `第 ${answer.seq} 条审批结果是 ${text(answer, 'decision') ?? ''}，没有批准`;
        }
        if (problem !== undefined) {
          violations.push({ seq: event.seq, message: `工具调用 ${toolCallId}：${problem}`, basis: [...call.decisions, ...call.approvals].map((e) => e.seq) });
        }
      }
    }
    return { checked, violations };
  },
};
