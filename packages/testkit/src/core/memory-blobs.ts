// MemoryJournal 的大块内容（01 第 6.4 节；JournalStore 的分块存取见 01 第 6.7 节）：按 sha256 存在内存里，同样的内容自动去重。
// stage() 给出 out/tmp/ 下的暂存文件（辅助程序、浏览器直接写文件的那条路），commit 时读回再存，discard 删掉不存。
// opts.name 原样记进 BlobRef.name，不清洗。
import { createHash } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { BlobStore } from '@product/contracts';
import type { BlobRef } from '@product/protocol';
import { tempDir } from './temp-dir.js';

const MAX_CHUNK_BYTES = 1024 * 1024;

export class MemoryBlobs implements BlobStore {
  readonly #bytes = new Map<string, Uint8Array>();
  readonly #uploads = new Map<string, { mime: string; parts: Buffer[] }>();
  #stageDir: string | undefined;
  #counter = 0;

  has(hash: string): boolean {
    return this.#bytes.has(hash);
  }

  async put(data: Uint8Array | AsyncIterable<Uint8Array>, mime: string, opts?: { copy?: true; name?: string }): Promise<BlobRef> {
    if (data instanceof Uint8Array) return this.#store(data, mime, opts?.name);
    const parts: Uint8Array[] = [];
    for await (const part of data) parts.push(part);
    return this.#store(Buffer.concat(parts), mime, opts?.name);
  }

  async stage(): Promise<{ path: string; commit(mime: string, opts?: { name?: string }): Promise<BlobRef>; discard(): Promise<void> }> {
    this.#stageDir ??= tempDir('memory-journal-staging');
    this.#counter += 1;
    const file = path.join(this.#stageDir, `stage-${this.#counter}`);
    return {
      path: file,
      commit: async (mime: string, opts?: { name?: string }) => {
        const ref = this.#store(await readFile(file), mime, opts?.name);
        await rm(file, { force: true });
        return ref;
      },
      discard: () => rm(file, { force: true }),
    };
  }

  async open(ref: BlobRef): Promise<AsyncIterable<Uint8Array> | { purged: true }> {
    const bytes = this.#bytes.get(ref.hash);
    if (bytes === undefined) return { purged: true };
    return (async function* chunks(): AsyncGenerator<Uint8Array> {
      yield bytes;
    })();
  }

  begin(mime: string): { uploadId: string } {
    this.#counter += 1;
    const uploadId = `upload-${this.#counter}`;
    this.#uploads.set(uploadId, { mime, parts: [] });
    return { uploadId };
  }

  chunk(uploadId: string, chunk: string): void {
    const upload = this.#upload(uploadId);
    const part = Buffer.from(chunk, 'base64');
    if (part.length > MAX_CHUNK_BYTES) throw new RangeError(`每块不超过 1 MB（01 第 6.7 节），收到 ${part.length} 字节`);
    upload.parts.push(part);
  }

  commit(uploadId: string): BlobRef {
    const upload = this.#upload(uploadId);
    this.#uploads.delete(uploadId);
    return this.#store(Buffer.concat(upload.parts), upload.mime);
  }

  read(ref: BlobRef, offset: number, length: number): string | { purged: true } {
    const bytes = this.#bytes.get(ref.hash);
    if (bytes === undefined) return { purged: true };
    return Buffer.from(bytes.subarray(offset, offset + length)).toString('base64');
  }

  #upload(uploadId: string): { mime: string; parts: Buffer[] } {
    const upload = this.#uploads.get(uploadId);
    if (upload === undefined) throw new Error(`没有这次上传：${uploadId}`);
    return upload;
  }

  #store(bytes: Uint8Array, mime: string, name?: string): BlobRef {
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (!this.#bytes.has(hash)) this.#bytes.set(hash, Uint8Array.from(bytes));
    return name === undefined ? { hash, size: bytes.length, mime } : { hash, size: bytes.length, mime, name };
  }
}
