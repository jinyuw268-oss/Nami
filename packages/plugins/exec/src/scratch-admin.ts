// 草稿区的查看与清空（06 第 4.2 节）：tmp/、cache/ 和附件目录 attachments/ 都算进去。
// 有进行中的委派时由本机接口回 409，这里只做删除和写 sandbox.scratch_cleared。
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Journal, ScratchAdmin } from '@product/contracts';
import type { ActorRef, AgentId } from '@product/protocol';
import { scratchLayout } from './scratch.js';

function isEnoent(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

async function usage(dir: string): Promise<{ bytes: number; files: number }> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    // 预期失败：这一层目录还没有，大小记 0
    if (isEnoent(error)) return { bytes: 0, files: 0 };
    throw error;
  }
  let bytes = 0;
  let files = 0;
  for (const name of names) {
    const info = await stat(join(dir, name));
    if (info.isDirectory()) {
      const inner = await usage(join(dir, name));
      bytes += inner.bytes;
      files += inner.files;
    } else if (info.isFile()) {
      bytes += info.size;
      files += 1;
    }
  }
  return { bytes, files };
}

export class LocalScratchAdmin implements ScratchAdmin {
  readonly #tempRoot: string;
  readonly #journal: Pick<Journal, 'append'>;

  constructor(tempRoot: string, journal: Pick<Journal, 'append'>) {
    this.#tempRoot = tempRoot;
    this.#journal = journal;
  }

  async status(agentId: AgentId): Promise<{ bytes: number; files: number }> {
    const layout = scratchLayout(this.#tempRoot, agentId);
    const parts = await Promise.all([usage(layout.tmp), usage(layout.cache), usage(join(layout.root, 'attachments'))]);
    return parts.reduce((sum, part) => ({ bytes: sum.bytes + part.bytes, files: sum.files + part.files }), { bytes: 0, files: 0 });
  }

  async clear(agentId: AgentId, actor: ActorRef): Promise<{ bytes: number }> {
    const layout = scratchLayout(this.#tempRoot, agentId);
    const before = await this.status(agentId);
    await rm(layout.tmp, { recursive: true, force: true });
    await rm(layout.cache, { recursive: true, force: true });
    await rm(join(layout.root, 'attachments'), { recursive: true, force: true });
    await this.#journal.append([{
      type: 'sandbox.scratch_cleared', provenance: 'observed', actor, scope: {}, data: { agentId, bytes: before.bytes },
    }]);
    return { bytes: before.bytes };
  }
}
