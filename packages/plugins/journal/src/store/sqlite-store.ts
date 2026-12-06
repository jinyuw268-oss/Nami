// Internal record storage (Sections 6.1 to 6.4, 6.7): JournalStore It's in the data directory.journal/journal-000001.db and blobs/Go, go, go, go!
// Only, read the numbered events: appendSealed Check first in envelope format, then check the serial number immediately after the end, on the Hash link (verifyChain (i) a single transaction;
// Numbering, stamping, catalog verification, writing teams on one side of writing (B2).
// TODO (P1-10-1): Sub-section rotation (Section 6.6) is held to stage 9 and only the first sub-paragraph is now available.
// Large Thread Files are not cleared ({{f})purged: true}) "Whether to clean up with a preservation strategy" by pressing the previous layer blob.purged Judge.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { JournalStore } from '@product/contracts';
import { eventEnvelope, type BlobRef, type EventEnvelope, type Seq } from '@product/protocol';
import { BlobFiles, type StagedBlob } from '../blobs/files.js';
import { verifyChain } from '../chain.js';
import { FactsFile } from '../sqlite/facts.js';
import { fromRow, toRow } from '../sqlite/row.js';

const FIRST_SEGMENT = 'journal-000001.db';
const MAX_CHUNK_BYTES = 1024 * 1024;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

interface Upload { staged: StagedBlob; mime: string }

function issuesOf(checked: { ok: false; issues: readonly { path: string; message: string }[] }): string {
  return checked.issues.map((issue) => `${issue.path}：${issue.message}`).join('；');
}

export class SqliteJournalStore implements JournalStore {
  readonly #facts: FactsFile;
  readonly #blobs: BlobFiles;
  readonly #uploads = new Map<string, Upload>();
  #nextUpload = 1;

  private constructor(facts: FactsFile, blobs: BlobFiles) {
    this.#facts = facts;
    this.#blobs = blobs;
  }

  /** Open records in data directories; build on first time journal/and blobs/. */
  static open(dataDir: string): SqliteJournalStore {
    fs.mkdirSync(path.join(dataDir, 'journal'), { recursive: true });
    const facts = FactsFile.create(path.join(dataDir, 'journal', FIRST_SEGMENT), { firstSeq: 1 });
    return new SqliteJournalStore(facts, new BlobFiles(path.join(dataDir, 'blobs')));
  }

  #tail(): { seq: Seq; hash: string } {
    const tail = this.#facts.tail();
    return { seq: tail.seq, hash: tail.hash ?? '' };
  }

  async appendSealed(events: EventEnvelope[]): Promise<{ seq: Seq; hash: string }> {
    for (const event of events) {
      const checked = eventEnvelope.check(event);
      if (!checked.ok) throw new Error(`appendSealed 整批拒绝：第 ${String(event.seq)} 条不合信封格式（${issuesOf(checked)}）`);
    }
    const chain = verifyChain(events, this.#tail());
    if (!chain.ok) throw new Error(`appendSealed 整批拒绝：第 ${chain.seq} 条${chain.reason}`);
    if (events.length === 0) return chain.tail;
    const inserted = this.#facts.insert(events.map(toRow));
    if (!inserted.ok) throw new Error(`appendSealed 写入失败（${inserted.code ?? '无代码'}）：${inserted.message}`);
    return chain.tail;
  }

  async readRange(q: { afterSeq: Seq; untilSeq?: Seq; limit: number }): Promise<EventEnvelope[]> {
    if (!Number.isSafeInteger(q.limit) || q.limit < 1) throw new RangeError(`readRange 的 limit 要是正整数，收到 ${q.limit}`);
    return this.#facts.read(q).map((row) => {
      const event = fromRow(row);
      if (!event.ok) throw new Error(`事实库第 ${String(row['seq'])} 条还原不成信封：${issuesOf(event)}`);
      return event.value;
    });
  }

  async tail(): Promise<{ seq: Seq; hash: string }> {
    return this.#tail();
  }

  async blobBegin(mime: string): Promise<{ uploadId: string }> {
    const uploadId = `upload-${this.#nextUpload}`;
    this.#nextUpload += 1;
    this.#uploads.set(uploadId, { staged: await this.#blobs.stage(), mime });
    return { uploadId };
  }

  #upload(uploadId: string): Upload {
    const upload = this.#uploads.get(uploadId);
    if (upload === undefined) throw new Error(`没有这个上传：${uploadId.slice(0, 80)}（没开始或已提交）`);
    return upload;
  }

  async blobChunk(uploadId: string, chunk: string): Promise<void> {
    const upload = this.#upload(uploadId);
    if (!BASE64.test(chunk)) throw new Error('块不是合格的 base64');
    const bytes = Buffer.from(chunk, 'base64');
    if (bytes.length > MAX_CHUNK_BYTES) throw new RangeError(`每块不超过 1 MB，收到 ${bytes.length} 字节`);
    await fsp.appendFile(upload.staged.path, bytes);
  }

  async blobCommit(uploadId: string): Promise<BlobRef> {
    const upload = this.#upload(uploadId);
    this.#uploads.delete(uploadId);
    if (!fs.existsSync(upload.staged.path)) await fsp.writeFile(upload.staged.path, new Uint8Array());
    return upload.staged.commit(upload.mime);
  }

  /** Read the whole bytes by summary.undefined...of the interface blob.get Yes, no change.JournalStore The segment interface.*/
  async readBlobFile(hash: string): Promise<Uint8Array | undefined> {
    const stream = this.#blobs.open(hash);
    if (stream === undefined) return undefined;
    const parts: Uint8Array[] = [];
    for await (const chunk of stream) parts.push(chunk instanceof Uint8Array ? chunk : Buffer.from(chunk));
    return Buffer.concat(parts);
  }

  async blobRead(ref: BlobRef, offset: number, length: number): Promise<string | { purged: true }> {
    if (!this.#blobs.has(ref.hash)) return { purged: true };
    const file = this.#blobs.pathOf(ref.hash);
    const size = (await fsp.stat(file)).size;
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset + length > size) {
      throw new RangeError(`读取范围超出大块内容：偏移 ${offset}、长度 ${length}，内容共 ${size} 字节`);
    }
    if (length > MAX_CHUNK_BYTES) throw new RangeError(`每次最多读 1 MB，要了 ${length} 字节`);
    const handle = await fsp.open(file, 'r');
    try {
      const buffer = Buffer.alloc(length);
      let read = 0;
      while (read < length) {
        const { bytesRead } = await handle.read(buffer, read, length - read, offset + read);
        if (bytesRead === 0) break;
        read += bytesRead;
      }
      return buffer.subarray(0, read).toString('base64');
    } finally {
      await handle.close();
    }
  }

  close(): void {
    this.#facts.close();
  }
}
