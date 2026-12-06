// The interface is not new: build:ui Every time you finish, you put the source file in the bag.esbuild Metadata inputs) and build scripts, lock the file in summary out/ui-build.json
// verify Before running the test, accept The interface was used before the example: the products were in the records, the documents were not changed before they were new.build:ui.
// By content, not by change: merging, cuttings change time, and the content changes time, and the time changes time, and the time does not see order. Read only, not wrap up, and keep them in summary.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isRecord, parseJsonObject } from '../check/lib/json.js';

export const UI_BUILD_STAMP = 'out/ui-build.json';
/** No, I'm not.esbuild It's...inputs Ree, changing it would also make different files.*/
const ALSO_INPUTS = ['tools/build-ui.ts', 'package-lock.json'];

export interface UiBuildOutput { readonly outDir: string; readonly js: string; readonly css: string; readonly inputs: readonly string[] }
export type UiBuildState = { readonly fresh: true } | { readonly fresh: false; readonly reason: string };

function fileDigest(root: string, rel: string): string | undefined {
  const file = path.join(root, rel);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return undefined;
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/** outDir, inputs Both relative root; inputs Lee is not a file.esbuild I don't remember.*/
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
