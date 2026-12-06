// 用户的指示进上下文（04 第 4.3、4.8 节）：两步之间取发给这个 Agent、对着这个任务或没指定任务、还没看到的，放进 inbox 并列进 includes.instructions
// 新委派（重试、改派、退回）开头带上这个任务以前看过的全部，压缩以后这个任务的全部单独成 instructions 段，不被摘要掉。
// 指示是用户写的原话，不是模型文字。附件（userAttachments）阶段 2 才进上下文（4.9）。
import type { ModelMessage } from '@product/contracts';
import type { AgentId, EpochMs, Seq, TaskId, UserAttachment } from '@product/protocol';
import { renderAttachments, toAttachmentView } from './attachment-context.js';

/** 循环读的 InstructionState 字段（04b 第 15 节），按结构对上。 */
export interface InboxInstruction {
  seq: Seq; ts: EpochMs; kind: 'instruction' | 'approval_note'; agentId: AgentId; taskId?: TaskId; text: string;
  /** “立即”（04 第 4.3 节）。推算里总有；循环只在 true 时取消进行中的模型调用。 */
  urgent?: boolean;
  userAttachments?: UserAttachment[];
  includedIn?: { seq: Seq };
}

/** 把附件行贴到原文后面。没有附件时原样返回，不改一个字符。 */
export function withAttachmentLines(
  text: string, attachments: readonly UserAttachment[] | undefined, pathOf: ((attachment: UserAttachment) => string) | undefined, seesImages: boolean,
  purgedOf?: (attachment: UserAttachment) => boolean,
): string {
  if (pathOf === undefined || attachments === undefined || attachments.length === 0) return text;
  const lines = renderAttachments(attachments.map((attachment) => toAttachmentView(attachment, pathOf(attachment), purgedOf?.(attachment) === true)), seesImages).lines;
  return lines === '' ? text : `${text}\n${lines}`;
}

export type InboxInstructions = Readonly<Record<number, InboxInstruction>>;

/** 发给这个 Agent 的；带任务的只给这个任务的委派。按序号先后。 */
export function instructionsFor(state: InboxInstructions, agentId: AgentId, taskId: TaskId): InboxInstruction[] {
  return Object.values(state).filter((i) => i.agentId === agentId && (i.taskId === undefined || i.taskId === taskId)).sort((a, b) => a.seq - b.seq);
}

export function inboxInstruction(
  i: InboxInstruction, pathOf?: (attachment: UserAttachment) => string, seesImages = false, purgedOf?: (attachment: UserAttachment) => boolean,
): ModelMessage {
  const source = i.kind === 'approval_note' ? '【用户的指示（审批时附的话）】' : '【用户的指示】';
  return { role: 'user', label: { kind: 'inbox.instruction', ref: String(i.seq) }, content: [{ type: 'text', text: withAttachmentLines(`${source}\n${i.text}`, i.userAttachments, pathOf, seesImages, purgedOf) }] };
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** 世界时 “YYYY-MM-DD HH:MM UTC”（不经 Date，CR-08）；日期按公历从 1970-01-01 起的天数换算。 */
export function utcText(ts: EpochMs): string {
  const days = Math.floor(ts / 86_400_000);
  const minutes = Math.floor((ts - days * 86_400_000) / 60_000);
  const z = days + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  return `${year}-${pad(month)}-${pad(day)} ${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)} UTC`;
}

/** instructions 段：这个任务的全部指示原文，带时间（4.1）。 */
export function instructionsSegment(
  items: readonly InboxInstruction[], pathOf?: (attachment: UserAttachment) => string, seesImages = false, purgedOf?: (attachment: UserAttachment) => boolean,
): ModelMessage {
  return {
    role: 'user', label: { kind: 'instructions' },
    content: [{ type: 'text', text: '【用户对这个任务的指示】' }, ...items.map((i) => ({ type: 'text' as const, text: withAttachmentLines(`${utcText(i.ts)}\n${i.text}`, i.userAttachments, pathOf, seesImages, purgedOf) }))],
  };
}

const NONE: ReadonlySet<number> = new Set();

/** 继续时清单里的 instructions 段，以及这次委派已经看过、还要留在 #mine 里的指示。 */
export function resumeInstructions(
  kept: readonly ModelMessage[], compacted: boolean, seen: readonly InboxInstruction[], firstSeq: number,
): { carried: InboxInstruction[]; mine: InboxInstruction[]; kept?: ModelMessage[]; already: ReadonlySet<number> } {
  const carried = seen.filter((i) => i.includedIn !== undefined && i.includedIn.seq < firstSeq);
  const mine = seen.filter((i) => i.includedIn !== undefined && i.includedIn.seq >= firstSeq);
  const already = new Set<number>();
  if (kept.length > 0) {
    for (const item of carried) already.add(item.seq);
    if (compacted) for (const item of mine) already.add(item.seq);
  }
  return { carried, mine, ...(kept.length === 0 ? {} : { kept: [...kept] }), already };
}

/** 有清单里的段就用那段；压缩之后新收进的再并上。没有段时按原来的规则从推算重拼。 */
export function segmentInstructions(
  kept: readonly ModelMessage[] | undefined, compacted: boolean, carried: readonly InboxInstruction[], mine: readonly InboxInstruction[], already?: ReadonlySet<number>,
  pathOf?: (attachment: UserAttachment) => string, seesImages = false, purgedOf?: (attachment: UserAttachment) => boolean,
): ModelMessage[] {
  const seen = already ?? NONE;
  if (kept !== undefined && kept.length > 0) {
    const extra = compacted ? mine.filter((i) => !seen.has(i.seq)) : [];
    return extra.length === 0 ? [...kept] : [...kept, instructionsSegment(extra, pathOf, seesImages, purgedOf)];
  }
  const items = compacted ? [...carried, ...mine] : [...carried];
  return items.length === 0 ? [] : [instructionsSegment(items, pathOf, seesImages, purgedOf)];
}
