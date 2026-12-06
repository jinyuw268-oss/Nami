// In more than one field, it is also a data type defined in a separate chapter: write here, take all fields from here and not copy them (section 5.3 of the division of labour plan).
// Each one is written by field in the chapter at which it is attributed, the notes are written from the note; the type of field is written in the document in that field only.
import { blobRef, modelText, type BlobRef, type EpochMs, type ModelText, type Seq } from '../envelope.js';
import {
  id, type AgentId, type AssignmentId, type McpServerId, type MessageId, type PlanId, type TaskId,
} from '../ids.js';
import { array, boolean, integer, literal, named, object, oneOf, optional, refine, string, union, type Schema } from '../schema.js';

/** SHA-256 64-bit lowercase hexadecimal: envelope hash, BlobRef.hash The summary value of the chapters is the same (01 § 2.1;04 § 5.7; 02)D-13). */
export const sha256Hex: Schema<string> = named('Sha256Hex', string({ pattern: /^[0-9a-f]{64}$/ }));
/** milliseconds of server clocks (01 Section 2.4).*/
export const epochMs: Schema<EpochMs> = named('EpochMs', integer({ min: 0 }));
/** Points to the serial number of an event (from 1).*/
export const seqRef: Schema<Seq> = named('Seq', integer({ min: 1 }));
/** 24 hours a day.HH:MM 00:00 to 23:59 (04b Section 12 ScheduleSpec It's...at;03 Section 11.3 period of price from). */
export const clockTime: Schema<string> = named('ClockTime', string({ pattern: /^(?:[01]\d|2[0-3]):[0-5]\d$/ }));

export function nullable<T>(schema: Schema<T>): Schema<T | null> {
  return union(schema, literal(null));
}

const nonEmpty = string({ minLength: 1 });

/** Servicer identification (03 Section 2.1): The logo in your own configuration is not the name of the manufacturer; it cannot be changed after preservation.*/
export type ProviderId = string;
export const providerId: Schema<ProviderId> = named('ProviderId', string({ pattern: /^[a-z][a-z0-9-]{1,39}$/ }));

/** Model reference (03 Section 2.1).*/
export interface ModelRef { providerId: ProviderId; modelId: string }
export const modelRef: Schema<ModelRef> = named('ModelRef', object({ providerId, modelId: nonEmpty }));

/** Image package identification (01 Section 2.1; 09 Section 2.2): Inlined builtin.<id>, Import local.<id>,<id> is 1 to 40 lowercase letters, numbers, short lines.*/
export type PackId = `builtin.${string}` | `local.${string}`;
const PACK_ID = /^(?:builtin|local)\.[a-z0-9-]{1,40}$/;
export const packId: Schema<PackId> = named('PackId', refine(
  string(), '形象包标识：builtin.<id> 或 local.<id>，<id> 是 1 至 40 个小写字母、数字、短横线（09 第 2.2 节）',
  (value: string): value is PackId => PACK_ID.test(value),
));

/** Computer identification (06 Section 2.1): this machine is fixed to 'local'. */
export type ComputerId = string;
export const computerId: Schema<ComputerId> = named('ComputerId', nonEmpty);

/** This operation was not in the system sandbox (06 Section 4.2)ExecBoundary.sandbox: Command to start events with the same value as the tool to call the start events (04 Section 5.7, 06b Section 12)*/
export type SandboxMode = 'enforce' | 'none';
export const sandboxMode: Schema<SandboxMode> = named('SandboxMode', oneOf(['enforce', 'none']));

/** Text field (04 Section 2.1): the normal string is written by you or by the system, ModelText It's a model.*/
export type TextField = string | ModelText;
export const textField: Schema<TextField> = named('TextField', union(string(), modelText));

/** Name of post, duties (04 Section 2.1)*/
export interface AgentRole { title: TextField; duties: TextField }
export const agentRole: Schema<AgentRole> = named('AgentRole', object({ title: textField, duties: textField }));

/** 04 Section 2.1:'builtin';testing double 'fake'; third party writing ' < Plugin Identification>/ < Name>.04b Section 19 7*/
export type SubAgentProviderId = string;
export const subAgentProviderId: Schema<SubAgentProviderId> = named('SubAgentProviderId', nonEmpty);

/** The skills mark is...SKILL.md It's...name (04 Section 2.1.9): 1 to 64 characters, lowercase letters, numbers, hyphens, not beginning with hyphenation, not continuing.*/
export type SkillId = string;
export const skillId: Schema<SkillId> = named('SkillId', string({ maxLength: 64, pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ }));

/** What is required by the scheme or fixed process (or is required to be delivered)04b Section 2.1.*/
export interface ExpectedOutput {
  key: string;                         // (a) Is unique in this item; complete It's time to use it.
  name: TextField;
  kind: 'file' | 'text' | 'url';
  pathHint?: string;
  origin: 'new' | 'existing';
  required: boolean;
}
export const expectedOutput: Schema<ExpectedOutput> = named('ExpectedOutput', object({
  key: nonEmpty, name: textField, kind: oneOf(['file', 'text', 'url']), pathHint: optional(string()), origin: oneOf(['new', 'existing']), required: boolean(),
}));

/** I'm sure which way I'm going.*/
export type ConfirmedVia = 'shell_dialog' | 'terminal';
export const confirmedVia: Schema<ConfirmedVia> = named('ConfirmedVia', oneOf(['shell_dialog', 'terminal']));

/** Types of managed operations (02 § 8.1)AdminAction['kind']). */
export const ADMIN_ACTION_KINDS = [
  'install', 'uninstall', 'replace_slot', 'set_trust', 'grant', 'revoke', 'set_enabled', 'set_settings', 'accept_assembly', 'journal_clear_all',
] as const;
export type AdminActionKind = (typeof ADMIN_ACTION_KINDS)[number];
/** Identified uses (02 Section 14): Types of management operations (start 05 no longer initiate personal confirmation).*/
export type OwnerConfirmPurpose = AdminActionKind;
export const ownerConfirmPurpose: Schema<OwnerConfirmPurpose> = named('OwnerConfirmPurpose', oneOf(ADMIN_ACTION_KINDS));

/** Software identity (Section 6.1): id Transparent string to core (macOS Yes.bundle identifier); signer It's not until it's available.*/
export interface AppIdentity { id: string; name: string; path?: string; signer?: string }
export const appIdentity: Schema<AppIdentity> = named('AppIdentity', object({
  id: nonEmpty, name: string(), path: optional(string()), signer: optional(string()),
}));

/** Normalized path facts (06 Section 3.1): Geometric facts, how to classify them as determined by 05.*/
export interface ResolvedPath { input: string; real: string; inWorkspace: boolean; inScratch: boolean; exists: boolean; kind?: 'file' | 'dir' | 'symlink' | 'other' }
export const resolvedPath: Schema<ResolvedPath> = named('ResolvedPath', object({
  input: string(), real: nonEmpty, inWorkspace: boolean(), inScratch: boolean(), exists: boolean(),
  kind: optional(oneOf(['file', 'dir', 'symlink', 'other'])),
}));

/** Effect of the instrumental declaration (Section 5.6.06).*/
export type DeclaredEffect = 'none' | 'navigate' | 'submit' | 'send' | 'publish' | 'purchase' | 'delete' | 'upload';
export const declaredEffect: Schema<DeclaredEffect> = named('DeclaredEffect', oneOf(['none', 'navigate', 'submit', 'send', 'publish', 'purchase', 'delete', 'upload']));

/** One document change (04 Section 5.1); sha256 It is a summary of the document itself (04 Section 5.7).*/
export interface FileEffect { op: 'create' | 'modify' | 'delete' | 'move'; path: string; to?: string; sha256?: string; size?: number }
export const fileEffect: Schema<FileEffect> = named('FileEffect', object({
  op: oneOf(['create', 'modify', 'delete', 'move']), path: nonEmpty, to: optional(nonEmpty), sha256: optional(sha256Hex), size: optional(integer({ min: 0 })),
}));

/** Third tranche (05 Section 4.1).*/
export type ApprovalMode = 'read_only' | 'workspace_auto' | 'full_access';
export const approvalMode: Schema<ApprovalMode> = named('ApprovalMode', oneOf(['read_only', 'workspace_auto', 'full_access']));

/** 3rd floor (04 Section 2.1; 00 Section 6.3).*/
export type Layer = 'fs' | 'browser' | 'desktop';
export const layer: Schema<Layer> = named('Layer', oneOf(['fs', 'browser', 'desktop']));

/** Maximum competence (Section 7). 5*/
export interface PermissionCeiling { maxMode: ApprovalMode; layers: Layer[]; apps: 'any' | AppIdentity[]; mcpServers: 'any' | McpServerId[] }
export const permissionCeiling: Schema<PermissionCeiling> = named('PermissionCeiling', object({
  maxMode: approvalMode, layers: array(layer), apps: union(literal('any'), array(appIdentity)), mcpServers: union(literal('any'), array(id('mcp'))),
}));

/** Stopped Object (04b Section 10)*/
export type StopTarget =
  | { kind: 'root'; rootTaskId: TaskId }
  | { kind: 'task'; taskId: TaskId }
  | { kind: 'agent'; agentId: AgentId; rootTaskId?: TaskId };
export const stopTarget: Schema<StopTarget> = named('StopTarget', union(
  object({ kind: literal('root'), rootTaskId: id('tsk') }),
  object({ kind: literal('task'), taskId: id('tsk') }),
  object({ kind: literal('agent'), agentId: id('agt'), rootTaskId: optional(id('tsk')) }),
));

/** What are you waiting for? (Section 7.3.01.)*/
export type WaitTarget =
  | { kind: 'plan_confirmation'; planId: PlanId }
  | { kind: 'subtasks'; taskIds: TaskId[] }
  | { kind: 'upstream'; taskIds: TaskId[] }
  | { kind: 'reply'; messageId: MessageId; fromAgentId: AgentId | 'user' }
  | { kind: 'desktop'; holder: AgentId | 'user' }
  | { kind: 'user_decision'; reason: 'interrupted' | 'budget' | 'paused' };
const agentOrUser = union(id('agt'), literal('user'));
export const waitTarget: Schema<WaitTarget> = named('WaitTarget', union(
  object({ kind: literal('plan_confirmation'), planId: id('pln') }),
  object({ kind: literal('subtasks'), taskIds: array(id('tsk')) }),
  object({ kind: literal('upstream'), taskIds: array(id('tsk')) }),
  object({ kind: literal('reply'), messageId: id('msg'), fromAgentId: agentOrUser }),
  object({ kind: literal('desktop'), holder: agentOrUser }),
  object({ kind: literal('user_decision'), reason: oneOf(['interrupted', 'budget', 'paused']) }),
));

/** Type of system alert (04 Section 4.2.)*/
export type NoticeKind =
  | 'nudge_finish' | 'skipped_calls' | 'paused_calls' | 'released' | 'resumed_after_restart' | 'upstream_updated' | 'loop_warning'
  | 'reply_timeout' | 'max_tokens' | 'refused' | 'task_updated';
/** What is included in a model call (04 Section 4.2; 03)ModelCallMeta.includes It's 01.model.call_started.input.includes). */
export interface ContextIncludes {
  instructions: Seq[]; messages: MessageId[]; reports: AssignmentId[]; notices: NoticeKind[];
  userAttachments?: string[];          // Your attachments on this call.UserAttachment.ref 04 Section 4.9; Phase 2
}

/** You gave it to me.ref:'att:'12 bit before summary, bumped into 16 bit in the same task (04b Section 2.5)*/
export const userAttachmentRef: Schema<string> = named('UserAttachmentRef', string({ pattern: /^att:[0-9a-f]{12}(?:[0-9a-f]{4})?$/ }));

/**
 * You're giving me an attachment.04b Section 2.5; 01 Section 3.4 at the end: only references to events are included in the content of large pieces, envelopes blobs As usual.blob.
 * and message.sent.attachments (output delivered) is not the same thing.userAttachments.
*/
/** Attachments to command: upload large pieces of content by 08, then quote (04b Section 2.5)ref and kind Only when written.*/
export interface UserAttachmentInput {
  blob: BlobRef;
  name: string;
}

export interface UserAttachment {
  blob: BlobRef;                       // mime By 08, by file header
  name: string;                        // The file name you gave me, 08, was cleaned.
  ref: string;
  kind: 'image' | 'file';              // image: PNG, JPEG, WebP, GIF One; the rest file
}
export const userAttachment: Schema<UserAttachment> = named('UserAttachment', object({
  blob: blobRef, name: nonEmpty, ref: userAttachmentRef, kind: oneOf(['image', 'file']),
}));

export const contextIncludes: Schema<ContextIncludes> = named('ContextIncludes', object({
  instructions: array(seqRef), messages: array(id('msg')), reports: array(id('asg')),
  notices: array(oneOf([
    'nudge_finish', 'skipped_calls', 'paused_calls', 'released', 'resumed_after_restart', 'upstream_updated', 'loop_warning',
    'reply_timeout', 'max_tokens', 'refused', 'task_updated',
  ])),
  userAttachments: optional(array(userAttachmentRef)),
}));
