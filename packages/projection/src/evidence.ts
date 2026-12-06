// 证据 Evidence（04b 第 6.3 节）：从一个委派范围内的事件（scope.assignmentId 是它的）算出，不经模型；纯函数，同一份事件永远同一份证据（I-25）。
// 调用方按序号给事件；这里不再筛范围。费用（costMicros）要 03 的价格，阶段 1 不填。外部提供者的“外部报告条数”Evidence 没有这一栏（protocol 的暂定）。
import type { ArtifactId, EventEnvelope, Evidence, FileEffect, Seq, ToolCallId } from '@product/protocol';
import { asCore } from './rules/core.js';

const MAX_NOTABLE = 20;
const MAX_FILES = 100;
const MAX_ERRORS = 5;

type Notable = Evidence['notable'][number];

export function buildEvidence(events: readonly EventEnvelope[]): Evidence {
  const first = events[0];
  const last = events.at(-1);
  const model = { calls: 0, failed: 0, inputTokens: 0, outputTokens: 0 };
  const tools = { total: 0, ok: 0, failed: 0, rejected: 0, byTool: {} as Record<string, number> };
  const summaries = new Map<ToolCallId, string>();
  const notable: Notable[] = [];
  const files = new Map<string, { op: FileEffect['op']; sha256?: string; lastWriteSeq: Seq }>();
  const artifacts: ArtifactId[] = [];
  const approvals: Evidence['approvals'] = [];
  const errors: Evidence['errors'] = [];
  const messages = { sent: 0, received: 0 };
  let compactions = 0;
  let loopWarnings = 0;

  const note = (seq: Seq, toolCallId: ToolCallId, result: Notable['result'], changed: number): void => {
    if (notable.length < MAX_NOTABLE && (result !== 'ok' || changed > 0)) {
      notable.push({ seq, toolCallId, summary: summaries.get(toolCallId) ?? '', result, files: changed });
    }
  };
  const error = (seq: Seq, summary: string): void => {
    if (errors.length < MAX_ERRORS) errors.push({ seq, summary });
  };

  for (const event of events) {
    const e = asCore(event);
    switch (e.type) {
      case 'model.call_started': model.calls += 1; break;
      case 'model.call_finished':
        model.inputTokens += e.data.usage.input;
        model.outputTokens += e.data.usage.output;
        break;
      case 'model.call_failed':
        model.failed += 1;
        error(e.seq, `模型调用失败：${e.data.message}`);
        break;
      case 'tool.call_requested':
        tools.total += 1;
        tools.byTool[e.data.tool] = (tools.byTool[e.data.tool] ?? 0) + 1;
        summaries.set(e.data.toolCallId, e.data.summary);
        break;
      case 'tool.call_started': summaries.set(e.data.toolCallId, e.data.summary); break;
      case 'tool.call_finished': {
        if (e.data.ok) tools.ok += 1;
        else tools.failed += 1;
        for (const effect of e.data.effects) {
          files.set(effect.to ?? effect.path, { op: effect.op, ...(effect.sha256 === undefined ? {} : { sha256: effect.sha256 }), lastWriteSeq: e.seq });
        }
        note(e.seq, e.data.toolCallId, e.data.ok ? 'ok' : 'failed', e.data.effects.length);
        break;
      }
      case 'tool.call_failed':
        tools.failed += 1;
        note(e.seq, e.data.toolCallId, 'failed', 0);
        error(e.seq, `${summaries.get(e.data.toolCallId) ?? '工具调用'}：${e.data.error.message}`);
        break;
      case 'tool.call_rejected':
        tools.rejected += 1;
        note(e.seq, e.data.toolCallId, 'rejected', 0);
        break;
      case 'artifact.recorded': artifacts.push(e.data.artifactId); break;
      case 'approval.resolved': approvals.push({ approvalId: e.data.approvalId, decision: e.data.decision }); break;
      case 'message.sent': messages.sent += 1; break;
      case 'message.delivered': messages.received += 1; break;
      case 'agent.context_compacted': compactions += 1; break;
      case 'agent.loop_detected': loopWarnings += 1; break;
      default: break;
    }
  }

  const sortedTools: Record<string, number> = {};
  for (const name of Object.keys(tools.byTool).sort()) sortedTools[name] = tools.byTool[name] ?? 0;
  return {
    window: { fromSeq: first?.seq ?? 0, toSeq: last?.seq ?? 0, startedAt: first?.ts ?? 0, endedAt: last?.ts ?? 0 },
    model,
    tools: { ...tools, byTool: sortedTools },
    notable,
    files: [...files.keys()].sort().slice(0, MAX_FILES).flatMap((path) => {
      const file = files.get(path);
      return file === undefined ? [] : [{ path, ...file }];
    }),
    artifacts, approvals, errors, messages, compactions, loopWarnings,
  };
}
