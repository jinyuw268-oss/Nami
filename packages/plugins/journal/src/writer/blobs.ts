// Large (01 Section 6.4, 6.7): Yes JournalStore. The segment interface (the block is)base64, not exceeding 1 each MB) To achieve the plugins that you get BlobStore.
// Re-engineering, calculation of summaries, landings and renames are stored; stage () A path to a pending file for the secondary program and browser, commit Read it and then upload it and delete it.
// Text-type content (by mime Recognize: text/*, JSON, XML, NDJSON Here put and pending submission SecretRedactor It's...blob (a) Exports (10 Section 4.4), bytes after replacement;
// The rest (photograms, etc.) is in the original form.copy (document backup, copy of file, attachment to you) The key saved in the hit is only stored in the file, regardless of the type, bytes, by the means of a search.
// Returned BlobRef Superscript containsSecret- It's not a token.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { BlobStore, JournalStore, SecretRedactor } from '@product/contracts';
import type { BlobRef } from '@product/protocol';

/** Original bytes 512 KB Make it up.base64 Not after.MB. */
const DEFAULT_CHUNK_BYTES = 512 * 1024;

export interface StoreBlobsOptions {
  /** Put the temporary file here (data directory)blobs/staging/or test)*/
  stagingDir: string;
  chunkBytes?: number;
  /** blob Exports; return undefined Means the key library is not ready, so there's no text. No check.*/
  redactor?: () => SecretRedactor | undefined;
}

const LEFTOVER = /^(stage|put)-/;

const TEXT_TYPES = new Set(['application/json', 'application/xml', 'application/x-ndjson', 'application/jsonl']);

function isText(mime: string): boolean {
  const type = (mime.split(';')[0] ?? '').trim().toLowerCase();
  return type.startsWith('text/') || TEXT_TYPES.has(type) || type.endsWith('+json') || type.endsWith('+xml');
}

/** Press UTF-8 Untie it, bye.RedactStream Replace, recodify bytes; key cut between two pieces is also recognized (10 Section 4.4 rule 4).*/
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

/** Put every piece out as it is and then feed it to the text.RedactStream Just for hits; after reading found.stored It's not gonna work.*/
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

  /** opts.name is the filename used to display it, recorded as it is.BlobRef.name, No Purge (01 Section 6.4)*/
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

  /** I'm not gonna do half of it.discard: delete the temporary directory and not submit it (Section 6.4 of 01).*/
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

  /** Library startup tune: Unsubmitted temporary memory left by the previous crash (stage-, put-The initial directory is deleted, and there is no ongoing upload.*/
  async clearLeftovers(): Promise<void> {
    const names = await fsp.readdir(this.#stagingDir).catch((error: unknown) => {
      // Expected failure: not yet available (first start) in the temporary catalogue, no clear.
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
      throw error;
    });
    for (const name of names.filter((n) => LEFTOVER.test(n))) await fsp.rm(path.join(this.#stagingDir, name), { recursive: true, force: true });
  }

  /** Read the whole by abstract. Revert when the whole is not stored.undefined.blob.get- Yes.*/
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
