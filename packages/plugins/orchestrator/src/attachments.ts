// Check your attachments before writing (04b Section 2.6: Each blob In the library, the summary and size match.ref and kind.
// Rejected in its entirety (in its entirety)attachment.not_found Nothing. The upper limit of the number and size is 08, not here.name The original.
import { createHash } from 'node:crypto';
import type { BlobStore } from '@product/contracts';
import type { BlobRef, TaskId, UserAttachment, UserAttachmentInput } from '@product/protocol';
import type { Ctx } from './core.js';
import { OrchestratorFailure } from './errors.js';

const IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/** ref Yes.att: Add 12 bits to the summary; this root has already had another 12 bit, and it's 16 bits.*/
export function attachmentRef(hash: string, taken: ReadonlyMap<string, string>): string {
  const short = `att:${hash.slice(0, 12)}`;
  const owner = taken.get(short);
  if (owner === undefined || owner === hash) return short;
  return `att:${hash.slice(0, 16)}`;
}

export async function readBlob(blobs: Pick<BlobStore, 'open'>, blob: BlobRef): Promise<Uint8Array | undefined> {
  const opened = await blobs.open(blob);
  if ('purged' in opened) return undefined;
  const parts: Uint8Array[] = [];
  for await (const part of opened) parts.push(part);
  return Buffer.concat(parts);
}

export async function sealUserAttachments(
  inputs: readonly UserAttachmentInput[] | undefined,
  read: (blob: BlobRef) => Promise<Uint8Array | undefined>,
  taken: ReadonlyMap<string, string>,
): Promise<{ ok: true; attachments?: UserAttachment[] } | { ok: false; index: number }> {
  if (inputs === undefined || inputs.length === 0) return { ok: true };
  const seen = new Map(taken);
  const attachments: UserAttachment[] = [];
  for (let index = 0; index < inputs.length; index += 1) {
    const item = inputs[index];
    if (item === undefined) return { ok: false, index };
    const bytes = await read(item.blob);
    const hash = bytes === undefined ? undefined : createHash('sha256').update(bytes).digest('hex');
    if (bytes === undefined || hash !== item.blob.hash || bytes.length !== item.blob.size) return { ok: false, index };
    const ref = attachmentRef(hash, seen);
    seen.set(ref, hash);
    attachments.push({
      blob: item.blob, name: item.name, ref, kind: IMAGE_MIME.has(item.blob.mime) ? 'image' : 'file',
    });
  }
  return { ok: true, attachments };
}

/** Check and stamp.rootTaskId It's a way to avoid the mission that's already been used.ref... andgoback without an attachment.undefined. */
/** When confirming or revising a programme, make sure that the programme ref Retrieve as full text in the root task (04b Section 2.6. Approximate over-reconciled: the proposal was already examined.*/
export function expandAttachmentRefs(
  known: Readonly<Record<string, UserAttachment>> | undefined, refs: readonly string[] | undefined,
): UserAttachment[] | undefined {
  if (refs === undefined || refs.length === 0 || known === undefined) return undefined;
  const found = refs.flatMap((ref) => {
    const att = known[ref];
    return att === undefined ? [] : [att];
  });
  return found.length === 0 ? undefined : found;
}

const MAX_COUNT = 10;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;

/** Number and sum (08 Section 6.8). This interface is checked first; stop here again, over check, not write an incident.*/
function overQuota(inputs: readonly UserAttachmentInput[]): OrchestratorFailure | undefined {
  if (inputs.length > MAX_COUNT) return new OrchestratorFailure('invalid', '一条最多 10 个附件');
  let total = 0;
  for (const item of inputs) total += item.blob.size;
  if (!Number.isFinite(total) || total > MAX_TOTAL_BYTES) return new OrchestratorFailure('invalid', '一条附件合计不能超过 100 MB');
  return undefined;
}

export async function requireAttachments(
  ctx: Ctx, inputs: readonly UserAttachmentInput[] | undefined, rootTaskId?: TaskId,
): Promise<UserAttachment[] | undefined> {
  const quota = inputs === undefined || inputs.length === 0 ? undefined : overQuota(inputs);
  if (quota !== undefined) throw quota;
  const taken = new Map<string, string>();
  const known = rootTaskId === undefined ? undefined : ctx.world().tasks[rootTaskId]?.root?.userAttachments;
  if (known !== undefined) {
    for (const ref of Object.keys(known)) {
      const att = known[ref];
      if (att !== undefined) taken.set(ref, att.blob.hash);
    }
  }
  const sealed = await sealUserAttachments(inputs, (blob) => readBlob(ctx.deps.journal.blobs, blob), taken);
  if (!sealed.ok) {
    throw new OrchestratorFailure('precondition_failed', `附件 ${sealed.index} 不在或对不上`, {
      domain: 'attachment.not_found', current: { index: sealed.index },
    });
  }
  return sealed.attachments;
}
