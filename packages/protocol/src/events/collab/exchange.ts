// artifact、handoff、message 三个领域（01 第 3.4 节；数据照 04b 第 2.4、2.5、6.7、7 节）。
// 阶段 1 验收 1-1 查 artifact.recorded 与 message.sent（01 第 4.2 节）；交接的 fromStillBusy、sameAgent 写入时记录（I-26）。
import { defineEvents } from '../../catalog.js';
import { blobRef, type BlobRef, type EpochMs } from '../../envelope.js';
import { id, type AgentId, type ArtifactId, type AssignmentId, type HandoffId, type MessageId, type ModelCallId, type TaskId, type ToolCallId } from '../../ids.js';
import { array, boolean, literal, named, object, oneOf, optional, refine, union, type Schema } from '../../schema.js';
import { epochMs, sha256Hex, textField, userAttachment, type TextField, type UserAttachment } from '../shared.js';
import { count, nonEmpty } from './common.js';

/** 系统核对过的一个产出（04b 第 2.4 节；01 第 7.2 节 WorldState.artifacts 用同一个名字）。 */
export interface ArtifactRecordedData {
  artifactId: ArtifactId; taskId: TaskId; assignmentId: AssignmentId;
  kind: 'file' | 'text' | 'url'; name: TextField;                      // 文件的 name 是文件名（系统取）
  path?: string; blob?: BlobRef;                                       // 文件 50 MB 以内存一份副本，超出只记摘要；文本存为大块内容
  sha256?: string; size?: number; url?: string;
  producedBy: ToolCallId | null;       // 最后一次写它的工具调用
  writes: ToolCallId[];                // 本次委派里写过它的所有调用
  expectedKey?: string;                // 对应的预期产出
  origin: 'new' | 'existing';          // 是否本次委派写出
  basis?: 'mtime';                     // effects 不完整、按修改时间认定为本次写出（04b 第 6.1 节第 2 条）
  visited?: boolean;                   // 网址产出在本次委派里是否被浏览器打开过
}
export const artifactRecordedData: Schema<ArtifactRecordedData> = named('ArtifactRecordedData', object({
  artifactId: id('art'), taskId: id('tsk'), assignmentId: id('asg'), kind: oneOf(['file', 'text', 'url']), name: textField,
  path: optional(nonEmpty), blob: optional(blobRef), sha256: optional(sha256Hex), size: optional(count), url: optional(nonEmpty),
  producedBy: union(id('tcl'), literal(null)), writes: array(id('tcl')), expectedKey: optional(nonEmpty), origin: oneOf(['new', 'existing']),
  basis: optional(literal('mtime')), visited: optional(boolean()),
}));

/** 一次交接（04b 第 2.5 节）。forTaskId 为 null：没有下游，交回委派方。 */
export interface HandoffDeliveredData {
  handoffId: HandoffId; fromAgentId: AgentId; toAgentId: AgentId; artifacts: ArtifactId[];
  fromTaskId: TaskId; forTaskId: TaskId | null;
  fromStillBusy: boolean;              // 写入时交出者是否还有别的未结束委派（04b 第 6.7 节）
  sameAgent: boolean;
}
export const handoffDeliveredData: Schema<HandoffDeliveredData> = named('HandoffDeliveredData', object({
  handoffId: id('hof'), fromAgentId: id('agt'), toAgentId: id('agt'), artifacts: array(id('art')), fromTaskId: id('tsk'),
  forTaskId: union(id('tsk'), literal(null)), fromStillBusy: boolean(), sameAgent: boolean(),
}));

/** 消息的一方（04b 第 2.5 节）：发件方可以是系统，收件方可以是你。 */
export type Party = { kind: 'agent'; agentId: AgentId } | { kind: 'user' } | { kind: 'system' };
const agentParty = object({ kind: literal('agent'), agentId: id('agt') });
const userParty = object({ kind: literal('user') });
export const party: Schema<Party> = named('Party', union(agentParty, userParty, object({ kind: literal('system') })));

/** 一条消息（04b 第 2.5 节）。summary、body 是 TextField：Agent 发的是模型文字，你和系统写的是普通字符串。 */
export interface MessageSentData {
  messageId: MessageId; from: Party; to: Exclude<Party, { kind: 'system' }>;
  kind: 'question' | 'answer' | 'notice' | 'chat';
  summary: TextField;                  // 一句话，用在对话线上
  body: TextField;                     // 超过 16 KB 存为大块内容
  inReplyTo?: MessageId;
  attachments?: ArtifactId[];          // 交付时附上的产出
  userAttachments?: UserAttachment[];  // 你回答提问时附的，只在 from 为你、kind 为 answer 时有（04b 第 2.6 节）；阶段 2
  deadline?: EpochMs;                  // Agent 之间提问的回答期限；问你的提问不带，一直等你回答（04b 第 7 节）
  route: 'next_call' | 'wake' | 'consult' | 'held' | 'user';   // 怎样送达（04b 第 7 节）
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

// 必填关联文档没写，暂定不要求。corr：handoff.delivered 用 handoffId（01 第 2.3 节）；其余暂定 optional。
export const EXCHANGE_EVENTS = defineEvents<ExchangeEventData>({
  'artifact.recorded': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: artifactRecordedData, blobs: 'optional' },
  'handoff.delivered': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'required', payload: handoffDeliveredData, blobs: 'none' },
  'message.sent': { owner: '04', producers: ['orchestrator'], scope: [], corr: 'optional', payload: messageSentData, blobs: 'optional' },
  'message.delivered': { owner: '04', producers: ['runtime'], scope: [], corr: 'optional', payload: messageDeliveredData, blobs: 'none' },
});
