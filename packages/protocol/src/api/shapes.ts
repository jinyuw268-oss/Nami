// 路由的线上格式（08 第 6 节的请求与响应）：名字 → { params, result } 一对 Schema。CommandMap、QueryMap 由它推出（08 第 6.1 节），
// client 用同一份校验响应。请求体不认识的字段算错（422），响应体的忽略（08 第 2.1 节）。
// 08 自己定了格式的在这里；别章的命令与查询的字段在 domain-shapes.ts，随归属章的类型逐条补进。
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

// 一次性码与令牌：前缀加 43 个 base64url 字符（08 第 3.1 节）。
export const loginCode: Schema<string> = named('LoginCode', string({ pattern: /^lgc_[A-Za-z0-9_-]{43}$/ }));
const sessionToken = string({ pattern: /^ses_[A-Za-z0-9_-]{43}$/ });
const deviceToken = string({ pattern: /^dvt_[A-Za-z0-9_-]{43}$/ });

export type SessionHolder = 'window' | 'shell' | 'standalone';
export const sessionHolder: Schema<SessionHolder> = named('SessionHolder', union(literal('window'), literal('shell'), literal('standalone')));

/** 命令的统一返回（08 第 7.1 节）；D 是这条命令额外返回值的类型。 */
export interface CommandResult<D = unknown> {
  commandId: CommandId;
  status: 'applied' | 'accepted';   // applied 回 200：事件已写入；accepted 回 202：结果以之后的事件为准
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
  transports: StreamTransport[];   // 服务端愿意提供的推送传输，按优先顺序（08 第 8.5 节）
}

export const serviceInfo: Schema<ServiceInfo> = named('ServiceInfo', object({
  version: nonEmpty, apiVersion, mode: union(literal('desktop'), literal('standalone')), startedAt: epochMs,
  projectionVersion: nonEmpty, catalogVersion: nonEmpty, headSeq: seq, transports: array(streamTransport),
}, IGNORE_UNKNOWN));

/** 快照的外层（01 第 8.1 节写明由 protocol 给出）：state 是推算状态，对 client 不透明，只交给 projection。 */
export interface Snapshot { atSeq: Seq; projectionVersion: string; state: unknown }

export const snapshot: Schema<Snapshot> = named('Snapshot', object({ atSeq: seq, projectionVersion: nonEmpty, state: json() }, IGNORE_UNKNOWN));

// 两个公开的 POST 不返回 CommandResult，由 client 的 login、pair 专门处理，不进 CommandMap。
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
 * exec.denyRead、exec.allowUnixSockets 的一项：以 / 开头，或者是 ~、以 ~ 开头；全局设置里的相对路径没有参照物。
 * 存的是你写的原样，~ 由执行这一侧拼沙箱配置时展开（denyReadEntry 要和原样对得上）。
*/
const settingPath = refine(nonEmpty, '以 / 开头，或者是 ~、以 ~/ 开头的路径', (path) => path.startsWith('/') || path === '~' || path.startsWith('~/'));

/** 08 第 6.7 节的设置键与取值；exec.* 四个的语义归 06（第 4.2 节，只对以后启动的运行生效），budget.default 归 03。 */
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

/** 没有额外返回值的命令：CommandResult 里不带 data。 */
function noData<P>(params: Schema<P>): NoData<P> {
  return Object.freeze({ params, result: undefined });
}

const nothing = object({});

const planPreview = named('PlanPreview', object({
  sites: array(siteRule),
  problems: array(string()),
  clipped: array(object({ itemId: nonEmpty, fields: array(oneOf(['maxMode', 'layers', 'apps', 'mcpServers'])) })),
}, IGNORE_UNKNOWN));

/** 路径模板里的名字从 params 取，其余字段 GET 时进查询串、写请求进 JSON 请求体（client 与 gateway 照同一规则拆合）。 */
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
  // 08 第 6.3 节：结果就是 05 previewPlan 的原样。
  'plan.preview': shape(object({ planId: id('pln'), revision: integer({ min: 1 }) }), planPreview),
});

/** 查询串里是数组的参数：只有一项时也要拆回数组（client 把数组写成同名的几项，08 第 6.1 节）。 */
export const QUERY_LIST_PARAMS: Readonly<Partial<Record<keyof typeof QUERY_SHAPES, readonly string[]>>> = Object.freeze({
  'events.list': Object.freeze(['types', 'excludeTypes', 'seqs']),
});

export const COMMAND_SHAPES = Object.freeze({
  'session.end': noData(nothing),
  'session.mintLoginCode': shape(nothing, named('LoginCodeIssued', object({ code: loginCode, expiresAt: epochMs }, IGNORE_UNKNOWN))),
  'service.stop': noData(object({ reason: literal('user') })),
  'dialog.pickFolder': shape(
    object({ purpose: nonEmpty, multiple: optional(boolean()) }),
    named('PickedFolders', object({ paths: union(array(nonEmpty), literal(null)) }, IGNORE_UNKNOWN)),   // null：你取消了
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
