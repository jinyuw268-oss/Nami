// 出现在不止一个领域的事件里、又归别章定义的数据类型：在这里写一份，各领域从这里取，不另抄（分工计划第 5.3 节）。
// 每个都照归属章逐字段写，注释写出处；只归一个领域用的类型写在那个领域的文件里。
import { blobRef, modelText, type BlobRef, type EpochMs, type ModelText, type Seq } from '../envelope.js';
import {
  id, type AgentId, type AssignmentId, type McpServerId, type MessageId, type PlanId, type TaskId,
} from '../ids.js';
import { array, boolean, integer, literal, named, object, oneOf, optional, refine, string, union, type Schema } from '../schema.js';

/** SHA-256 的 64 位小写十六进制：信封 hash、BlobRef.hash 与各章的摘要值同一写法（01 第 2.1 节；04 第 5.7 节；02 D-13）。 */
export const sha256Hex: Schema<string> = named('Sha256Hex', string({ pattern: /^[0-9a-f]{64}$/ }));
/** 服务器时钟的毫秒时间（01 第 2.4 节）。 */
export const epochMs: Schema<EpochMs> = named('EpochMs', integer({ min: 0 }));
/** 指向一条已写入事件的序号（从 1 起）。 */
export const seqRef: Schema<Seq> = named('Seq', integer({ min: 1 }));
/** 一天里的时刻，24 小时制 HH:MM，00:00 至 23:59（04b 第 12 节 ScheduleSpec 的 at；03 第 11.3 节价格时段的 from）。 */
export const clockTime: Schema<string> = named('ClockTime', string({ pattern: /^(?:[01]\d|2[0-3]):[0-5]\d$/ }));

export function nullable<T>(schema: Schema<T>): Schema<T | null> {
  return union(schema, literal(null));
}

const nonEmpty = string({ minLength: 1 });

/** 服务商标识（03 第 2.1 节）：你本机配置里的标识，不是厂商名；保存后不能改。 */
export type ProviderId = string;
export const providerId: Schema<ProviderId> = named('ProviderId', string({ pattern: /^[a-z][a-z0-9-]{1,39}$/ }));

/** 模型引用（03 第 2.1 节）。 */
export interface ModelRef { providerId: ProviderId; modelId: string }
export const modelRef: Schema<ModelRef> = named('ModelRef', object({ providerId, modelId: nonEmpty }));

/** 形象包标识（01 第 2.1 节；09 第 2.2 节）：内置 builtin.<id>，导入 local.<id>，<id> 是 1 至 40 个小写字母、数字、短横线。 */
export type PackId = `builtin.${string}` | `local.${string}`;
const PACK_ID = /^(?:builtin|local)\.[a-z0-9-]{1,40}$/;
export const packId: Schema<PackId> = named('PackId', refine(
  string(), '形象包标识：builtin.<id> 或 local.<id>，<id> 是 1 至 40 个小写字母、数字、短横线（09 第 2.2 节）',
  (value: string): value is PackId => PACK_ID.test(value),
));

/** 电脑的标识（06 第 2.1 节）：本机固定为 'local'。 */
export type ComputerId = string;
export const computerId: Schema<ComputerId> = named('ComputerId', nonEmpty);

/** 这次运行进没进系统沙箱（06 第 4.2 节 ExecBoundary.sandbox）：命令开始事件与工具调用开始事件同一个值（04 第 5.7 节，06b 第 12 节）。 */
export type SandboxMode = 'enforce' | 'none';
export const sandboxMode: Schema<SandboxMode> = named('SandboxMode', oneOf(['enforce', 'none']));

/** 文字字段（04 第 2.1 节）：普通字符串是你或系统写的，ModelText 是模型写的。 */
export type TextField = string | ModelText;
export const textField: Schema<TextField> = named('TextField', union(string(), modelText));

/** 岗位名、岗位职责（04 第 2.1 节）。 */
export interface AgentRole { title: TextField; duties: TextField }
export const agentRole: Schema<AgentRole> = named('AgentRole', object({ title: textField, duties: textField }));

/** 04 第 2.1 节：'builtin'；测试替身 'fake'；第三方的写成 '<插件标识>/<名字>'。不用时间有序的编码（04b 第 19 节第 7 条）。 */
export type SubAgentProviderId = string;
export const subAgentProviderId: Schema<SubAgentProviderId> = named('SubAgentProviderId', nonEmpty);

/** 技能标识就是 SKILL.md 的 name（04 第 2.1、9 节）：1 至 64 个字符，小写字母、数字、连字符，不以连字符开头结尾、不连续。 */
export type SkillId = string;
export const skillId: Schema<SkillId> = named('SkillId', string({ maxLength: 64, pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ }));

/** 方案或固定流程要求交的东西（04b 第 2.1 节）。 */
export interface ExpectedOutput {
  key: string;                         // 本项内唯一；complete 时用它对应
  name: TextField;
  kind: 'file' | 'text' | 'url';
  pathHint?: string;
  origin: 'new' | 'existing';
  required: boolean;
}
export const expectedOutput: Schema<ExpectedOutput> = named('ExpectedOutput', object({
  key: nonEmpty, name: textField, kind: oneOf(['file', 'text', 'url']), pathHint: optional(string()), origin: oneOf(['new', 'existing']), required: boolean(),
}));

/** 本人确认走的哪条路（02 第 14 节）。 */
export type ConfirmedVia = 'shell_dialog' | 'terminal';
export const confirmedVia: Schema<ConfirmedVia> = named('ConfirmedVia', oneOf(['shell_dialog', 'terminal']));

/** 管理操作的种类（02 第 8.1 节 AdminAction['kind']）。 */
export const ADMIN_ACTION_KINDS = [
  'install', 'uninstall', 'replace_slot', 'set_trust', 'grant', 'revoke', 'set_enabled', 'set_settings', 'accept_assembly', 'journal_clear_all',
] as const;
export type AdminActionKind = (typeof ADMIN_ACTION_KINDS)[number];
/** 本人确认的用途（02 第 14 节）：管理操作的种类（起 05 不再发起本人确认）。 */
export type OwnerConfirmPurpose = AdminActionKind;
export const ownerConfirmPurpose: Schema<OwnerConfirmPurpose> = named('OwnerConfirmPurpose', oneOf(ADMIN_ACTION_KINDS));

/** 软件的身份（06 第 6.1 节）：id 对核心是不透明的字符串（macOS 是 bundle identifier）；signer 能取到时才有。 */
export interface AppIdentity { id: string; name: string; path?: string; signer?: string }
export const appIdentity: Schema<AppIdentity> = named('AppIdentity', object({
  id: nonEmpty, name: string(), path: optional(string()), signer: optional(string()),
}));

/** 规范化后的路径事实（06 第 3.1 节）：几何事实，怎么归类由 05 定。 */
export interface ResolvedPath { input: string; real: string; inWorkspace: boolean; inScratch: boolean; exists: boolean; kind?: 'file' | 'dir' | 'symlink' | 'other' }
export const resolvedPath: Schema<ResolvedPath> = named('ResolvedPath', object({
  input: string(), real: nonEmpty, inWorkspace: boolean(), inScratch: boolean(), exists: boolean(),
  kind: optional(oneOf(['file', 'dir', 'symlink', 'other'])),
}));

/** 工具声明的效果（06 第 5.6 节）。 */
export type DeclaredEffect = 'none' | 'navigate' | 'submit' | 'send' | 'publish' | 'purchase' | 'delete' | 'upload';
export const declaredEffect: Schema<DeclaredEffect> = named('DeclaredEffect', oneOf(['none', 'navigate', 'submit', 'send', 'publish', 'purchase', 'delete', 'upload']));

/** 一次文件改动（04 第 5.1 节）；sha256 是文件内容本身的摘要（04 第 5.7 节）。 */
export interface FileEffect { op: 'create' | 'modify' | 'delete' | 'move'; path: string; to?: string; sha256?: string; size?: number }
export const fileEffect: Schema<FileEffect> = named('FileEffect', object({
  op: oneOf(['create', 'modify', 'delete', 'move']), path: nonEmpty, to: optional(nonEmpty), sha256: optional(sha256Hex), size: optional(integer({ min: 0 })),
}));

/** 三档（05 第 4.1 节）。 */
export type ApprovalMode = 'read_only' | 'workspace_auto' | 'full_access';
export const approvalMode: Schema<ApprovalMode> = named('ApprovalMode', oneOf(['read_only', 'workspace_auto', 'full_access']));

/** 三层（04 第 2.1 节；00 第 6.3 节）。 */
export type Layer = 'fs' | 'browser' | 'desktop';
export const layer: Schema<Layer> = named('Layer', oneOf(['fs', 'browser', 'desktop']));

/** 权限上限（05 第 7 节）。 */
export interface PermissionCeiling { maxMode: ApprovalMode; layers: Layer[]; apps: 'any' | AppIdentity[]; mcpServers: 'any' | McpServerId[] }
export const permissionCeiling: Schema<PermissionCeiling> = named('PermissionCeiling', object({
  maxMode: approvalMode, layers: array(layer), apps: union(literal('any'), array(appIdentity)), mcpServers: union(literal('any'), array(id('mcp'))),
}));

/** 停止的对象（04b 第 10 节）。 */
export type StopTarget =
  | { kind: 'root'; rootTaskId: TaskId }
  | { kind: 'task'; taskId: TaskId }
  | { kind: 'agent'; agentId: AgentId; rootTaskId?: TaskId };
export const stopTarget: Schema<StopTarget> = named('StopTarget', union(
  object({ kind: literal('root'), rootTaskId: id('tsk') }),
  object({ kind: literal('task'), taskId: id('tsk') }),
  object({ kind: literal('agent'), agentId: id('agt'), rootTaskId: optional(id('tsk')) }),
));

/** 在等什么（01 第 7.3 节）。 */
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

/** 系统提示的种类（04 第 4.2 节）。 */
export type NoticeKind =
  | 'nudge_finish' | 'skipped_calls' | 'paused_calls' | 'released' | 'resumed_after_restart' | 'upstream_updated' | 'loop_warning'
  | 'reply_timeout' | 'max_tokens' | 'refused' | 'task_updated';
/** 一次模型调用纳入了什么（04 第 4.2 节；03 的 ModelCallMeta.includes、01 的 model.call_started.input.includes）。 */
export interface ContextIncludes {
  instructions: Seq[]; messages: MessageId[]; reports: AssignmentId[]; notices: NoticeKind[];
  userAttachments?: string[];          // 这次调用里带上的你的附件（UserAttachment.ref，04 第 4.9 节）；阶段 2
}

/** 你给的附件的 ref：'att:' 加摘要前 12 位，同一根任务里撞了加长到 16 位（04b 第 2.5 节）。 */
export const userAttachmentRef: Schema<string> = named('UserAttachmentRef', string({ pattern: /^att:[0-9a-f]{12}(?:[0-9a-f]{4})?$/ }));

/**
 * 你给的附件（04b 第 2.5 节；01 第 3.4 节末）：事件里只记引用，内容是大块内容，信封 blobs 照常列出 blob。
 * 与 message.sent.attachments（交付的产出）不是一回事，凡指你给的附件字段名一律 userAttachments。
*/
/** 命令里带的附件：先经 08 上传成大块内容，再带引用（04b 第 2.5 节）。ref 和 kind 写入时才定。 */
export interface UserAttachmentInput {
  blob: BlobRef;
  name: string;
}

export interface UserAttachment {
  blob: BlobRef;                       // mime 由 08 按文件头认
  name: string;                        // 你给的文件名，08 已清洗
  ref: string;
  kind: 'image' | 'file';              // image：PNG、JPEG、WebP、GIF 之一；其余都是 file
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
