// 界面构建是不是新的：build:ui 每次打完，把打进包里的源文件（esbuild 元数据的 inputs）连同构建脚本、锁文件的内容摘要记在 out/ui-build.json
// verify 跑测试之前、accept 跑界面用例之前对一遍：记下的产物都在、记下的文件内容都没变才算新的，否则先 build:ui。
// 按内容比，不按修改时间：合并、切分支会改时间而内容不变，也会改内容而时间看不出先后。只读文件、不打包，没变时只是把这些文件算一遍摘要。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isRecord, parseJsonObject } from '../check/lib/json.js';

export const UI_BUILD_STAMP = 'out/ui-build.json';
/** 不在 esbuild 的 inputs 里、改了也会让产物不同的文件。 */
const ALSO_INPUTS = ['tools/build-ui.ts', 'package-lock.json'];

export interface UiBuildOutput { readonly outDir: string; readonly js: string; readonly css: string; readonly inputs: readonly string[] }
export type UiBuildState = { readonly fresh: true } | { readonly fresh: false; readonly reason: string };

function fileDigest(root: string, rel: string): string | undefined {
  const file = path.join(root, rel);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return undefined;
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** outDir、inputs 都相对 root；inputs 里不是文件的（esbuild 的虚拟模块）不记。 */
export function writeUiBuildStamp(root: string, build: UiBuildOutput): void {
  const files: Record<string, string> = {};
  for (const rel of [...new Set([...build.inputs, ...ALSO_INPUTS])].sort()) {
    const digest = fileDigest(root, rel);
    if (digest !== undefined) files[rel] = digest;
  }
  const stamp = { outDir: build.outDir, outputs: ['index.html', `assets/${build.js}`, `assets/${build.css}`], files };
  fs.mkdirSync(path.join(root, path.dirname(UI_BUILD_STAMP)), { recursive: true });
  fs.writeFileSync(path.join(root, UI_BUILD_STAMP), `${JSON.stringify(stamp, null, 2)}\n`);
}

export function uiBuildState(root: string): UiBuildState {
  const stale = (reason: string): UiBuildState => ({ fresh: false, reason });
  const stampFile = path.join(root, UI_BUILD_STAMP);
  if (!fs.existsSync(stampFile)) return stale(`没有构建记录 ${UI_BUILD_STAMP}`);
  const parsed = parseJsonObject(UI_BUILD_STAMP, fs.readFileSync(stampFile, 'utf8'));
  if (!parsed.ok) return stale(`构建记录读不了：${parsed.message}`);
  const { outDir, outputs, files } = parsed.doc.value;
  if (typeof outDir !== 'string' || !Array.isArray(outputs) || !outputs.every((one) => typeof one === 'string') || !isRecord(files)) return stale('构建记录的格式不对');
  for (const output of outputs) {
    if (!fs.existsSync(path.join(root, outDir, String(output)))) return stale(`产物 ${outDir}/${String(output)} 不在了`);
  }
  for (const rel of Object.keys(files).sort()) {
    const now = fileDigest(root, rel);
    if (now === undefined) return stale(`${rel} 不在了`);
    if (now !== files[rel]) return stale(`${rel} 变了`);
  }
  return { fresh: true };
}
