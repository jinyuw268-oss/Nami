// 你给的附件在写入前核对（04b 第 2.6 节）：每个 blob 在库里，摘要和大小对得上，才定 ref 和 kind。
// 不对就整条拒绝（attachment.not_found），什么都不写。个数和大小的上限归 08，这里不查。name 原样记。
import { createHash } from 'node:crypto';
import type { BlobStore } from '@product/contracts';
import type { BlobRef, TaskId, UserAttachment, UserAttachmentInput } from '@product/protocol';
import type { Ctx } from './core.js';
import { OrchestratorFailure } from './errors.js';

const IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/** ref 是 att: 加摘要前 12 位；这个根任务里已经有别的摘要占了这 12 位，就加长到 16 位。 */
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

/** 核对并盖章。rootTaskId 用来避开这个根任务里已经用过的 ref。没有附件就返回 undefined。 */
/** 确认或修订方案时，把方案项里的 ref 解成根任务里记过的全文（04b 第 2.6 节）。对不上的略过：提方案时已经查过。 */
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

/** 个数和合计（08 第 6.8 节）。本机接口先查；这里再拦一次，超了就不核对、不写事件。 */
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
