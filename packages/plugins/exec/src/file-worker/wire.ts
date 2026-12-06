// 本机服务和文件工作进程之间的按行 JSON 通信（06 第 3.2 节，plugins/exec 内部格式，不对外）。
// 一行一个对象：服务发 WorkerRequest，工作进程回 WorkerResponse，用 id 对上；工作进程起来后先发一行 { ready: true }。
// 要删、要盖的原文件：工作进程先按 phase 'stage' 拷进备份目录并回话，原文件不动；
// 服务端存进大块内容以后再发 phase 'commit'，工作进程才真删、真盖。没有 phase 的请求仍是一次做完（进程内直接调用）。
import type { FsOp, FsOpResult } from '@product/contracts';
import {
  array, blobRef, boolean, integer, json, literal, object, optional, record, string, union, type Schema,
} from '@product/protocol';

/** 备份暂存目录在草稿区 tmp/ 下的名字；服务端和工作进程都认这一个。 */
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

/** 工作进程起来后的第一行。 */
export const READY_LINE = '{"ready":true}';
export const workerReadySchema: Schema<{ ready: true }> = object({ ready: literal(true) });

export function encodeLine(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}
