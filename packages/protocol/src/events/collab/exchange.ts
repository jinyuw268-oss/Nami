// artifact, handoff, message Three areas (01 Section 3.4; data exposure)04b Sections 2.4, 2.5, 6.7, 7)
// Phase 1 Acceptance and inspection 1-1 verification artifact.recorded and message.sent (01 Section 4.2 ) Handover fromStillBusy, sameAgent Recording at writing (I-26).
import { defineEvents } from '../../catalog.js';
import { blobRef, type BlobRef, type EpochMs } from '../../envelope.js';
import { id, type AgentId, type ArtifactId, type AssignmentId, type HandoffId, type MessageId, type ModelCallId, type TaskId, type ToolCallId } from '../../ids.js';
import { array, boolean, literal, named, object, oneOf, optional, refine, union, type Schema } from '../../schema.js';
import { epochMs, sha256Hex, textField, userAttachment, type TextField, type UserAttachment } from '../shared.js';
import { count, nonEmpty } from './common.js';

/** One output that was systematically reconciled (in thousands of United States dollars)04b Section 2.4; 01 Section 7.2 WorldState.artifacts- With the same name.*/
export interface ArtifactRecordedData {
  artifactId: ArtifactId; taskId: TaskId; assignmentId: AssignmentId;
  kind: 'file' | 'text' | 'url'; name: TextField;                      // It's a file.name is the filename (system acquisition)
  path?: string; blob?: BlobRef;                                       // Documentation 50 MB A copy of the memory exceeding the summary; text is stored as large pieces
  sha256?: string; size?: number; url?: string;
  producedBy: ToolCallId | null;       // Last tool to write it called
  writes: ToolCallId[];                // All of its calls are written in this assignment.
  expectedKey?: string;                // Corresponding expected outputs
  origin: 'new' | 'existing';          // Whether this assignment should be written
  basis?: 'mtime';                     // effects Incomplete, this time as modified (04b Section 6.1, Article 2
  visited?: boolean;                   // Whether the web site output was opened by the browser in this assignment
}
export const artifactRecordedData: Schema<ArtifactRecordedData> = named('ArtifactRecordedData', object({
  artifactId: id('art'), taskId: id('tsk'), assignmentId: id('asg'), kind: oneOf(['file', 'text', 'url']), name: textField,
  path: optional(nonEmpty), blob: optional(blobRef), sha256: optional(sha256Hex), size: optional(count), url: optional(nonEmpty),
  producedBy: union(id('tcl'), literal(null)), writes: array(id('tcl')), expectedKey: optional(nonEmpty), origin: oneOf(['new', 'existing']),
  basis: optional(literal('mtime')), visited: optional(boolean()),
}));

/** One handover (over)04b Section 2.5)forTaskId Yes null No downstream, return to the appointing authority.*/
export interface HandoffDeliveredData {
  handoffId: HandoffId; fromAgentId: AgentId; toAgentId: AgentId; artifacts: ArtifactId[];
  fromTaskId: TaskId; forTaskId: TaskId | null;
  fromStillBusy: boolean;              // Is there any other uncompleted assignment for the surrender at the time of writing (see below).04b Section 6.7)
  sameAgent: boolean;
}
export const handoffDeliveredData: Schema<HandoffDeliveredData> = named('HandoffDeliveredData', object({
  handoffId: id('hof'), fromAgentId: id('agt'), toAgentId: id('agt'), artifacts: array(id('art')), fromTaskId: id('tsk'),
  forTaskId: union(id('tsk'), literal(null)), fromStillBusy: boolean(), sameAgent: boolean(),
}));

/** The Party of the Message (04b Section 2.5: Sender may be system and recipient may be you.*/
export type Party = { kind: 'agent'; agentId: AgentId } | { kind: 'user' } | { kind: 'system' };
const agentParty = object({ kind: literal('agent'), agentId: id('agt') });
const userParty = object({ kind: literal('user') });
export const party: Schema<Party> = named('Party', union(agentParty, userParty, object({ kind: literal('system') })));

/** A message.04b Section 2.5)summary, body Yes.TextField: Agent It's a model text, you and the system write a regular string.*/
export interface MessageSentData {
  messageId: MessageId; from: Party; to: Exclude<Party, { kind: 'system' }>;
  kind: 'question' | 'answer' | 'notice' | 'chat';
  summary: TextField;                  // One word, on the line of dialogue.
  body: TextField;                     // More than 16 KB Save as Large Thread
  inReplyTo?: MessageId;
  attachments?: ArtifactId[];          // Outputs produced in time of delivery
  userAttachments?: UserAttachment[];  // You're answering questions, only from For you, kind Yes answer Sometimes (04b Section 2.6; Phase 2
  deadline?: EpochMs;                  // Agent Time limit for answering questions between them; questions asked are not taken up and are always awaited (04b Section 7)
  route: 'next_call' | 'wake' | 'consult' | 'held' | 'user';   // How?04b Section 7)
}
export const messageSentData: Schema<MessageSentData> = named('MessageSentData', refine(
  object({
    messageId: id('msg'), from: party, to: union(agentParty, userParty), kind: oneOf(['question', 'answer', 'notice', 'chat']),
    summary: textField, body: textField, inReplyTo: optional(id('msg')), attachments: optional(array(id('art'))),
    userAttachments: optional(array(userAttachment)), deadline: optional(epochMs),
    route: oneOf(['next_call', 'wake', 'consult', 'held', 'user']),
  }),
  'userAttachments 只在 from 为你、kind 为 answer 时有（04b 第 2.6 节）',
  (m) => m.userAttachments === undefined || (m.from.kind === 'user' && m.kind === 'answer'),
));

export interface MessageDeliveredData { messageId: MessageId; modelCallId: ModelCallId }
export const messageDeliveredData: Schema<MessageDeliveredData> = named('MessageDeliveredData', object({ messageId: id('msg'), modelCallId: id('mdl') }));

export interface ExchangeEventData {
  'artifact.recorded': ArtifactRecordedData;
  'handoff.delivered': HandoffDeliveredData;
  'message.sent': MessageSentData;
  'message.delivered': MessageDeliveredData;
}

// It's not written, not required.corr: handoff.delivered Use handoffId (01 Section 2.3); remaining tentative optional.
export const EXCHANGE_EVENTS = defineEvents<ExchangeEventData>({
  'artifact.recorded': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: artifactRecordedData, blobs: 'optional' },
  'handoff.delivered': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'required', payload: handoffDeliveredData, blobs: 'none' },
  'message.sent': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: messageSentData, blobs: 'optional' },
  'message.delivered': { owner: '04', producers: ['runtime'], scope: [], corr: 'optional', payload: messageDeliveredData, blobs: 'none' },
});
