// Line format (08 Request and Response Section 6): Name {params, result- Yeah.Schema.CommandMap, QueryMap The government has also been able to provide information on the situation of the victims of the crime.
// client The same check-up response. Errors in fields unknown to the request (422), negligence of the responseer (08 Section 2.1).
// 08 The format is here; the commands and the query fields in the other chapter are in domain-shapes.ts- I'll add it to the article by article with the type of chapter.
import type { EpochMs, Seq } from '../envelope.js';
import { budgetInput } from '../events/model.js';
import { siteRule } from '../events/policy.js';
import { approvalMode } from '../events/shared.js';
import { id, type CommandId, type DeviceId, type SessionId } from '../ids.js';
import { array, boolean, integer, json, literal, named, number, object, oneOf, optional, refine, string, union, type Infer, type Schema } from '../schema.js';
import {
  agentInstructParams, approvalResolveParams, budgetSetParams, catalogProviderOffer, eventsListParams, eventsPage, interventionStopParams, messageSendParams,
  modelsSetDefaultParams, modelSummary, pricesSetManualParams, providerSaved, providerSaveParams, providerTestParams, secretSetParams, secretsStatus,
  taskCancelParams, taskCreateParams, taskPauseParams, taskReassignParams, taskRetryParams, taskResumeParams, teamTemplateEntry, usedWorkspace,
} from './domain-shapes.js';
import { liveChannel, streamTransport, type StreamTransport } from './frames.js';
import type { ListenerKind } from './routes.js';

const IGNORE_UNKNOWN = { unknownKeys: 'ignore' } as const;
const seq = integer({ min: 0 });
const eventSeq = integer({ min: 1 });
const epochMs = integer({ min: 0 });
const apiVersion = integer({ min: 1 });
const nonEmpty = string({ minLength: 1 });
const listenerKind: Schema<ListenerKind> = union(literal('loopback'), literal('lan_plain'));

// One-time codes and tokens: prefix 43 base64url Character (08 Section 3.1).
export const loginCode: Schema<string> = named('LoginCode', string({ pattern: /^lgc_[A-Za-z0-9_-]{43}$/ }));
const sessionToken = string({ pattern: /^ses_[A-Za-z0-9_-]{43}$/ });
const deviceToken = string({ pattern: /^dvt_[A-Za-z0-9_-]{43}$/ });

export type SessionHolder = 'window' | 'shell' | 'standalone';
export const sessionHolder: Schema<SessionHolder> = named('SessionHolder', union(literal('window'), literal('shell'), literal('standalone')));

/** (a) Order a unified return (Section 7.1 of 08); D It's the type of extra return value that this order is for.*/
export interface CommandResult<D = unknown> {
  commandId: CommandId;
  status: 'applied' | 'accepted';   // applied Back 200: Events are written; accepted The results are based on events that followed.
  seq?: Seq;
  events?: Seq[];
  replayed?: boolean;
  data?: D;
}

export const commandResult: Schema<CommandResult> = named('CommandResult', object({
  commandId: id('cmd'), status: union(literal('applied'), literal('accepted')),
  seq: optional(eventSeq), events: optional(array(eventSeq)), replayed: optional(boolean()), data: optional(json()),
}, IGNORE_UNKNOWN));

export type Whoami =
  | { scope: 'desktop'; sessionId: SessionId; holder?: SessionHolder; listener: ListenerKind; serverTime: EpochMs; apiVersion: number }
  | { scope: 'device'; deviceId: DeviceId; name?: string; listener: ListenerKind; serverTime: EpochMs; apiVersion: number };

export const whoami: Schema<Whoami> = named('Whoami', union(
  object({ scope: literal('desktop'), sessionId: id('ssn'), holder: optional(sessionHolder), listener: listenerKind, serverTime: epochMs, apiVersion }, IGNORE_UNKNOWN),
  object({ scope: literal('device'), deviceId: id('dev'), name: optional(string()), listener: listenerKind, serverTime: epochMs, apiVersion }, IGNORE_UNKNOWN),
));

export interface ServiceInfo {
  version: string; apiVersion: number; mode: 'desktop' | 'standalone'; startedAt: EpochMs;
  projectionVersion: string; catalogVersion: string; headSeq: Seq;
  transports: StreamTransport[];   // Service-level willing delivery, in order of priority (08 § 8.5)
}

export const serviceInfo: Schema<ServiceInfo> = named('ServiceInfo', object({
  version: nonEmpty, apiVersion, mode: union(literal('desktop'), literal('standalone')), startedAt: epochMs,
  projectionVersion: nonEmpty, catalogVersion: nonEmpty, headSeq: seq, transports: array(streamTransport),
}, IGNORE_UNKNOWN));

/** Scattered outer layer (01 Section 8.1 by protocol_Other Organiser state It's a extrapolation. Yeah.client Opacity. Only to the others.projection. */
export interface Snapshot { atSeq: Seq; projectionVersion: string; state: unknown }

export const snapshot: Schema<Snapshot> = named('Snapshot', object({ atSeq: seq, projectionVersion: nonEmpty, state: json() }, IGNORE_UNKNOWN));

// Two public ones.POST Do Not Return CommandResult by client It's...login, pair Specialized, no.CommandMap.
export const sessionExchangeRequest = named('SessionExchangeRequest', object({ loginCode }));
export const sessionExchangeResponse = named('SessionExchangeResponse', object({
  sessionId: id('ssn'), token: sessionToken, holder: sessionHolder, apiVersion,
}, IGNORE_UNKNOWN));
export const pairingRedeemRequest = named('PairingRedeemRequest', object({ code: string({ pattern: /^[0-9]{8}$/ }), deviceName: string({ minLength: 1, maxLength: 40 }) }));
export const pairingRedeemResponse = named('PairingRedeemResponse', object({
  deviceId: id('dev'), token: deviceToken, scope: literal('device'), computerName: string(),
}, IGNORE_UNKNOWN));
export type SessionExchangeResponse = Infer<typeof sessionExchangeResponse>;
export type PairingRedeemResponse = Infer<typeof pairingRedeemResponse>;

/**
 * exec.denyRead, exec.allowUnixSockets One: start with / or ~, start with ~; there is no reference for the relative path in the global setting.
 * Saves the original as you wrote, ~ started when executing this side-crusher configuration (denyReadEntry To match the original.
*/
const settingPath = refine(nonEmpty, '以 / 开头，或者是 ~、以 ~/ 开头的路径', (path) => path.startsWith('/') || path === '~' || path.startsWith('~/'));

/** 08 The key and the value to be taken from section 6.7; exec.:: Four semantics of 06 (section 4.2, effective only for operations that are subsequently started), budget.default The rest of the group is now in the middle of the next phase.*/
export const SETTINGS = Object.freeze({
  'lan.port': integer({ min: 1, max: 65535 }),
  'lan.allowRouted': boolean(),
  'device.idleDays': integer({ min: 7, max: 365 }),
  'lan.autoOffMinutes': union(number({ min: 5, max: 1440 }), literal(null)),
  'phone.loadImages': boolean(),
  'exec.denyRead': array(settingPath),
  'exec.allowUnixSockets': array(settingPath),
  'exec.allowLocalBinding': boolean(),
  'exec.netAllowAll': boolean(),
  'budget.default': union(budgetInput, literal(null)),
});

export type SettingKey = keyof typeof SETTINGS;
export type SettingsSetParams = { [K in SettingKey]: { key: K; value: Infer<(typeof SETTINGS)[K]> } }[SettingKey];

const settingsSetParams: Schema<SettingsSetParams> = named('SettingsSetParams', union(
  object({ key: literal('lan.port'), value: SETTINGS['lan.port'] }),
  object({ key: literal('lan.allowRouted'), value: SETTINGS['lan.allowRouted'] }),
  object({ key: literal('device.idleDays'), value: SETTINGS['device.idleDays'] }),
  object({ key: literal('lan.autoOffMinutes'), value: SETTINGS['lan.autoOffMinutes'] }),
  object({ key: literal('phone.loadImages'), value: SETTINGS['phone.loadImages'] }),
  object({ key: literal('exec.denyRead'), value: SETTINGS['exec.denyRead'] }),
  object({ key: literal('exec.allowUnixSockets'), value: SETTINGS['exec.allowUnixSockets'] }),
  object({ key: literal('exec.allowLocalBinding'), value: SETTINGS['exec.allowLocalBinding'] }),
  object({ key: literal('exec.netAllowAll'), value: SETTINGS['exec.netAllowAll'] }),
  object({ key: literal('budget.default'), value: SETTINGS['budget.default'] }),
));

interface Shape<P, R> { readonly params: Schema<P>; readonly result: Schema<R> }
interface NoData<P> { readonly params: Schema<P>; readonly result: undefined }

function shape<P, R>(params: Schema<P>, result: Schema<R>): Shape<P, R> {
  return Object.freeze({ params, result });
}

/** No command for extra return value: CommandResult I don't want it in here.data. */
function noData<P>(params: Schema<P>): NoData<P> {
  return Object.freeze({ params, result: undefined });
}

const nothing = object({});

const planPreview = named('PlanPreview', object({
  sites: array(siteRule),
  problems: array(string()),
  clipped: array(object({ itemId: nonEmpty, fields: array(oneOf(['maxMode', 'layers', 'apps', 'mcpServers'])) })),
}, IGNORE_UNKNOWN));

/** The name in the path template is from params Take, the rest of the fields GET Time-In-Query Thread, Write Request JSON Request (in)client and gateway♪ The same rules ♪*/
export const QUERY_SHAPES = Object.freeze({
  whoami: shape(nothing, whoami),
  'service.info': shape(nothing, serviceInfo),
  'snapshot.get': shape(object({ at: optional(seq) }), snapshot),
  'events.list': shape(eventsListParams, eventsPage),
  'team.list': shape(nothing, array(teamTemplateEntry)),
  'models.list': shape(nothing, array(modelSummary)),
  'catalog.providers': shape(nothing, array(catalogProviderOffer)),
  'secrets.status': shape(nothing, secretsStatus),
  'workspace.listUsed': shape(nothing, array(usedWorkspace)),
  // Section 6.3: result is 05 previewPlan As it is.
  'plan.preview': shape(object({ planId: id('pln'), revision: integer({ min: 1 }) }), planPreview),
});

/** Parameters for arrays in query string: also to remove arrays when only one item is involved (in case of a single item)client Number of arrays written in the same name, § 6.1.*/
export const QUERY_LIST_PARAMS: Readonly<Partial<Record<keyof typeof QUERY_SHAPES, readonly string[]>>> = Object.freeze({
  'events.list': Object.freeze(['types', 'excludeTypes', 'seqs']),
});

export const COMMAND_SHAPES = Object.freeze({
  'session.end': noData(nothing),
  'session.mintLoginCode': shape(nothing, named('LoginCodeIssued', object({ code: loginCode, expiresAt: epochMs }, IGNORE_UNKNOWN))),
  'service.stop': noData(object({ reason: literal('user') })),
  'dialog.pickFolder': shape(
    object({ purpose: nonEmpty, multiple: optional(boolean()) }),
    named('PickedFolders', object({ paths: union(array(nonEmpty), literal(null)) }, IGNORE_UNKNOWN)),   // null: You canceled.
  ),
  'settings.set': noData(settingsSetParams),
  'stream.live': noData(object({ streamId: id('stm'), channels: array(liveChannel) })),
  'task.create': noData(taskCreateParams),
  'message.send': noData(messageSendParams),
  'agent.instruct': noData(agentInstructParams),
  'intervention.stop': noData(interventionStopParams),
  'task.pause': noData(taskPauseParams),
  'task.resume': noData(taskResumeParams),
  'task.cancel': noData(taskCancelParams),
  'task.retry': noData(taskRetryParams),
  'task.reassign': noData(taskReassignParams),
  'approval.resolve': noData(approvalResolveParams),
  'policy.setMode': noData(object({ mode: approvalMode })),
  'grant.revoke': noData(object({ grantId: id('grt') })),
  'budget.set': noData(budgetSetParams),
  'prices.setManual': noData(pricesSetManualParams),
  'secret.set': noData(secretSetParams),
  'provider.save': shape(providerSaveParams, providerSaved),
  'provider.test': noData(providerTestParams),
  'models.setDefault': noData(modelsSetDefaultParams),
});

export type QueryName = keyof typeof QUERY_SHAPES;
export type CommandName = keyof typeof COMMAND_SHAPES;
type ResultOf<S> = S extends { readonly result: Schema<infer R> } ? R : undefined;

export type QueryMap = { [N in QueryName]: { params: Infer<(typeof QUERY_SHAPES)[N]['params']>; result: ResultOf<(typeof QUERY_SHAPES)[N]> } };
export type CommandMap = { [N in CommandName]: { params: Infer<(typeof COMMAND_SHAPES)[N]['params']>; result: ResultOf<(typeof COMMAND_SHAPES)[N]> } };
export type Command<N extends CommandName = CommandName> = { name: N; params: CommandMap[N]['params'] };
export type Query<N extends QueryName = QueryName> = { name: N; params: QueryMap[N]['params'] };
