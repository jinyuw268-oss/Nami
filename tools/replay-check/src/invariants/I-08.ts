// I-08 先判定后执行（01 第 10 节）：每条 tool.call_started 之前有同一调用（toolCallId）的 policy.decided；判定为 ask 的，
// 两者之间有批准的 approval.resolved；同一调用有过 deny、handover 的判定，或最近一次审批被拒、作废的，之后不再有 tool.call_started。
// 审批按 approvalId 归到调用：approval.requested 的 toolCallId，或判定里带的 approvalId。
// 没查：派发前复核为先问时“批准之前没发出底层输入或导航”要对照辅助程序日志和 browser.page_loaded，阶段 4 才有，这里不查。
// 部分导出：调用的 tool.call_requested 不在范围里的（判定可能在范围之前）不查。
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
