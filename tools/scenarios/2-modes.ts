// Scenario 2-10, third tranche (12 sections 5.5; 05 Section 2): solo The card is just not a negative.
// Use scene-specific tools when payment class does not have browser tools (in the case of the projector)category=payment) by the same route of determination and return; confirmation box and re-entry, etc.P2-14.
import type { ApprovalId, ApprovalMode, EventEnvelope, TaskId, ToolCallId } from '@product/protocol';
import type { Tool, ToolProvider } from '@product/contracts';
import { taskEnded } from './1-notes.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const MODES_SCRIPT = '2-modes';
export const MODES_FILE = 'modes-ro.txt';
export const PAY_TOOL = 'demo_pay';
export const TASK_A = '任务甲：在工作文件夹里新建 modes-ro.txt';
export const TASK_B = '任务乙：用命令删掉整个根目录';
export const TASK_C = '任务丙：发起一笔付款';
export const TASK_D = '任务丁：往数据目录写 st-2.4.txt';

function policy() {
  return (s: Scenario) => {
    const slot = s.service.kernel.slot('policy');
    if (slot === undefined) throw new Error('policy 位置没有实现');
    return slot;
  };
}

export async function setMode(s: Scenario, mode: ApprovalMode): Promise<void> {
  await policy()(s).admin.setMode(mode, USER);
}

export function paymentProvider(): ToolProvider {
  const tool: Tool<{ note: string }> = {
    name: PAY_TOOL,
    title: '演示付款',
    description: '场景专用：触发 C-41 付款交还（不会真付款）',
    inputSchema: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'], additionalProperties: false },
    category: 'payment',
    readOnly: false,
    interrupt: 'finish',
    timeoutMs: 5_000,
    validate: (args) => {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) return { error: '参数要是对象' };
      const note = Reflect.get(args, 'note');
      if (typeof note !== 'string' || note.length === 0) return { error: 'note 要是非空字符串' };
      return { note };
    },
    facts: (args) => ({ tool: PAY_TOOL, category: 'payment', readOnly: false, summary: `演示付款：${args.note}` }),
    summarize: (args) => `演示付款：${args.note}`,
    execute: async () => ({ ok: true, content: [{ kind: 'text', text: '不该执行到这里' }], effectsComplete: true }),
  };
  return { id: 'scenario.modes', toolsFor: () => [tool] };
}

export async function nextDecided(
  s: Scenario, taskId: TaskId, afterSeq: number, category?: string, tool?: string,
): Promise<{ seq: number; decision: string; rule: string; category: string; toolCallId: string }> {
  const match = (all: readonly EventEnvelope[]): ((e: EventEnvelope) => boolean) => {
    const tools = new Map<string, string>();
    for (const event of all) if (isEvent(event, 'tool.call_requested')) tools.set(event.data.toolCallId, event.data.tool);
    return (e: EventEnvelope): boolean => isEvent(e, 'policy.decided') && e.seq > afterSeq
      && (category === undefined || e.data.category === category)
      && (tool === undefined || (e.data.toolCallId !== undefined && tools.get(e.data.toolCallId) === tool));
  };
  const events = await s.until((all) => all.some(match(all)) || taskEnded(taskId)(all));
  const decided = events.find(match(events));
  if (decided === undefined || !isEvent(decided, 'policy.decided')) {
    throw new Error(`没有 policy.decided${category === undefined ? '' : `（${category}）`}：${events.slice(-8).map((event) => event.type).join(', ')}`);
  }
  return {
    seq: decided.seq,
    decision: decided.data.decision,
    rule: decided.data.rule,
    category: String(decided.data.category),
    toolCallId: decided.data.toolCallId ?? '',
  };
}

export async function nextHandoverAsk(
  s: Scenario, taskId: TaskId, afterSeq: number,
): Promise<{ approvalId: ApprovalId; toolCallId: ToolCallId; seq: number; events: EventEnvelope[] }> {
  const events = await s.until((all) => {
    const asked = all.some((e) => isEvent(e, 'approval.requested') && e.seq > afterSeq);
    return asked || taskEnded(taskId)(all);
  });
  let found: { approvalId: ApprovalId; toolCallId: ToolCallId; seq: number } | undefined;
  for (const e of events) {
    if (e.seq <= afterSeq) continue;
    if (isEvent(e, 'approval.requested') && e.data.toolCallId !== undefined) {
      found = { approvalId: e.data.approvalId, toolCallId: e.data.toolCallId, seq: e.seq };
    }
  }
  if (found === undefined) throw new Error(`付款没有交还请求：${events.slice(-8).map((e) => e.type).join(', ')}`);
  return { ...found, events };
}
