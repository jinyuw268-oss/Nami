// Large document layer (01 Section 6.1, 6.4): write first staging/♪ I'm gonna write it down ♪sha256 Change your name after you drop the plate.sha256/ab/cd/(a) Summary;
// The same content is already missing the temporary file, automatically weighting it.SecretRedactor♪ Quote check, orphan cleanup,
// Clean up with a conservation policy (Presentation)blob.purged They're all on the top floor of it.
import { createHash, type Hash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { BlobRef } from '@product/protocol';

const SHA256_HEX = /^[0-9a-f]{64}$/;

export interface StagedBlob { path: string; commit(mime: string, opts?: { name?: string }): Promise<BlobRef> }

export class BlobFiles {
  readonly root: string;

  constructor(root: string) {
    this.root = root;
    fs.mkdirSync(path.join(root, 'staging'), { recursive: true });
  }

  pathOf(hash: string): string {
    if (!SHA256_HEX.test(hash)) throw new Error(`大块内容的摘要要是 64 位小写十六进制，收到 ${hash.slice(0, 80)}`);
    return path.join(this.root, 'sha256', hash.slice(0, 2), hash.slice(2, 4), hash);
  }

  has(hash: string): boolean {
    return SHA256_HEX.test(hash) && fs.existsSync(this.pathOf(hash));
  }

  /** No. It's just...undefined; "cleaned with preservation strategy" by presses in the previous layer blob.purged Judge.*/
  open(hash: string): AsyncIterable<Uint8Array> | undefined {
    return this.has(hash) ? fs.createReadStream(this.pathOf(hash)) : undefined;
  }

  async put(data: Uint8Array | AsyncIterable<Uint8Array>, mime: string, opts?: { name?: string }): Promise<BlobRef> {
    const dir = await fsp.mkdtemp(path.join(this.root, 'staging', 'put-'));
    try {
      const file = path.join(dir, 'data');
      const hash = createHash('sha256');
      let size = 0;
      const handle = await fsp.open(file, 'wx');
      try {
        for await (const chunk of data instanceof Uint8Array ? [data] : data) {
          hash.update(chunk);
          size += chunk.length;
          for (let offset = 0; offset < chunk.length;) offset += (await handle.write(chunk, offset)).bytesWritten;
        }
        await handle.sync();
      } finally {
        await handle.close();
      }
      return await this.settle(file, hash, size, mime, opts?.name);
    } finally {
      await fsp.rm(dir, { recursive: true, force: true });
    }
  }

  /** (a) A secondary program, the path directly written by the browser (the screenshot is not transmitted between processes); commit Time to summarize, drop the disc, move in.*/
  async stage(): Promise<StagedBlob> {
    const dir = await fsp.mkdtemp(path.join(this.root, 'staging', 'stage-'));
    const file = path.join(dir, 'data');
    return {
      path: file,
      commit: async (mime, opts) => {
        try {
          const hash = createHash('sha256');
          for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
          const handle = await fsp.open(file, 'r');
          try {
            await handle.sync();
          } finally {
            await handle.close();
          }
          return await this.settle(file, hash, (await fsp.stat(file)).size, mime, opts?.name);
        } finally {
          await fsp.rm(dir, { recursive: true, force: true });
        }
      },
    };
  }

  private async settle(file: string, hash: Hash, size: number, mime: string, name: string | undefined): Promise<BlobRef> {
    const digest = hash.digest('hex');
    const target = this.pathOf(digest);
    if (!fs.existsSync(target)) {
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.rename(file, target);
    }
    return name === undefined ? { hash: digest, size, mime } : { hash: digest, size, mime, name };
  }
}
