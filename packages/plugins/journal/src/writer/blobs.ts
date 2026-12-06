// 大块内容（01 第 6.4、6.7 节）：对 JournalStore 的分块接口（块是 base64，每块不超过 1 MB）实现插件拿到的 BlobStore。
// 去重、算摘要、落盘与改名都在存储里；stage() 给辅助程序和浏览器一个暂存文件的路径，commit 时读出来分块上传后删掉。
// 文字类内容（按 mime 认：text/*、JSON、XML、NDJSON）在 put 和暂存提交时过 SecretRedactor 的 blob 出口（10 第 4.4 节），存替换后的字节；
// 其余（图片等）原样存。带 copy 的（文件备份、文件副本、你给的附件）不论类型一个字节不改，边存边查，命中已保存的密钥只在
// 返回的 BlobRef 上标 containsSecret；本产品令牌不算。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { BlobStore, JournalStore, SecretRedactor } from '@product/contracts';
import type { BlobRef } from '@product/protocol';

/** 原始字节 512 KB，编成 base64 后也不到 1 MB。 */
const DEFAULT_CHUNK_BYTES = 512 * 1024;

export interface StoreBlobsOptions {
  /** 暂存文件放在这里（数据目录的 blobs/staging/ 或测试的临时目录）。 */
  stagingDir: string;
  chunkBytes?: number;
  /** blob 出口；返回 undefined 表示密钥库还没就绪，这时不收文字类内容。不给就不查。 */
  redactor?: () => SecretRedactor | undefined;
}

const LEFTOVER = /^(stage|put)-/;

const TEXT_TYPES = new Set(['application/json', 'application/xml', 'application/x-ndjson', 'application/jsonl']);

function isText(mime: string): boolean {
  const type = (mime.split(';')[0] ?? '').trim().toLowerCase();
  return type.startsWith('text/') || TEXT_TYPES.has(type) || type.endsWith('+json') || type.endsWith('+xml');
}

/** 按 UTF-8 解开、经 RedactStream 替换、再编回字节；密钥切在两块之间也认得出（10 第 4.4 节规则 4）。 */
async function* redacted(parts: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, redactor: SecretRedactor): AsyncGenerator<Uint8Array> {
  const decoder = new TextDecoder('utf-8');
  const encoder = new TextEncoder();
  const stream = redactor.stream('blob');
  for await (const part of parts) {
    const out = stream.push(decoder.decode(part, { stream: true }));
    if (out !== '') yield encoder.encode(out);
  }
  const rest = stream.push(decoder.decode()) + stream.flush();
  if (rest !== '') yield encoder.encode(rest);
}

/** 原样放出每一块，同时解成文字喂给 RedactStream 只看命中；读完后 found.stored 才有结果。 */
async function* scanned(parts: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, redactor: SecretRedactor, found: { stored: boolean }): AsyncGenerator<Uint8Array> {
  const decoder = new TextDecoder('utf-8');
  const stream = redactor.stream('blob');
  for await (const part of parts) {
    stream.push(decoder.decode(part, { stream: true }));
    yield part;
  }
  stream.push(decoder.decode());
  stream.flush();
  found.stored = stream.hits.some((hit) => hit.kind === 'stored');
}

export class StoreBlobs implements BlobStore {
  readonly #store: JournalStore;
  readonly #stagingDir: string;
  readonly #chunkBytes: number;
  readonly #redactor: (() => SecretRedactor | undefined) | undefined;

  constructor(store: JournalStore, opts: StoreBlobsOptions) {
    this.#store = store;
    this.#stagingDir = opts.stagingDir;
    this.#chunkBytes = opts.chunkBytes ?? DEFAULT_CHUNK_BYTES;
    this.#redactor = opts.redactor;
    if (!Number.isSafeInteger(this.#chunkBytes) || this.#chunkBytes < 1 || this.#chunkBytes > DEFAULT_CHUNK_BYTES) {
      throw new RangeError(`chunkBytes 要在 1 到 ${DEFAULT_CHUNK_BYTES} 之间，收到 ${this.#chunkBytes}`);
    }
  }

  /** opts.name 是显示用的文件名，原样记进 BlobRef.name、不清洗（01 第 6.4 节）。 */
  async put(data: Uint8Array | AsyncIterable<Uint8Array>, mime: string, opts?: { copy?: true; name?: string }): Promise<BlobRef> {
    const ref = await this.#put(data instanceof Uint8Array ? [data] : data, mime, opts?.copy === true);
    return opts?.name === undefined ? ref : { ...ref, name: opts.name };
  }

  async #put(parts: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, mime: string, copy: boolean): Promise<BlobRef> {
    if (this.#redactor === undefined || (!copy && !isText(mime))) return this.#upload(parts, mime);
    const redactor = this.#redactor();
    if (redactor === undefined) throw new Error('密钥检查还没就绪，不收文字类和按原样存的大块内容（01 第 6.4 节）');
    if (!copy) return this.#upload(redacted(parts, redactor), mime);
    const found = { stored: false };
    const ref = await this.#upload(scanned(parts, redactor, found), mime);
    return found.stored ? { ...ref, containsSecret: true } : ref;
  }

  async #upload(parts: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, mime: string): Promise<BlobRef> {
    const { uploadId } = await this.#store.blobBegin(mime);
    let pending = Buffer.alloc(0);
    for await (const part of parts) {
      pending = Buffer.concat([pending, part]);
      while (pending.length >= this.#chunkBytes) {
        await this.#store.blobChunk(uploadId, pending.subarray(0, this.#chunkBytes).toString('base64'));
        pending = pending.subarray(this.#chunkBytes);
      }
    }
    if (pending.length > 0) await this.#store.blobChunk(uploadId, pending.toString('base64'));
    return this.#store.blobCommit(uploadId);
  }

  /** 写了一半不要了就 discard：删掉暂存目录、不提交（01 第 6.4 节）。 */
  async stage(): Promise<{ path: string; commit(mime: string, opts?: { name?: string }): Promise<BlobRef>; discard(): Promise<void> }> {
    await fsp.mkdir(this.#stagingDir, { recursive: true });
    const dir = await fsp.mkdtemp(path.join(this.#stagingDir, 'stage-'));
    const file = path.join(dir, 'blob');
    const discard = (): Promise<void> => fsp.rm(dir, { recursive: true, force: true });
    return {
      path: file,
      commit: async (mime: string, opts?: { name?: string }) => {
        try {
          return await this.put(fs.createReadStream(file), mime, opts);
        } finally {
          await discard();
        }
      },
      discard,
    };
  }

  /** 库启动时调：上次崩溃留下的未提交暂存（stage-、put- 开头的目录）都删掉，此时没有进行中的上传。 */
  async clearLeftovers(): Promise<void> {
    const names = await fsp.readdir(this.#stagingDir).catch((error: unknown) => {
      // 预期失败：暂存目录还不存在（第一次启动），没有可清的。
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
      throw error;
    });
    for (const name of names.filter((n) => LEFTOVER.test(n))) await fsp.rm(path.join(this.#stagingDir, name), { recursive: true, force: true });
  }

  /** 按摘要读整份。存储没有整份读取时返回 undefined。blob.get 用。 */
  async readBlob(hash: string): Promise<Uint8Array | undefined> {
    const store = this.#store as JournalStore & { readBlobFile?(hash: string): Promise<Uint8Array | undefined> };
    return store.readBlobFile === undefined ? undefined : store.readBlobFile(hash);
  }

  async open(ref: BlobRef): Promise<AsyncIterable<Uint8Array> | { purged: true }> {
    const first = await this.#store.blobRead(ref, 0, Math.min(this.#chunkBytes, ref.size));
    if (typeof first !== 'string') return first;
    const store = this.#store;
    const chunkBytes = this.#chunkBytes;
    return (async function* chunks(): AsyncGenerator<Uint8Array> {
      let offset = 0;
      let text: string | { purged: true } = first;
      while (typeof text === 'string') {
        const bytes = Buffer.from(text, 'base64');
        if (bytes.length > 0) yield new Uint8Array(bytes);
        offset += bytes.length;
        if (bytes.length === 0 || offset >= ref.size) return;
        text = await store.blobRead(ref, offset, Math.min(chunkBytes, ref.size - offset));
      }
      throw new Error(`大块内容 ${ref.hash.slice(0, 12)} 读到一半被清理了`);
    })();
  }
}
