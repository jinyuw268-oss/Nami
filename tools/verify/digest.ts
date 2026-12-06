// verify Summary (11 section 1.3): Yes."git"Tracked and unregarded new files"SHA-256 And then, sort it out again.
// Exclude out/and tools/experiments/(12 D-05... a summary of the documents contained in the report, check:commit Use it to check the documents that are being submitted.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { listGitFiles, underAny } from '../check/lib/files.js';

export interface Digest { value: string; files: Record<string, string> }

// check:commit And when the reconciliation is made, you have to know which paths are not in the summary, so you're going to export them.
export const DIGEST_EXCLUDED: readonly string[] = ['out/', 'tools/experiments/'];

export function computeDigest(root: string): Digest {
  const files: Record<string, string> = {};
  const combined = createHash('sha256');
  for (const file of listGitFiles(root).filter((f) => !underAny(f, DIGEST_EXCLUDED))) {
    const hash = createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
    files[file] = hash;
    combined.update(`${file}\0${hash}\n`);
  }
  return { value: combined.digest('hex'), files };
}
