// Uniform access to file operations (06 Section 3.2, 3.3): FsOp The path is solved by a genuine path, which is divided into reading, writing of operations, and the error reported by the system is converted into a tool error code.
// This code is the future file work process(P1-20 The one that ran: the system refused to cross the border when entering the sandbox; now runs directly into the machine service without sandboxes.
// Only for the test and the uncut sandbox development portal (06 "optional" in Section 3.2), not as a boundary.
import { basename, dirname, join, resolve } from 'node:path';
import type { BlobStore, FsContext, FsOp, FsOpResult } from '@product/contracts';
import { fromSystemError } from './file-common.js';
import { listOp, readOp, searchOp } from './file-read.js';
import { deleteOp, editOp, mkdirOp, moveOp, writeOp } from './file-write.js';
import { resolveReal } from './paths.js';

/** Follow the symbol link to the real path.*/
export function fileReal(workspace: string, input: string): string {
  return resolveReal(input, workspace).real;
}

/** Only the directory is deciphered, the last paragraph remains as it is: delete, the rename is the link itself, and the target outside the link cannot be deleted.*/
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
