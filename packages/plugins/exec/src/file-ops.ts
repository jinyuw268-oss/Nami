// 文件操作的统一入口（06 第 3.2、3.3 节）：把 FsOp 的路径解析成真实路径，分给读、写各个操作，系统报的错换成工具错误码。
// 这份代码就是将来文件工作进程（P1-20）里跑的那份：进沙箱时越界由系统拒绝；现在直接在本机服务进程里跑，没有沙箱，
// 只给测试和还没接真沙箱的开发入口用（06 第 3.2 节的“备选”），不要当成有边界的实现。
import { basename, dirname, join, resolve } from 'node:path';
import type { BlobStore, FsContext, FsOp, FsOpResult } from '@product/contracts';
import { fromSystemError } from './file-common.js';
import { listOp, readOp, searchOp } from './file-read.js';
import { deleteOp, editOp, mkdirOp, moveOp, writeOp } from './file-write.js';
import { resolveReal } from './paths.js';

/** 跟着符号链接走到真实路径（读、写、改、建目录）。 */
export function fileReal(workspace: string, input: string): string {
  return resolveReal(input, workspace).real;
}

/** 只解析所在目录，最后一段保持原样：删、改名认的是链接本身，不能把链接外面的目标删掉。 */
export function fileEntry(workspace: string, input: string): string {
  const absolute = resolve(workspace, input);
  return join(resolveReal(dirname(absolute), workspace).real, basename(absolute));
}

export class LocalFileOps {
  readonly #blobs: BlobStore;

  constructor(deps: { blobs: BlobStore }) {
    this.#blobs = deps.blobs;
  }

  async execute(op: FsOp, context: FsContext): Promise<FsOpResult> {
    let touched = context.workspace;
    try {
      switch (op.op) {
        case 'read': touched = fileReal(context.workspace, op.path); return await readOp(op, touched);
        case 'list': touched = fileReal(context.workspace, op.path); return await listOp(op, touched);
        case 'search': touched = fileReal(context.workspace, op.path ?? context.workspace); return await searchOp(op, touched);
        case 'write': touched = fileReal(context.workspace, op.path); return await writeOp(op, touched);
        case 'edit': touched = fileReal(context.workspace, op.path); return await editOp(op, touched);
        case 'move': touched = fileEntry(context.workspace, op.from); return await moveOp(op, touched, fileEntry(context.workspace, op.to));
        case 'delete': touched = fileEntry(context.workspace, op.path); return await deleteOp(op, touched, this.#blobs);
        case 'mkdir': touched = fileReal(context.workspace, op.path); return await mkdirOp(touched);
      }
    } catch (error) {
      return fromSystemError(error, touched);
    }
  }
}
