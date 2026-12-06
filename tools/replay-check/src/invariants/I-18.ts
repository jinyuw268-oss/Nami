// I-18 Large-section reference valid (01 §10,6.4): events blobs Field lists all references, each reference exists when writing, and only then because blob.purged Disappear.
// Three things:
// ① data It's coming in.BlobRef (Incl.ModelText.fullRef I want to add the same event.blobs;
// 2 The same summary is quoted from all over the country size (a) Consistency (the same summary is the same);
// 3 Large content document(s) (<source>/blobs/sha256/ab/cd/< Summary >, 01 Section 6.4: Each summary in the data catalogue source must be available after the last reference blob.purged;
//    Yes, the file size is the same as the quoted file.size... export the directory with no cross-references, large pieces of content such as backup files (01 Section 9.3, SR-70 So the output file is not unreported, it's only nuclear size.
// Each summary is reported in one place; the data catalogue is "is not in" and the entry of the time of writing is not checked (6.4 "Examination of the files cited" exists), offline.
// Cleaning up and being quoted (repossessed) is new: it is then unnew if the document is not available blob.purged It's in the first quote after the cleanup.
import fs from 'node:fs';
import path from 'node:path';
import { blobRef, isPlainObject, type BlobRef, type EventEnvelope } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { Violation } from '../../verify-report.js';

interface Seen { size: number; refs: number[]; purges: number[]; flagged: boolean }

function blobFile(root: string, hash: string): string {
  return path.join(root, 'blobs', 'sha256', hash.slice(0, 2), hash.slice(2, 4), hash);
}

/** data All the looks in it.BlobRef Target (with qualified)hash, size, mime). */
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
