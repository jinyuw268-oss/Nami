// Format of the logo and name (01 Section 2.1 Section 5.1 Section 02 Section 2.1)
// Time-scheduled marking: `prefix _ ' plus 26 bits Crockford Base32 10 bits is millisecond time (large end), 16 bits is random; a string-by-string comparison is the same prefix.
// Type into template font (in `tsk_${string}`: The font is directly available, the prefixed identifiers cannot be combined; external strings are over-checked before they narrow down.
import { named, refine, string, type Schema } from './schema.js';

/** 01 All prefixes listed in Section 2.1, followed by the name in the document (written type names with a type name, field names with field names only).*/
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

/** A single mark by time and random source. Time is not the integer in [0, 2 ^50], random.next () Not in [0, 1) is a bug in the program, error is thrown (CR-06). */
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

/** Plugin identification (Section 2.1: builtin.The name.test.<name>, or inverted domain names for paragraphs 2 to 6; each lowercase letter starts with a lowercase number and short-wire length of no more than 64.*/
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

/** Type of event (01 Section 5.1): The core is "areas, things", all lowercases, underlined between words; third party is ext."Third Party Plugin." "Situation", "Situation", "Situation".*/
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
