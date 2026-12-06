// Core Event Catalogue (01 Section 3: Each field is one unit, and this is the only one that combines....The field document is the 10 lines of 01 Section 3.1, and each line is the one that changes to its own (section 13.2 of the division of labour plan "Pre-built Zone").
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

/** Data formats for core types (01 Section 2.5 PayloadOf Launched accordingly; type not registered (ext.*) Data is unknown. */
export interface EventPayloads extends
  ServiceEventData, PluginEventData, ModelEventData, CollabEventData, AgentEventData,
  ToolEventData, PolicyEventData, ExecEventData, GatewayEventData, AvatarEventData {}

export type CoreEventType = keyof EventPayloads & EventType;
/** Core events written: press type Zoom In data And the rule of deduction.switch (event.type) )*/
export type CoreEvent = { [K in CoreEventType]: EventEnvelope<K> }[CoreEventType];
/** Draft Core Events: Producers by type Write the corresponding data, check it when it's compiled.*/
export type CoreEventDraft = { [K in CoreEventType]: EventDraft<K> }[CoreEventType];

export const CORE_EVENT_SPECS: readonly EventTypeSpec[] = Object.freeze([
  ...SERVICE_EVENTS, ...PLUGIN_EVENTS, ...MODEL_EVENTS, ...COLLAB_EVENTS, ...AGENT_EVENTS,
  ...TOOL_EVENTS, ...POLICY_EVENTS, ...EXEC_EVENTS, ...GATEWAY_EVENTS, ...AVATAR_EVENTS,
]);

/** Version of directory (01 Section 3.2 service.started.catalogVersion Section 9.3 manifest.json): Add, delete, change any type v Just add one. Write it in provisional form.*/
export const CATALOG_VERSION = '1';

export const coreEventCatalog: EventCatalog = createEventCatalog(CATALOG_VERSION, CORE_EVENT_SPECS);
