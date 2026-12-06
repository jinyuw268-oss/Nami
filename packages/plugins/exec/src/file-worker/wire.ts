// Lines between the service and the document process JSON Communications (06 Section 3.2, plugins/exec Internal format, not external)
// One object in one line: service delivery WorkerRequest, Work Process Back WorkerResponse♪ With ♪id Up; start with a line after the work process ready: true }.
// Delete, original file to be covered: Work process first phase 'stage' Copying and responding to backup directories, the original file remains unchanged;
// Save large pieces of the service before sending them phase 'commit'Cause it's the work that's really done.phase The request is still a complete one (direct call within the process).
import type { FsOp, FsOpResult } from '@product/contracts';
import {
  array, blobRef, boolean, integer, json, literal, object, optional, record, string, union, type Schema,
} from '@product/protocol';

/** Backup suspense directory in draft area tmp/The name of the next one; this one is recognized by the service and the work process.*/
export const BACKUP_DIR_NAME = 'file-worker-backups';

const path = string({ minLength: 1, maxLength: 4096 });
const sha = string({ pattern: /^[0-9a-f]{64}$/ });

export const fsOpSchema: Schema<FsOp> = union(
  object({ op: literal('read'), path, offset: optional(integer({ min: 1 })), limit: optional(integer({ min: 1 })) }),
  object({ op: literal('list'), path, depth: optional(integer({ min: 1 })), glob: optional(string({ minLength: 1 })) }),
  object({ op: literal('search'), pattern: string({ minLength: 1 }), path: optional(path), glob: optional(string({ minLength: 1 })), maxResults: optional(integer({ min: 1 })) }),
  object({ op: literal('write'), path, content: string(), expectedHash: optional(sha) }),
  object({
    op: literal('edit'), path, expectedHash: optional(sha),
    edits: array(object({ old: string({ minLength: 1 }), new: string(), replaceAll: optional(boolean()) })),
  }),
  object({ op: literal('move'), from: path, to: path, overwrite: optional(boolean()) }),
  object({ op: literal('delete'), path, recursive: optional(boolean()) }),
  object({ op: literal('mkdir'), path }),
);

export type WorkerPhase = 'stage' | 'commit';

export interface WorkerRequest { id: number; workspace: string; op: FsOp; phase?: WorkerPhase }
export const workerRequestSchema: Schema<WorkerRequest> = object({
  id: integer({ min: 0 }), workspace: path, op: fsOpSchema, phase: optional(union(literal('stage'), literal('commit'))),
});

const effects = object({
  created: array(string()), modified: array(string()), deleted: array(string()),
  moved: optional(array(object({ from: string(), to: string() }))), backups: optional(array(blobRef)),
});

export const fsOpResultSchema: Schema<FsOpResult> = union(
  object({ ok: literal(true), data: record(json()), effects: optional(effects) }),
  object({
    ok: literal(false),
    error: union(literal('not_found'), literal('conflict'), literal('not_unique'), literal('too_large'), literal('binary'), literal('denied_by_sandbox'), literal('io_error')),
    path: optional(string()), message: string(),
  }),
);

export interface WorkerResponse { id: number; result: FsOpResult }
export const workerResponseSchema: Schema<WorkerResponse> = object({ id: integer({ min: 0 }), result: fsOpResultSchema });

/** First line after the work process.*/
export const READY_LINE = '{"ready":true}';
export const workerReadySchema: Schema<{ ready: true }> = object({ ready: literal(true) });

export function encodeLine(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}
