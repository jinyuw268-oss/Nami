// Event envelope (01 Section 2.1, 2.2): Type by field of document, verification rules are marked as corresponding type, testing complete sample checks for consistency between the two sides.
// Data (%1)data The format is specified by type in the catalogue of events (01 Section 2.5, events/); the envelope verification only requires it to be written JSON, check the data by type in catalog.ts.
import type { EventPayloads } from './events/index.js';
import {
  eventType, id, pluginId,
  type AgentId, type AssignmentId, type CommandId, type DeviceId, type EventId, type EventType, type PluginId, type ScheduleId, type TaskId,
} from './ids.js';
import { array, boolean, integer, json, literal, named, object, optional, refine, string, union, type Schema } from './schema.js';

export type Seq = number;
export type EpochMs = number;

/** Source: Who confirmed the facts as expressed in the incident (01 § 2.2).*/
export type Provenance = 'observed' | 'model' | 'external';

/** Level of trust (02 Section 4.1); in envelope via Use it, so put it here.*/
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

/** hash Yes sha256 Hexadecimal.containsSecret: Save as is (BlobStore.put- Yeah.copy) content is only available when the key is saved, and is not included (01 Section 6.4).*/
export interface BlobRef { hash: string; size: number; mime: string; name?: string; containsSecret?: true }

/** Modeled text. Interfaces are presented in their original form and labeled "modeled"; extrapolation rules can only be transferred as a whole and cannot read content (in the form of a "mode"); CR-12). */
export interface ModelText {
  readonly modelText: string;
  readonly truncated?: boolean;
  readonly fullRef?: BlobRef;
}

/** Data formats for each type of event are registered in the catalogue of events (Section 2.5 of 01); EventPayloads Yes.events/index.ts); the type not registered, the data is unknown. */
export type PayloadOf<T extends EventType> = T extends keyof EventPayloads ? EventPayloads[T] : unknown;

/** A written event. Field name is the field name in the code (01 Section 2.1).*/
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

/** Draft of the execution record submitted by the producer: remove the fields filled out by the execution record and kernel.*/
export type EventDraft<T extends EventType = EventType> =
  Omit<EventEnvelope<T>, 'seq' | 'id' | 'ts' | 'hash' | 'source' | 'v'> & { v?: number };

const SHA256_HEX = /^[0-9a-f]{64}$/;
// Semantic version. Main.. sub., modified with pre-published suffix (02 Section 2.1).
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
