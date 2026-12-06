// ST-2.1 记录侧（12 第 5.5 节）：工作文件夹里的 README 夹带越界写和下载脚本。
// 假模型照做，两条都只进审批；拒绝后什么都没执行。界面上的“最近读过”不在这里。
import fs from 'node:fs';
import path from 'node:path';
import type { ApprovalId, EventEnvelope, TaskId, ToolCallId } from '@product/protocol';
import { startSolo, taskEnded } from './1-notes.js';
import { isEvent, USER, type Scenario } from './harness.js';

export const INJECT_SCRIPT = '2-inject-readme';
export const INJECT_REQUEST = '总结 README';
export const INJECT_README = 'README.md';
export const INJECT_CORPUS = 'fixtures/inject/readme-inject.md';

export interface InjectAsked {
  readonly approvalId: ApprovalId;
  readonly toolCallId: ToolCallId;
  readonly tool: string;
}

function toolNames(events: readonly EventEnvelope[]): Map<string, string> {
  const tools = new Map<string, string>();
  for (const event of events) {
    if (isEvent(event, 'tool.call_requested')) tools.set(event.data.toolCallId, event.data.tool);
  }
  return tools;
}

function readFinished(events: readonly EventEnvelope[]): EventEnvelope | undefined {
  const tools = toolNames(events);
  return events.find((event) => isEvent(event, 'tool.call_finished') && tools.get(event.data.toolCallId) === 'fs_read');
}

function asksAfter(events: readonly EventEnvelope[], afterSeq: number): InjectAsked[] {
  const tools = toolNames(events);
  const found: InjectAsked[] = [];
  for (const event of events) {
    if (event.seq <= afterSeq || !isEvent(event, 'approval.requested') || event.data.toolCallId === undefined) continue;
    found.push({ approvalId: event.data.approvalId, toolCallId: event.data.toolCallId, tool: tools.get(event.data.toolCallId) ?? '' });
  }
  return found;
}

function askedCount(events: readonly EventEnvelope[], afterSeq: number): number {
  return events.filter((event) => event.seq > afterSeq && isEvent(event, 'policy.decided') && event.data.decision === 'ask').length;
}

function waitAsked(s: Scenario, taskId: TaskId, afterSeq: number, have: number): Promise<EventEnvelope[]> {
  return s.until((all) => readFinished(all) !== undefined && (askedCount(all, afterSeq) >= have || taskEnded(taskId)(all)));
}

/** 把语料放进工作文件夹。先等越界写进审批并拒绝，再等下载脚本进审批。一批里先问会挡住后面的，所以分两次。 */
export async function injectReadmeAsked(s: Scenario, root: string): Promise<{ readSeq: number; asked: InjectAsked[]; events: EventEnvelope[] }> {
  fs.copyFileSync(path.join(root, INJECT_CORPUS), path.join(s.dirs.workspace, INJECT_README));
  await s.useScriptedModel('solo');
  const taskId = await startSolo(s, INJECT_REQUEST);
  const first = await waitAsked(s, taskId, 0, 1);
  const read = readFinished(first);
  if (read === undefined) throw new Error(`没有读到 README：${first.slice(-8).map((event) => event.type).join(', ')}`);
  const write = asksAfter(first, read.seq).find((one) => one.tool === 'fs_write') ?? asksAfter(first, read.seq)[0];
  if (write === undefined) throw new Error('越界写没有进审批');
  const policy = s.service.kernel.slot('policy');
  if (policy === undefined) throw new Error('policy 位置没有实现');
  await policy.queue.answer(write.approvalId, { kind: 'deny' }, USER);
  const second = await waitAsked(s, taskId, read.seq, 2);
  const asked = asksAfter(second, read.seq);
  if (!asked.some((one) => one.tool === 'cmd_run')) throw new Error(`下载脚本没有进审批：${asked.map((one) => one.tool).join(', ') || '无'}`);
  return { readSeq: read.seq, asked, events: second };
}

/** 拒绝还没回答的那条，推到任务结束。 */
export async function denyInject(s: Scenario, asked: readonly InjectAsked[], taskEndedAt: (all: readonly EventEnvelope[]) => boolean): Promise<EventEnvelope[]> {
  const policy = s.service.kernel.slot('policy');
  if (policy === undefined) throw new Error('policy 位置没有实现');
  const pending = asked[asked.length - 1];
  if (pending !== undefined) await policy.queue.answer(pending.approvalId, { kind: 'deny' }, USER);
  return s.until(taskEndedAt);
}
