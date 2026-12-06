// I-18 大块内容引用有效（01 第 10、6.4 节）：事件的 blobs 字段列出全部引用，每个引用写入时存在，之后只会因 blob.purged 消失。
// 核三件事：
// ① data 里出现的 BlobRef（含 ModelText.fullRef）都要列进同一条事件的 blobs；
// ② 同一个摘要在各处引用的 size 一致（摘要相同则内容相同）；
// ③ 大块内容文件（<来源>/blobs/sha256/ab/cd/<摘要>，01 第 6.4 节）：数据目录来源里每个摘要的文件要在，不在的必须是最后一次引用之后有 blob.purged；
//    在的，文件大小要等于引用的 size。导出目录默认不带截图、文件备份等大块内容（01 第 9.3 节，SR-70），所以导出里文件不在不报，在的才核大小。
// 每个摘要只报一处；数据目录核的是“现在在不在”，写入那一刻在不在靠写入时的检查（6.4 “写入时检查引用的文件都存在”），离线查不到。
// 清理后又被引用（同样的内容重新存了一份）算新的引用：它之后若文件不在又没有新的 blob.purged，报在清理后的第一次引用上。
import fs from 'node:fs';
import path from 'node:path';
import { blobRef, isPlainObject, type BlobRef, type EventEnvelope } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';

interface Seen { size: number; refs: number[]; purges: number[]; flagged: boolean }

function blobFile(root: string, hash: string): string {
  return path.join(root, 'blobs', 'sha256', hash.slice(0, 2), hash.slice(2, 4), hash);
}

/** data 里所有长得像 BlobRef 的对象（有合格的 hash、size、mime）。 */
function embeddedRefs(value: unknown, found: BlobRef[] = []): BlobRef[] {
  if (Array.isArray(value)) {
    for (const item of value) embeddedRefs(item, found);
  } else if (isPlainObject(value)) {
    const checked = blobRef.check(value);
    if (checked.ok) found.push(checked.value);
    else for (const item of Object.values(value)) embeddedRefs(item, found);
  }
  return found;
}

function purgedHash(event: EventEnvelope): string | undefined {
  return event.type === 'blob.purged' && isPlainObject(event.data) && typeof event.data['hash'] === 'string' ? event.data['hash'] : undefined;
}

export const invariant: InvariantCheck = {
  id: 'I-18',
  check(record) {
    const violations: Violation[] = [];
    const seen = new Map<string, Seen>();
    let checked = 0;
    for (const event of record.events) {
      const listed = event.blobs ?? [];
      for (const ref of listed) {
        checked += 1;
        const known = seen.get(ref.hash);
        if (known === undefined) seen.set(ref.hash, { size: ref.size, refs: [event.seq], purges: [], flagged: false });
        else {
          known.refs.push(event.seq);
          if (known.size !== ref.size && !known.flagged) {
            known.flagged = true;
            violations.push({ seq: event.seq, message: `大块内容 ${ref.hash.slice(0, 8)} 引用的 size ${ref.size} 与第 ${known.refs[0] ?? 0} 条的 ${known.size} 不一致`, basis: known.refs.slice(0, 1) });
          }
        }
      }
      const listedHashes = new Set(listed.map((ref) => ref.hash));
      for (const ref of embeddedRefs(event.data)) {
        if (listedHashes.has(ref.hash)) continue;
        listedHashes.add(ref.hash);
        violations.push({ seq: event.seq, message: `data 引用了大块内容 ${ref.hash.slice(0, 8)}，blobs 里没列`, basis: [] });
      }
      const purged = purgedHash(event);
      if (purged !== undefined) seen.get(purged)?.purges.push(event.seq);
    }
    const fromExport = record.source.kind === 'export';
    if (fromExport && !fs.existsSync(path.join(record.source.path, 'blobs'))) return { checked, violations };
    for (const [hash, info] of seen) {
      if (info.flagged) continue;
      const file = blobFile(record.source.path, hash);
      const first = info.refs[0] ?? 0;
      if (fs.existsSync(file)) {
        const size = fs.statSync(file).size;
        if (size !== info.size) violations.push({ seq: first, message: `大块内容 ${hash.slice(0, 8)} 的文件有 ${size} 字节，引用的 size 是 ${info.size}`, basis: [] });
        continue;
      }
      if (fromExport) continue;
      const lastPurge = info.purges.at(-1);
      if (lastPurge !== undefined && lastPurge > (info.refs.at(-1) ?? 0)) continue;
      const dangling = info.refs.find((seq) => lastPurge === undefined || seq > lastPurge) ?? first;
      violations.push({ seq: dangling, message: `大块内容 ${hash.slice(0, 8)} 的文件不在，也没有 blob.purged 说明它被清理了`, basis: info.purges });
    }
    return { checked, violations };
  },
};
