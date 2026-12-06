// verify 的摘要（11 第 1.3 节）：对“git 跟踪的和没被忽略的新文件”逐个取内容的 SHA-256，再按路径排序合起来取一次。
// 排除 out/ 与 tools/experiments/（12 D-05）。报告里存逐文件的摘要，check:commit 用它核对要提交的就是验证过的文件。
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { listGitFiles, underAny } from '../check/lib/files.js';

export interface Digest { value: string; files: Record<string, string> }

// check:commit 对账时也要知道哪些路径不在摘要范围内，所以导出。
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
