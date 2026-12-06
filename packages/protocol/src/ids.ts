// 标识与名字的格式（01 第 2.1 节、第 5.1 节；02 第 2.1 节）。
// 时间有序的标识：`前缀_` 加 26 位 Crockford Base32，前 10 位是毫秒时间（大端），后 16 位随机；同一前缀下按字符串比较就是按时间先后。
// 类型写成模板字面量（`tsk_${string}`）：字面量直接可用，不同前缀的标识混用编不过；外部来的字符串过了校验才收窄成它。
import { named, refine, string, type Schema } from './schema.js';

/** 01 第 2.1 节列出的全部前缀，后面是文档里的名字（有类型名的写类型名，只有字段名的写字段名）。 */
const ID_NAMES = {
  evt: 'EventId', tsk: 'TaskId', pln: 'PlanId', asg: 'AssignmentId', agt: 'AgentId', mdl: 'ModelCallId', tcl: 'ToolCallId',
  apr: 'ApprovalId', grt: 'GrantId', hof: 'HandoffId', msg: 'MessageId', art: 'ArtifactId', cps: 'ComputerSessionId',
  lse: 'LeaseId', dev: 'DeviceId', sch: 'ScheduleId', tmp: 'TeamTemplateId', wai: 'WaitId',
  run: 'RunId', blk: 'blockId', dny: 'denialId', prc: 'ProcessId', obs: 'observationId', snp: 'snapshotId',
  cmd: 'CommandId', pai: 'PairingId', ssn: 'SessionId', stm: 'StreamId', mcp: 'McpServerId', exp: 'exportId',
} as const;

export type IdPrefix = keyof typeof ID_NAMES;
export const ID_PREFIXES: readonly IdPrefix[] = Object.freeze(
  ['evt', 'tsk', 'pln', 'asg', 'agt', 'mdl', 'tcl', 'apr', 'grt', 'hof', 'msg', 'art', 'cps', 'lse', 'dev', 'sch', 'tmp', 'wai',
    'run', 'blk', 'dny', 'prc', 'obs', 'snp', 'cmd', 'pai', 'ssn', 'stm', 'mcp', 'exp'] as const,
);

export type Id<P extends IdPrefix> = `${P}_${string}`;
export type EventId = Id<'evt'>;
export type TaskId = Id<'tsk'>;
export type PlanId = Id<'pln'>;
export type AssignmentId = Id<'asg'>;
export type AgentId = Id<'agt'>;
export type ModelCallId = Id<'mdl'>;
export type ToolCallId = Id<'tcl'>;
export type ApprovalId = Id<'apr'>;
export type GrantId = Id<'grt'>;
export type HandoffId = Id<'hof'>;
export type MessageId = Id<'msg'>;
export type ArtifactId = Id<'art'>;
export type ComputerSessionId = Id<'cps'>;
export type LeaseId = Id<'lse'>;
export type DeviceId = Id<'dev'>;
export type ScheduleId = Id<'sch'>;
export type TeamTemplateId = Id<'tmp'>;
export type WaitId = Id<'wai'>;
export type RunId = Id<'run'>;
export type ProcessId = Id<'prc'>;
export type CommandId = Id<'cmd'>;
export type PairingId = Id<'pai'>;
export type SessionId = Id<'ssn'>;
export type StreamId = Id<'stm'>;
export type McpServerId = Id<'mcp'>;

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TIME_LIMIT = 32 ** 10;

export function id<P extends IdPrefix>(prefix: P): Schema<Id<P>> {
  const pattern = new RegExp(`^${prefix}_[0-9A-HJKMNP-TV-Z]{26}$`);
  const rule = `${prefix}_ 加 26 位 Crockford Base32（01 第 2.1 节）`;
  return named(ID_NAMES[prefix], refine(string(), rule, (value: string): value is Id<P> => pattern.test(value)));
}

/** 按时间和随机源拼一个标识。时间不是 [0, 2^50) 里的整数、random.next() 不在 [0, 1) 是程序缺陷，抛错（CR-06）。 */
export function makeId<P extends IdPrefix>(prefix: P, timeMs: number, random: { next(): number }): Id<P> {
  if (!Object.hasOwn(ID_NAMES, prefix)) throw new Error(`makeId 不认识这个前缀：${prefix}`);
  if (!Number.isSafeInteger(timeMs) || timeMs < 0 || timeMs >= TIME_LIMIT) {
    throw new RangeError(`makeId 的时间要是 [0, 2^50) 里的整数毫秒，实际是 ${timeMs}`);
  }
  let time = '';
  for (let rest = timeMs, i = 0; i < 10; i += 1, rest = Math.floor(rest / 32)) time = ALPHABET.charAt(rest % 32) + time;
  let tail = '';
  for (let i = 0; i < 16; i += 1) {
    const r = random.next();
    if (!(r >= 0 && r < 1)) throw new RangeError(`random.next() 要在 [0, 1) 里，实际是 ${r}`);
    tail += ALPHABET.charAt(Math.floor(r * 32));
  }
  return `${prefix}_${time}${tail}`;
}

/** 插件标识（02 第 2.1 节）：builtin.<名字>、test.<名字>，或 2 至 6 段的倒写域名；每段小写字母开头、只含小写字母数字和短横线，总长不超过 64。 */
export type PluginId = `${string}.${string}`;

const SEGMENT = /^[a-z][a-z0-9-]*$/;
const RESERVED_FIRST = new Set(['ext', 'product']);
const PRODUCT_FIRST = new Set(['builtin', 'test']);

function isPluginId(value: string, thirdPartyOnly: boolean): value is PluginId {
  const segments = value.split('.');
  const first = segments[0] ?? '';
  if (value.length > 64 || segments.length < 2 || segments.length > 6 || !segments.every((s) => SEGMENT.test(s))) return false;
  if (RESERVED_FIRST.has(first)) return false;
  if (PRODUCT_FIRST.has(first)) return !thirdPartyOnly && segments.length === 2;
  return true;
}

export const pluginId: Schema<PluginId> = named('PluginId', refine(
  string(), '插件标识：builtin.<名字>、test.<名字> 或 2 至 6 段的倒写域名（02 第 2.1 节）',
  (value: string): value is PluginId => isPluginId(value, false),
));

/** 事件类型（01 第 5.1 节）：核心是“领域.事情”，全部小写、单词之间用下划线；第三方是 ext.<第三方插件标识>.<事情>，<事情> 不含点。 */
export type EventType = `${string}.${string}`;

const CORE_TYPE = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
const EXT_THING = /^[a-z0-9_]+$/;

function isEventType(value: string): value is EventType {
  if (!value.startsWith('ext.')) return CORE_TYPE.test(value);
  const rest = value.slice('ext.'.length);
  const dot = rest.lastIndexOf('.');
  return dot > 0 && EXT_THING.test(rest.slice(dot + 1)) && isPluginId(rest.slice(0, dot), true);
}

export const eventType: Schema<EventType> = named('EventType', refine(
  string(), '事件类型：领域.事情，或 ext.<第三方插件标识>.<事情>（01 第 5.1 节）', isEventType,
));
