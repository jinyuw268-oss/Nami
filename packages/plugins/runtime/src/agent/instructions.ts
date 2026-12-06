// User's instructions are in context (04 Section 4.3, 4.8): sent between two steps Agent I'm not sure I'm seeing it. Put it in.inbox Parallel includes.instructions
// New assignments (retries, reassignments, returns) begin with all the things that have been seen before this mission, and then the whole task is reduced to a single one.instructions The section, not summarized.
// Instructions are the original words written by the user, not the model text. Attachments (Appendix).userAttachments Phase 2 is not in context (4.9).
import type { ModelMessage } from '@product/contracts';
import type { AgentId, EpochMs, Seq, TaskId, UserAttachment } from '@product/protocol';
import { renderAttachments, toAttachmentView } from './attachment-context.js';

/** Cycle reading.InstructionState Fields (%1)04b Section 15, Align top by structure*/
export interface InboxInstruction {
  seq: Seq; ts: EpochMs; kind: 'instruction' | 'approval_note'; agentId: AgentId; taskId?: TaskId; text: string;
  /** "immediately" (04 Section 4.3). There is always in the calculations; circulation is only true. When the current model is cancelled.*/
  urgent?: boolean;
  userAttachments?: UserAttachment[];
  includedIn?: { seq: Seq };
}

/** Paste attachment lines behind the original text. Return as you have without attachments, without changing a character.*/
export function withAttachmentLines(
  text: string, attachments: readonly UserAttachment[] | undefined, pathOf: ((attachment: UserAttachment) => string) | undefined, seesImages: boolean,
  purgedOf?: (attachment: UserAttachment) => boolean,
): string {
  if (pathOf === undefined || attachments === undefined || attachments.length === 0) return text;
  const lines = renderAttachments(attachments.map((attachment) => toAttachmentView(attachment, pathOf(attachment), purgedOf?.(attachment) === true)), seesImages).lines;
  return lines === '' ? text : `${text}\n${lines}`;
}

export type InboxInstructions = Readonly<Record<number, InboxInstruction>>;

/** Send this to me.Agent; with a mission only assigned to this mission... by serial number.*/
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

/** " World time "YYYY-MM-DD HH:MM UTC" (without)Date, CR-08); date converted from 1970-01-01 days of official calendar.*/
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

/** instructions Paragraph: All the instructions for this mission, in original language, with time (4.1).*/
export function instructionsSegment(
  items: readonly InboxInstruction[], pathOf?: (attachment: UserAttachment) => string, seesImages = false, purgedOf?: (attachment: UserAttachment) => boolean,
): ModelMessage {
  return {
    role: 'user', label: { kind: 'instructions' },
    content: [{ type: 'text', text: '【用户对这个任务的指示】' }, ...items.map((i) => ({ type: 'text' as const, text: withAttachmentLines(`${utcText(i.ts)}\n${i.text}`, i.userAttachments, pathOf, seesImages, purgedOf) }))],
  };
}

const NONE: ReadonlySet<number> = new Set();

/** On the list of the way forward.instructions# And this assignment has been read and left #mine The instructions from the inside.*/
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

/** Use that part of the list; re-entry after compression... and re-entry when there is no period, extrapolating the re-entry from the original rule.*/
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
