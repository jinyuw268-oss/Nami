// 测试用的事件信封：只填推算会看的字段，其余取固定的合格值（01 第 2.1 节）。
import type { AgentId, EventEnvelope, EventType, JsonValue } from '@product/protocol';

const HASH = '0123456789abcdef'.repeat(4);

export function event(seq: number, type: EventType, data: JsonValue = {}, agentId?: AgentId, ts: number = 1_000 * seq): EventEnvelope {
  return {
    seq, id: 'evt_01ARYZ6S41TSV4RRFFQ69G5FAV', ts, type, v: 1, provenance: 'observed',
    source: { plugin: 'builtin.runtime', version: '0.1.0' }, actor: { kind: 'system', module: 'test' },
    scope: agentId === undefined ? {} : { agentId }, data, hash: HASH,
  };
}
