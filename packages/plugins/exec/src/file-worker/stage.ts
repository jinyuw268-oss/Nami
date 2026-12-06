// 两段提交（06 第 3.3 节）：先把要删、要盖的原文件拷到暂存区，服务端入库成功以后才真删、真盖。
// 这里跑在工作进程里。入库失败由服务端丢掉暂存、不发第二段，所以原文件还在。
import { lstat, readFile } from 'node:fs/promises';
import type { BlobStore, FsContext, FsOp, FsOpResult } from '@product/contracts';
import type { BlobRef } from '@product/protocol';
import { fromSystemError } from '../file-common.js';
import { fileEntry, fileReal, LocalFileOps } from '../file-ops.js';
import { BACKUP_FILE_BYTES, finishDelete, prepareDelete } from '../file-write.js';

function context(workspace: string): FsContext {
  return {
    agentId: 'agt_worker', rootTaskId: 'tsk_worker', toolCallId: 'tcl_worker', workspace,
    boundary: { mode: 'workspace_auto', sandbox: 'enforce', extraWritable: [], extraReadable: [] },
  };
}

const empty = (): FsOpResult => ({ ok: true, data: {}, effects: { created: [], modified: [], deleted: [] } });

/** 覆盖前的那一份：普通文件、不超过 10 MB 才拷。没有这个文件、或不是要备份的，就不拷。 */
async function stageFile(file: string, blobs: BlobStore): Promise<FsOpResult> {
  let stat: Awaited<ReturnType<typeof lstat>> | undefined;
  try {
    stat = await lstat(file);
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
    if (code === 'ENOENT' || code === 'ENOTDIR') return empty();
    throw error;
  }
  if (!stat.isFile() || stat.size > BACKUP_FILE_BYTES) return empty();
  const backup: BlobRef = await blobs.put(await readFile(file), 'application/octet-stream', { copy: true });
  return { ok: true, data: {}, effects: { created: [], modified: [], deleted: [], backups: [backup] } };
}

/** 第一段：只拷贝，不改原文件。 */
export async function stageOp(op: FsOp, workspace: string, blobs: BlobStore): Promise<FsOpResult> {
  try {
    switch (op.op) {
      case 'delete': return await prepareDelete(op, fileEntry(workspace, op.path), blobs);
      case 'write': return await stageFile(fileReal(workspace, op.path), blobs);
      case 'edit': return await stageFile(fileReal(workspace, op.path), blobs);
      case 'move': return op.overwrite === true ? await stageFile(fileEntry(workspace, op.to), blobs) : empty();
      default: return empty();
    }
  } catch (error) {
    return fromSystemError(error, workspace);
  }
}

/** 第二段：备份已经入库，这里才删、才盖。删除不再备份一遍。 */
export async function commitOp(op: FsOp, workspace: string, blobs: BlobStore): Promise<FsOpResult> {
  if (op.op === 'delete') {
    const real = fileEntry(workspace, op.path);
    try {
      return await finishDelete(op, real);
    } catch (error) {
      return fromSystemError(error, real);
    }
  }
  return new LocalFileOps({ blobs }).execute(op, context(workspace));
}
