// 事件信封（01 第 2.1、2.2 节）：类型照文档逐字段写，校验规则标注成对应的类型，测试用完整样例核对两边一致。
// 数据（data）的格式由事件目录按类型规定（01 第 2.5 节，events/）；信封的校验只要求它是能写成 JSON 的值，按类型查数据在 catalog.ts。
import type { EventPayloads } from './events/index.js';
import {
  eventType, id, pluginId,
  type AgentId, type AssignmentId, type CommandId, type DeviceId, type EventId, type EventType, type PluginId, type ScheduleId, type TaskId,
} from './ids.js';
import { array, boolean, integer, json, literal, named, object, optional, refine, string, union, type Schema } from './schema.js';

export type Seq = number;
export type EpochMs = number;

/** 来源性质：这条事件表达的事实是谁确认的（01 第 2.2 节）。 */
export type Provenance = 'observed' | 'model' | 'external';

/** 信任等级（02 第 4.1 节）；信封的 via 要用，所以放在这里。 */
export type TrustLevel = 'builtin' | 'third_party' | 'trusted';

export interface SourceRef { plugin: PluginId; version: string }

export type ActorRef =
  | { kind: 'user'; deviceId?: DeviceId; commandId?: CommandId }
  | { kind: 'agent'; agentId: AgentId }
  | { kind: 'system'; module: string }
  | { kind: 'schedule'; scheduleId: ScheduleId }
  | { kind: 'plugin'; pluginId: PluginId }
  | { kind: 'external'; provider: string };

export interface Scope {
  rootTaskId?: TaskId;
  taskId?: TaskId;
  agentId?: AgentId;
  assignmentId?: AssignmentId;
}

/** hash 为 sha256 的十六进制。containsSecret：按原样存（BlobStore.put 带 copy）的内容命中已保存的密钥时才有，没命中不带（01 第 6.4 节）。 */
export interface BlobRef { hash: string; size: number; mime: string; name?: string; containsSecret?: true }

/** 模型写的文字。界面原样显示并标注“模型写的”；推算规则只能整体转交，不得读取内容（CR-12）。 */
export interface ModelText {
  readonly modelText: string;
  readonly truncated?: boolean;
  readonly fullRef?: BlobRef;
}

/** 各事件类型的数据格式由事件目录登记（01 第 2.5 节；EventPayloads 在 events/index.ts）；没登记的类型，数据是 unknown。 */
export type PayloadOf<T extends EventType> = T extends keyof EventPayloads ? EventPayloads[T] : unknown;

/** 一条已写入的事件。字段名即代码里的字段名（01 第 2.1 节）。 */
export interface EventEnvelope<T extends EventType = EventType> {
  seq: Seq;
  id: EventId;
  ts: EpochMs;
  type: T;
  v: number;
  provenance: Provenance;
  source: SourceRef;
  actor: ActorRef;
  scope: Scope;
  corr?: string;
  cause?: Seq;
  data: PayloadOf<T>;
  blobs?: BlobRef[];
  via?: { plugin: PluginId; trust: TrustLevel };
  hash: string;
}

/** 生产者交给执行记录的草稿：去掉由执行记录和内核填写的字段。 */
export type EventDraft<T extends EventType = EventType> =
  Omit<EventEnvelope<T>, 'seq' | 'id' | 'ts' | 'hash' | 'source' | 'v'> & { v?: number };

const SHA256_HEX = /^[0-9a-f]{64}$/;
// 语义化版本 主.次.修订，可带预发布后缀（02 第 2.1 节）。
const SEMVER = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const positive = integer({ min: 1 });
const nonEmpty = string({ minLength: 1 });

export const provenance: Schema<Provenance> = named('Provenance', union(literal('observed'), literal('model'), literal('external')));
export const trustLevel: Schema<TrustLevel> = named('TrustLevel', union(literal('builtin'), literal('third_party'), literal('trusted')));
export const sourceRef: Schema<SourceRef> = named('SourceRef', object({ plugin: pluginId, version: string({ pattern: SEMVER }) }));

export const actorRef: Schema<ActorRef> = named('ActorRef', union(
  object({ kind: literal('user'), deviceId: optional(id('dev')), commandId: optional(id('cmd')) }),
  object({ kind: literal('agent'), agentId: id('agt') }),
  object({ kind: literal('system'), module: nonEmpty }),
  object({ kind: literal('schedule'), scheduleId: id('sch') }),
  object({ kind: literal('plugin'), pluginId }),
  object({ kind: literal('external'), provider: nonEmpty }),
));

export const scope: Schema<Scope> = named('Scope', object({
  rootTaskId: optional(id('tsk')), taskId: optional(id('tsk')), agentId: optional(id('agt')), assignmentId: optional(id('asg')),
}));

export const blobRef: Schema<BlobRef> = named('BlobRef', object({
  hash: string({ pattern: SHA256_HEX }), size: integer({ min: 0 }), mime: nonEmpty, name: optional(string()), containsSecret: optional(literal(true)),
}));

export const modelText: Schema<ModelText> = named('ModelText', object({
  modelText: string(), truncated: optional(boolean()), fullRef: optional(blobRef),
}));

const via = object({ plugin: pluginId, trust: trustLevel });

export const eventDraft: Schema<EventDraft> = named('EventDraft', object({
  type: eventType, v: optional(positive), provenance, actor: actorRef, scope,
  corr: optional(nonEmpty), cause: optional(positive), data: json(), blobs: optional(array(blobRef)), via: optional(via),
}));

export const eventEnvelope: Schema<EventEnvelope> = named('EventEnvelope', refine(
  object({
    seq: positive, id: id('evt'), ts: integer({ min: 0 }), type: eventType, v: positive, provenance, source: sourceRef, actor: actorRef, scope,
    corr: optional(nonEmpty), cause: optional(positive), data: json(), blobs: optional(array(blobRef)), via: optional(via),
    hash: string({ pattern: SHA256_HEX }),
  }),
  'cause 小于 seq（01 第 2.5 节）',
  (envelope) => envelope.cause === undefined || envelope.cause < envelope.seq,
));
