// 附件目录（06 第 3.5 节）：本机服务写入、权限只读；摘要相符不重放，不符从大块内容重放。委派结束不清，clear 才删。
// 落盘名用 protocol 的 sanitizeFileName（10 SR-89），和上传同一份。
import { createHash } from 'node:crypto';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { BlobStore } from '@product/contracts';
import { sanitizeFileName, type UserAttachment } from '@product/protocol';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function segment(value: string): string {
  if (value === '' || value.includes('/') || value.includes('\\') || value === '.' || value === '..') throw new Error('附件路径段不合法');
  return value;
}

/** 落盘名。规则在 protocol，这里不另写一份。 */
export function storedName(name: string): string {
  return sanitizeFileName(name);
}

export class AttachmentDir {
  readonly #root: string;
  readonly #blobs: BlobStore;
  readonly #placed = new Map<string, { path: string } | { purged: true }>();

  constructor(tempRoot: string, blobs: BlobStore) {
    this.#root = tempRoot;
    this.#blobs = blobs;
  }

  async place(agentId: string, rootTaskId: string, attachment: UserAttachment): Promise<{ path: string } | { purged: true }> {
    const ref = attachment.ref.startsWith('att:') ? attachment.ref.slice(4) : attachment.ref;
    const path = join(this.#root, 'product-scratch', segment(agentId), 'attachments', segment(rootTaskId), segment(ref), storedName(attachment.name));
    const result = await this.#write(path, attachment);
    this.#placed.set(`${agentId}\0${rootTaskId}\0${attachment.ref}`, result);
    return result;
  }

  async prepare(agentId: string, rootTaskId: string, items: readonly UserAttachment[]): Promise<void> {
    for (const item of items) if (!this.#placed.has(`${agentId}\0${rootTaskId}\0${item.ref}`)) await this.place(agentId, rootTaskId, item);
  }

  knownPath(agentId: string, rootTaskId: string, ref: string): string | undefined {
    const found = this.#placed.get(`${agentId}\0${rootTaskId}\0${ref}`);
    return found !== undefined && 'path' in found ? found.path : undefined;
  }

  isPurged(agentId: string, rootTaskId: string, ref: string): boolean {
    const found = this.#placed.get(`${agentId}\0${rootTaskId}\0${ref}`);
    return found !== undefined && 'purged' in found;
  }

  async clear(agentId: string): Promise<void> {
    await rm(join(this.#root, 'product-scratch', segment(agentId), 'attachments'), { recursive: true, force: true });
    for (const key of this.#placed.keys()) if (key.startsWith(`${agentId}\0`)) this.#placed.delete(key);
  }

  async #write(path: string, attachment: UserAttachment): Promise<{ path: string } | { purged: true }> {
    let current: Uint8Array | undefined;
    try {
      current = await readFile(path);
    } catch {
      // 预期失败：还没有这个文件，下面从大块内容重放
      current = undefined;
    }
    if (current !== undefined && sha256(current) === attachment.blob.hash) return { path };
    const opened = await this.#blobs.open(attachment.blob);
    if ('purged' in opened) return { purged: true };
    const chunks: Uint8Array[] = [];
    for await (const chunk of opened) chunks.push(chunk);
    await mkdir(dirname(path), { recursive: true, mode: 0o755 });
    if (current !== undefined) await chmod(path, 0o644);
    await writeFile(path, Buffer.concat(chunks), { mode: 0o444 });
    await chmod(path, 0o444);
    return { path };
  }
}
