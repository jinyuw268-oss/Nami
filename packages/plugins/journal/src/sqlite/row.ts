// Decoding between envelopes and the line of the Factual Form (01 Section 6.2): Scope♪ Disguised in columns, actor, data, blobs, via Save JSON Text, hash Save 32 original bytes.
// Read the whole line and press it.protocol Envelope format verification, bad lines return as a problem, no error.
import { eventEnvelope, json, parseJson, type Checked, type EventEnvelope, type SchemaIssue } from '@product/protocol';
import type { SQLOutputValue } from 'node:sqlite';

export interface EventRow {
  seq: number; id: string; ts: number; type: string; v: number; provenance: string; source: string; actor: string;
  root_task_id: string | null; task_id: string | null; agent_id: string | null; assignment_id: string | null;
  corr: string | null; cause: number | null; data: string; blobs: string | null; via: string | null; hash: Uint8Array;
}

export const ROW_COLUMNS: readonly (keyof EventRow)[] = [
  'seq', 'id', 'ts', 'type', 'v', 'provenance', 'source', 'actor', 'root_task_id', 'task_id', 'agent_id', 'assignment_id',
  'corr', 'cause', 'data', 'blobs', 'via', 'hash',
];

export type StoredRow = Readonly<Record<string, SQLOutputValue>>;

const HASH_BYTES = 32;

export function toRow(event: EventEnvelope): EventRow {
  return {
    seq: event.seq, id: event.id, ts: event.ts, type: event.type, v: event.v, provenance: event.provenance,
    source: `${event.source.plugin}@${event.source.version}`,
    actor: JSON.stringify(event.actor),
    root_task_id: event.scope.rootTaskId ?? null, task_id: event.scope.taskId ?? null,
    agent_id: event.scope.agentId ?? null, assignment_id: event.scope.assignmentId ?? null,
    corr: event.corr ?? null, cause: event.cause ?? null,
    data: JSON.stringify(event.data),
    blobs: event.blobs === undefined ? null : JSON.stringify(event.blobs),
    via: event.via === undefined ? null : JSON.stringify(event.via),
    hash: Buffer.from(event.hash, 'hex'),
  };
}

export function fromRow(row: Readonly<Record<string, unknown>>): Checked<EventEnvelope> {
  const issues: SchemaIssue[] = [];
  const jsonColumn = (name: string): unknown => {
    const text = row[name];
    if (text === null || text === undefined) return undefined;
    if (typeof text !== 'string') {
      issues.push({ path: name, message: '应是 JSON 文本' });
      return undefined;
    }
    const parsed = parseJson(text, json());
    if (parsed.ok) return parsed.value;
    issues.push(...parsed.issues.map((issue) => ({ ...issue, path: `${name}${issue.path}` })));
    return undefined;
  };
  const optionalColumn = (name: string): unknown => row[name] ?? undefined;

  const source = row['source'];
  const at = typeof source === 'string' ? source.lastIndexOf('@') : -1;
  if (typeof source !== 'string' || at <= 0) issues.push({ path: 'source', message: '应是“插件标识@版本”' });
  const hash = row['hash'];
  if (!(hash instanceof Uint8Array) || hash.length !== HASH_BYTES) issues.push({ path: 'hash', message: `应是 ${HASH_BYTES} 个字节` });

  const candidate = dropUndefined({
    seq: row['seq'], id: row['id'], ts: row['ts'], type: row['type'], v: row['v'], provenance: row['provenance'],
    source: typeof source === 'string' && at > 0 ? { plugin: source.slice(0, at), version: source.slice(at + 1) } : undefined,
    actor: jsonColumn('actor'),
    scope: dropUndefined({
      rootTaskId: optionalColumn('root_task_id'), taskId: optionalColumn('task_id'),
      agentId: optionalColumn('agent_id'), assignmentId: optionalColumn('assignment_id'),
    }),
    corr: optionalColumn('corr'), cause: optionalColumn('cause'),
    data: jsonColumn('data'), blobs: jsonColumn('blobs'), via: jsonColumn('via'),
    hash: hash instanceof Uint8Array ? Buffer.from(hash).toString('hex') : undefined,
  });
  if (issues.length > 0) return { ok: false, issues };
  return eventEnvelope.check(candidate);
}

function dropUndefined(fields: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}
