// Two paragraphs submitted (06 Section 3.3): First, copy the original file to be covered to the temporary storage area, and then delete it after service end is successfully completed.
// This is running through the work process. The library failed to go through the service, and no second paragraph was sent, so the original file was still there.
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

/** Cover the previous one: normal file, not exceeding 10 MB I'm not gonna do it. I'm not gonna do it without this file or with backup.*/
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

/** Paragraph 1: Copy only, not change original document.*/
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

/** Second paragraph: Backup is in the library, it's only deleted here, it's covered. Delete it again.*/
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
