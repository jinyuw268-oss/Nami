// *Syntax: symmetric 01 Section 8.2, code 08 Section 8.2 (Appendix 1.2.sse.ts...fields unknown on the frame are ignored (responses can add fields, 08 Section 2.1),
// The envelope of events in the frame is 01, strictly checked.hello The component report with the 02 Section 9.2 type: client To verify it, but...contracts Dependency protocol,
// And it's not going to work, so it's got a line shape here.TrustLevel Put it in the envelope.
import { eventEnvelope, trustLevel, type EpochMs, type EventEnvelope, type Seq, type TrustLevel } from '../envelope.js';
import { id, pluginId, type ComputerSessionId, type DeviceId, type PluginId } from '../ids.js';
import { array, boolean, integer, literal, named, number, object, optional, string, union, type Checked, type Schema } from '../schema.js';

/** hello.protocol: version of frame format.*/
export const STREAM_PROTOCOL = 1;

export type StreamTransport = 'sse' | 'poll' | 'ws';
export type SlotId = 'journal' | 'secrets' | 'policy' | 'sandbox' | 'gateway' | 'models' | 'runtime' | 'orchestrator';

export interface ComponentEntry {
  slot: SlotId; plugin: PluginId; version: string; trust: TrustLevel;
  builtin: boolean; protected: boolean; state: 'active' | 'unavailable';
}
export interface ComponentsReport { components: ComponentEntry[]; assembly: { source: 'data_dir' | 'cli'; revision: number; drift: boolean } }

export interface LiveChannel { kind: 'browser_view'; computerSessionId: ComputerSessionId }
export interface LiveFrame { at: EpochMs; mime: 'image/jpeg' | 'image/png'; width: number; height: number; data: string }   // data Yes base64

export type StreamFrame =
  | { kind: 'hello'; protocol: number; serverTime: EpochMs; headSeq: Seq; projectionVersion: string;
      transport: 'loopback' | 'lan_plain' | 'lan_tls' | 'remote';
      session: { scope: 'desktop' | 'device'; deviceId?: DeviceId };
      components: ComponentsReport;
      clock: { kind: 'live' } | { kind: 'replay_check'; speed: number };
      warnings: 'data_dir_permissions'[] }
  | { kind: 'event'; event: EventEnvelope }
  | { kind: 'caught_up'; seq: Seq }
  | { kind: 'heartbeat'; serverTime: EpochMs; headSeq: Seq }
  | { kind: 'live'; channel: LiveChannel; afterSeq: Seq; frame: LiveFrame }
  | { kind: 'resync'; reason: 'too_far_behind' | 'projection_changed' | 'segment_removed' };

/** Response to long-duration queries (Section 8.5.08).*/
export interface PollResponse { frames: StreamFrame[]; cursor: Seq }

const IGNORE_UNKNOWN = { unknownKeys: 'ignore' } as const;
const seq = integer({ min: 0 });
const epochMs = integer({ min: 0 });
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export const streamTransport: Schema<StreamTransport> = named('StreamTransport', union(literal('sse'), literal('poll'), literal('ws')));

export const slotId: Schema<SlotId> = named('SlotId', union(
  literal('journal'), literal('secrets'), literal('policy'), literal('sandbox'), literal('gateway'), literal('models'), literal('runtime'), literal('orchestrator'),
));

export const componentsReport: Schema<ComponentsReport> = named('ComponentsReport', object({
  components: array(object({
    slot: slotId, plugin: pluginId, version: string({ minLength: 1 }), trust: trustLevel,
    builtin: boolean(), protected: boolean(), state: union(literal('active'), literal('unavailable')),
  }, IGNORE_UNKNOWN)),
  assembly: object({ source: union(literal('data_dir'), literal('cli')), revision: integer({ min: 0 }), drift: boolean() }, IGNORE_UNKNOWN),
}, IGNORE_UNKNOWN));

/** Yeah.stream.live The requested entries, so the unknown fields are wrong.*/
export const liveChannel: Schema<LiveChannel> = named('LiveChannel', object({ kind: literal('browser_view'), computerSessionId: id('cps') }));

const liveFrame = object({
  at: epochMs, mime: union(literal('image/jpeg'), literal('image/png')), width: integer({ min: 1 }), height: integer({ min: 1 }), data: string({ pattern: BASE64 }),
}, IGNORE_UNKNOWN);

const hello = object({
  kind: literal('hello'), protocol: integer({ min: 1 }), serverTime: epochMs, headSeq: seq, projectionVersion: string({ minLength: 1 }),
  transport: union(literal('loopback'), literal('lan_plain'), literal('lan_tls'), literal('remote')),
  session: object({ scope: union(literal('desktop'), literal('device')), deviceId: optional(id('dev')) }, IGNORE_UNKNOWN),
  components: componentsReport,
  clock: union(object({ kind: literal('live') }, IGNORE_UNKNOWN), object({ kind: literal('replay_check'), speed: number({ min: 0 }) }, IGNORE_UNKNOWN)),
  warnings: array(literal('data_dir_permissions')),
}, IGNORE_UNKNOWN);

export const streamFrame: Schema<StreamFrame> = named('StreamFrame', union(
  hello,
  object({ kind: literal('event'), event: eventEnvelope }, IGNORE_UNKNOWN),
  object({ kind: literal('caught_up'), seq }, IGNORE_UNKNOWN),
  object({ kind: literal('heartbeat'), serverTime: epochMs, headSeq: seq }, IGNORE_UNKNOWN),
  object({ kind: literal('live'), channel: liveChannel, afterSeq: seq, frame: liveFrame }, IGNORE_UNKNOWN),
  object({ kind: literal('resync'), reason: union(literal('too_far_behind'), literal('projection_changed'), literal('segment_removed')) }, IGNORE_UNKNOWN),
));

export const pollResponse: Schema<PollResponse> = named('PollResponse', object({ frames: array(streamFrame), cursor: seq }, IGNORE_UNKNOWN));

/** Temporary channel in query string (08 Section 8.1)live Parameters: browser_view: Session Identification.*/
export function liveChannelParam(channel: LiveChannel): string {
  return `${channel.kind}:${channel.computerSessionId}`;
}

export function parseLiveChannelParam(text: string): Checked<LiveChannel> {
  const colon = text.indexOf(':');
  const kind = text.slice(0, colon);
  if (colon < 0 || kind !== 'browser_view') return { ok: false, issues: [{ path: 'live', message: '临时频道应写成 browser_view:<会话标识>（08 第 8.1 节）' }] };
  return liveChannel.check({ kind, computerSessionId: text.slice(colon + 1) }, 'live');
}
