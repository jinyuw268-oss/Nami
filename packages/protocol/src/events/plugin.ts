// plugin* The present document was not edited before being sent to the United Nations translation services.
// Section 14: All produced by kernel, source nature observed, without the root task, wait for the drop; the link number document is not written, always optional (tentative)
import { slotId, type SlotId } from '../api/index.js';
import { defineEvents } from '../catalog.js';
import { trustLevel, type EpochMs, type TrustLevel } from '../envelope.js';
import { pluginId, type PluginId } from '../ids.js';
import {
  array, boolean, integer, json, literal, named, object, oneOf, optional, record, refine, string, union,
  type Fields, type JsonValue, type Schema,
} from '../schema.js';
import { confirmedVia, epochMs, modelRef, nullable, sha256Hex, type ConfirmedVia, type ModelRef } from './shared.js';

const nonEmpty = string({ minLength: 1 });

/** Extension point (02 § 5.2 ). 5*/
export const POINT_IDS = [
  'model_provider', 'price_source', 'tool', 'computer', 'subagent_provider', 'skill_source', 'team_source', 'trigger_source', 'reviewer', 'ui_panel',
] as const;
export type PointId = (typeof POINT_IDS)[number];
export const pointId: Schema<PointId> = named('PointId', oneOf(POINT_IDS));

/** Capacity(02 I'm sorry 3.2 Section). */
export type Capability =
  | { id: 'events.read'; domains: string[] }
  | { id: 'events.write' }
  | { id: 'blobs.read'; domains: string[] }
  | { id: 'secrets.own' }
  | { id: 'models.call'; models?: ModelRef[]; dailyLimitMicros?: number; dailyLimitCurrency?: string }
  | { id: 'tasks.create' }
  | { id: 'workspace.read' } | { id: 'workspace.write' };
export type CapabilityId = Capability['id'];
export const CAPABILITY_IDS: readonly CapabilityId[] = Object.freeze([
  'events.read', 'events.write', 'blobs.read', 'secrets.own', 'models.call', 'tasks.create', 'workspace.read', 'workspace.write',
]);
export const capabilityId: Schema<CapabilityId> = named('CapabilityId', oneOf(CAPABILITY_IDS));
/** You agree to enter the assembly list in form (02 Section 3.2).*/
export type GrantedCapability = Capability & { grantedAt: EpochMs };

// Each capacity has its own field; the capacity itself is shared with the "consented capacity", which is many grantedAt.
const CAPABILITY_FIELDS: readonly Fields[] = [
  { id: literal('events.read'), domains: array(nonEmpty) },
  { id: literal('events.write') },
  { id: literal('blobs.read'), domains: array(nonEmpty) },
  { id: literal('secrets.own') },
  { id: literal('models.call'), models: optional(array(modelRef)), dailyLimitMicros: optional(integer({ min: 0 })), dailyLimitCurrency: optional(nonEmpty) },
  { id: literal('tasks.create') },
  { id: literal('workspace.read') },
  { id: literal('workspace.write') },
];
const CURRENCY_RULE = '设了 dailyLimitMicros 就必须写币种 dailyLimitCurrency（02 第 3.2 节，Z-143）';
type Loose = { readonly [key: string]: unknown };
function currencyGiven(cap: Loose): boolean {
  return cap['id'] !== 'models.call' || cap['dailyLimitMicros'] === undefined || cap['dailyLimitCurrency'] !== undefined;
}
// Capability in the document is a combination of 8 writings, verify the press id Assign; fields in each writing are written as data, capabilities are shared with "consented abilities", and end up as document types.
function capabilityUnion<T extends Loose>(extra: Fields): Schema<T> {
  const [first, ...rest] = CAPABILITY_FIELDS.map((fields) => object({ ...fields, ...extra }));
  if (first === undefined) throw new Error('能力的取值表不能为空');
  return refine(union(first, ...rest), CURRENCY_RULE, (cap: Loose): cap is T => currencyGiven(cap));
}
export const capability: Schema<Capability> = named('Capability', capabilityUnion<Capability>({}));
export const grantedCapability: Schema<GrantedCapability> = named('GrantedCapability', capabilityUnion<GrantedCapability>({ grantedAt: epochMs }));

/** (b) What the plugin provides (Section 2.2 of 02); meta The format is determined by the attribution of the extension point.*/
export type Contribution =
  | { kind: 'slot'; slot: SlotId; version: number }
  | { kind: 'point'; point: PointId; id: string; version: number; title: string; meta?: JsonValue };
export const contribution: Schema<Contribution> = named('Contribution', union(
  object({ kind: literal('slot'), slot: slotId, version: integer({ min: 1 }) }),
  object({ kind: literal('point'), point: pointId, id: nonEmpty, version: integer({ min: 1 }), title: string(), meta: optional(json()) }),
));

/** * Section 14 assemblyHash Summary of assembly list (Section 7.1.*/
export interface PluginRef { plugin: PluginId; version: string }
export interface AssemblyStamp { assemblyRevision: number; assemblyHash: string }
const refFields = { plugin: pluginId, version: nonEmpty };
const stampFields = { assemblyRevision: integer({ min: 0 }), assemblyHash: sha256Hex };
export const pluginRef: Schema<PluginRef> = named('PluginRef', object(refFields));
export const assemblyStamp: Schema<AssemblyStamp> = named('AssemblyStamp', object(stampFields));

/** (b) assembly in the record (02 Section 7.4): only third party plugins; slots Only the position of the incumbent has been changed.*/
export interface RecordedAssembly {
  stamp: AssemblyStamp;
  plugins: Record<PluginId, { version: string; manifestHash: string; trust: 'third_party' | 'trusted'; granted: GrantedCapability[]; enabled: boolean }>;
  slots: Partial<Record<SlotId, PluginId>>;
}
export const recordedAssembly: Schema<RecordedAssembly> = named('RecordedAssembly', object({
  stamp: assemblyStamp,
  plugins: record(object({
    version: nonEmpty, manifestHash: sha256Hex, trust: oneOf(['third_party', 'trusted']), granted: array(grantedCapability), enabled: boolean(),
  }), { key: pluginId }),
  slots: record(pluginId, { key: slotId }),
}));

/** One of the floats that was held in assembly and released upon approval (Section 14 of 02, held and accepted The same.*/
export interface AssemblyDifference { plugin?: PluginId; slot?: SlotId; what: string }
const assemblyDifference: Schema<AssemblyDifference> = object({ plugin: optional(pluginId), slot: optional(slotId), what: nonEmpty });

type Installed = PluginRef & AssemblyStamp & { manifestHash: string; trust: TrustLevel; capabilities: GrantedCapability[] };
type Toggle = PluginRef & AssemblyStamp & { reason: 'user' | 'crash_loop' };
const installedFields = { ...refFields, ...stampFields, manifestHash: sha256Hex, trust: trustLevel, capabilities: array(grantedCapability) };
const trustedRef = object({ ...refFields, trust: trustLevel });

export type PluginInstalledData = Installed & {
  packageDigest: string; optional: CapabilityId[]; contributes: Contribution[]; source: { kind: 'folder' | 'tgz'; name: string };
  previousVersion?: string; confirmedVia: ConfirmedVia;
};
export type PluginUninstalledData = Installed & { dataRemoved: boolean; confirmedVia: ConfirmedVia };
export type PluginPermissionsChangedData = PluginRef & AssemblyStamp & {
  capabilities: GrantedCapability[]; trust: TrustLevel; added: CapabilityId[]; removed: CapabilityId[]; trustFrom?: TrustLevel; confirmedVia?: ConfirmedVia;
};
export type PluginActivatedData = PluginRef & { slots: SlotId[]; points: { point: PointId; id: string }[]; trust: TrustLevel; protocol?: number; attempt: number };
export type PluginFailedData = PluginRef & {
  stage: 'verify' | 'spawn' | 'handshake' | 'running';
  kind: 'incompatible' | 'spawn_error' | 'handshake_timeout' | 'crashed' | 'unresponsive' | 'protocol_violation';
  error: { message: string; exitCode?: number; signal?: string; target?: string }; attempt: number; restartAt?: EpochMs;
};
export type PluginSlotReplacedData = AssemblyStamp & {
  slot: SlotId; from: PluginRef & { trust: TrustLevel }; to: PluginRef & { trust: TrustLevel }; protected: boolean; effective: 'next_start'; confirmedVia: ConfirmedVia;
};
export type PluginCapabilityDeniedData = PluginRef & { capability: CapabilityId | 'none'; method: string; target?: string; count: number; firstAt: EpochMs };
export type PluginEnabledData = Toggle;
export type PluginDisabledData = Toggle;
export type PluginStoppedData = PluginRef & { reason: 'disabled' | 'uninstalled' | 'upgraded' | 'permissions_changed' | 'service_stopping' };
/** Without key (02 Section 14).*/
export type PluginSettingsChangedData = PluginRef & AssemblyStamp & { values: Record<string, JsonValue> };
export interface PluginAssemblyDriftData {
  file: { revision: number; hash: string; source: 'data_dir' | 'cli' }; recorded: { revision: number; hash: string } | null; held: AssemblyDifference[];
}
export interface PluginAssemblyAcceptedData { stamp: AssemblyStamp; assembly: RecordedAssembly; accepted: AssemblyDifference[]; confirmedVia: ConfirmedVia }

export const pluginInstalledData: Schema<PluginInstalledData> = named('PluginInstalledData', object({
  ...installedFields, packageDigest: sha256Hex, optional: array(capabilityId), contributes: array(contribution),
  source: object({ kind: oneOf(['folder', 'tgz']), name: nonEmpty }), previousVersion: optional(nonEmpty), confirmedVia,
}));
export const pluginUninstalledData: Schema<PluginUninstalledData> = named('PluginUninstalledData', object({ ...installedFields, dataRemoved: boolean(), confirmedVia }));
export const pluginPermissionsChangedData: Schema<PluginPermissionsChangedData> = named('PluginPermissionsChangedData', object({
  ...refFields, ...stampFields, capabilities: array(grantedCapability), trust: trustLevel, added: array(capabilityId), removed: array(capabilityId),
  trustFrom: optional(trustLevel), confirmedVia: optional(confirmedVia),
}));
export const pluginActivatedData: Schema<PluginActivatedData> = named('PluginActivatedData', object({
  ...refFields, slots: array(slotId), points: array(object({ point: pointId, id: nonEmpty })), trust: trustLevel,
  protocol: optional(integer({ min: 1 })), attempt: integer({ min: 1 }),
}));
export const pluginFailedData: Schema<PluginFailedData> = named('PluginFailedData', object({
  ...refFields, stage: oneOf(['verify', 'spawn', 'handshake', 'running']),
  kind: oneOf(['incompatible', 'spawn_error', 'handshake_timeout', 'crashed', 'unresponsive', 'protocol_violation']),
  error: object({ message: string(), exitCode: optional(integer()), signal: optional(nonEmpty), target: optional(string()) }),
  attempt: integer({ min: 1 }), restartAt: optional(epochMs),
}));
export const pluginSlotReplacedData: Schema<PluginSlotReplacedData> = named('PluginSlotReplacedData', object({
  ...stampFields, slot: slotId, from: trustedRef, to: trustedRef, protected: boolean(), effective: literal('next_start'), confirmedVia,
}));
export const pluginCapabilityDeniedData: Schema<PluginCapabilityDeniedData> = named('PluginCapabilityDeniedData', object({
  ...refFields, capability: union(capabilityId, literal('none')), method: nonEmpty, target: optional(string()), count: integer({ min: 1 }), firstAt: epochMs,
}));
const toggle: Schema<Toggle> = object({ ...refFields, ...stampFields, reason: oneOf(['user', 'crash_loop']) });
export const pluginEnabledData: Schema<PluginEnabledData> = named('PluginEnabledData', toggle);
export const pluginDisabledData: Schema<PluginDisabledData> = named('PluginDisabledData', toggle);
export const pluginStoppedData: Schema<PluginStoppedData> = named('PluginStoppedData', object({
  ...refFields, reason: oneOf(['disabled', 'uninstalled', 'upgraded', 'permissions_changed', 'service_stopping']),
}));
export const pluginSettingsChangedData: Schema<PluginSettingsChangedData> = named('PluginSettingsChangedData', object({
  ...refFields, ...stampFields, values: record(json()),
}));
export const pluginAssemblyDriftData: Schema<PluginAssemblyDriftData> = named('PluginAssemblyDriftData', object({
  file: object({ revision: integer({ min: 0 }), hash: sha256Hex, source: oneOf(['data_dir', 'cli']) }),
  recorded: nullable(object({ revision: integer({ min: 0 }), hash: sha256Hex })),
  held: array(assemblyDifference),
}));
export const pluginAssemblyAcceptedData: Schema<PluginAssemblyAcceptedData> = named('PluginAssemblyAcceptedData', object({
  stamp: assemblyStamp, assembly: recordedAssembly, accepted: array(assemblyDifference), confirmedVia,
}));

export interface PluginEventData {
  'plugin.installed': PluginInstalledData;
  'plugin.uninstalled': PluginUninstalledData;
  'plugin.permissions_changed': PluginPermissionsChangedData;
  'plugin.activated': PluginActivatedData;
  'plugin.failed': PluginFailedData;
  'plugin.slot_replaced': PluginSlotReplacedData;
  'plugin.capability_denied': PluginCapabilityDeniedData;
  'plugin.enabled': PluginEnabledData;
  'plugin.disabled': PluginDisabledData;
  'plugin.stopped': PluginStoppedData;
  'plugin.settings_changed': PluginSettingsChangedData;
  'plugin.assembly_drift': PluginAssemblyDriftData;
  'plugin.assembly_accepted': PluginAssemblyAcceptedData;
}

const kernel = { owner: '02', producers: ['kernel'], scope: [], corr: 'optional', blobs: 'none' } as const;

export const PLUGIN_EVENTS = defineEvents<PluginEventData>({
  'plugin.installed': { ...kernel, payload: pluginInstalledData },
  'plugin.uninstalled': { ...kernel, payload: pluginUninstalledData },
  'plugin.permissions_changed': { ...kernel, payload: pluginPermissionsChangedData },
  'plugin.activated': { ...kernel, payload: pluginActivatedData },
  'plugin.failed': { ...kernel, payload: pluginFailedData },
  'plugin.slot_replaced': { ...kernel, payload: pluginSlotReplacedData },
  'plugin.capability_denied': { ...kernel, payload: pluginCapabilityDeniedData },
  'plugin.enabled': { ...kernel, payload: pluginEnabledData },
  'plugin.disabled': { ...kernel, payload: pluginDisabledData },
  'plugin.stopped': { ...kernel, payload: pluginStoppedData },
  'plugin.settings_changed': { ...kernel, payload: pluginSettingsChangedData },
  'plugin.assembly_drift': { ...kernel, payload: pluginAssemblyDriftData },
  'plugin.assembly_accepted': { ...kernel, payload: pluginAssemblyAcceptedData },
});
