// 核心事件目录（01 第 3 节）：各领域文件各管一块，这里只合起来。领域文件按 01 第 3.1 节的十行分，各线只改自己那一个（分工计划第 13.2 节“分区先建”）。
import { createEventCatalog, type EventCatalog, type EventTypeSpec } from '../catalog.js';
import type { EventDraft, EventEnvelope } from '../envelope.js';
import type { EventType } from '../ids.js';
import { AGENT_EVENTS, type AgentEventData } from './agent.js';
import { AVATAR_EVENTS, type AvatarEventData } from './avatar.js';
import { COLLAB_EVENTS, type CollabEventData } from './collab.js';
import { EXEC_EVENTS, type ExecEventData } from './exec.js';
import { GATEWAY_EVENTS, type GatewayEventData } from './gateway.js';
import { MODEL_EVENTS, type ModelEventData } from './model.js';
import { PLUGIN_EVENTS, type PluginEventData } from './plugin.js';
import { POLICY_EVENTS, type PolicyEventData } from './policy.js';
import { SERVICE_EVENTS, type ServiceEventData } from './service.js';
import { TOOL_EVENTS, type ToolEventData } from './tool.js';

export * from './shared.js';
export * from './service.js';
export * from './plugin.js';
export * from './model.js';
export * from './collab.js';
export * from './agent.js';
export * from './tool.js';
export * from './policy.js';
export * from './exec.js';
export * from './gateway.js';
export * from './avatar.js';

/** 各核心类型的数据格式（01 第 2.5 节 PayloadOf 据此推出）；没登记的类型（ext.*）数据是 unknown。 */
export interface EventPayloads extends
  ServiceEventData, PluginEventData, ModelEventData, CollabEventData, AgentEventData,
  ToolEventData, PolicyEventData, ExecEventData, GatewayEventData, AvatarEventData {}

export type CoreEventType = keyof EventPayloads & EventType;
/** 已写入的核心事件：按 type 收窄 data，推算规则 switch (event.type) 用。 */
export type CoreEvent = { [K in CoreEventType]: EventEnvelope<K> }[CoreEventType];
/** 核心事件的草稿：生产者按 type 写出对应的数据，编译时就核对。 */
export type CoreEventDraft = { [K in CoreEventType]: EventDraft<K> }[CoreEventType];

export const CORE_EVENT_SPECS: readonly EventTypeSpec[] = Object.freeze([
  ...SERVICE_EVENTS, ...PLUGIN_EVENTS, ...MODEL_EVENTS, ...COLLAB_EVENTS, ...AGENT_EVENTS,
  ...TOOL_EVENTS, ...POLICY_EVENTS, ...EXEC_EVENTS, ...GATEWAY_EVENTS, ...AVATAR_EVENTS,
]);

/** 目录版本（01 第 3.2 节 service.started.catalogVersion、第 9.3 节导出的 manifest.json）：增删类型、改任何类型的 v 就加一。写法暂定。 */
export const CATALOG_VERSION = '1';

export const coreEventCatalog: EventCatalog = createEventCatalog(CATALOG_VERSION, CORE_EVENT_SPECS);
