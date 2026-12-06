// check:release (b) Two sets of checks (11 sections 3.3; CR-14, SR-82: Key scan, test double and test entrance. Separated to get release.ts Just the rules.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import type { BundleConfig } from '../../package/config.js';
import { scanText } from '../secrets.js';
import { isBinary, lineColAt } from './files.js';
import { parseJsonObject, readJsonFile } from './json.js';
import type { RawFinding } from './report.js';

export const SECRETS = 'CR-14';
export const TEST_ONLY = 'SR-82';
const TEST_ONLY_PREFIX = ['@@test-only', ''].join('@@/');
const TEST_ONLY_LIST = 'tools/check/test-only.json';
const MAX_SCAN_BYTES = 64 * 1024 * 1024;
const CHUNK = 32 * 1024 * 1024;

export const finding = (rule: string, file: string, message: string, hint: string, position: { line: number; col: number } = { line: 1, col: 1 }): RawFinding => ({ rule, file, ...position, message, hint });

export interface Tree { files: string[]; dirs: string[] }

// List all files and directories in the package (relative)app, sign link skips)
export function walk(app: string): Tree {
  const tree: Tree = { files: [], dirs: [] };
  const visit = (rel: string): void => {
    for (const entry of fs.readdirSync(path.join(app, rel), { withFileTypes: true })) {
      const child = rel === '' ? entry.name : `${rel}/${entry.name}`;
      // Symbolic Link (in frame)Versions/Current No, no, no. It points to something that was listed once in the bag on the right path.
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        tree.dirs.push(child);
        visit(child);
      } else tree.files.push(child);
    }
  };
  visit('');
  return tree;
}

function secretFileKind(file: string): string | undefined {
  const base = path.posix.basename(file).toLowerCase();
  if (base === '.env' || base.startsWith('.env.')) return '.env 文件';
  if (/\.(?:pem|p12|key)$/.test(base) || base.startsWith('id_rsa') || base.startsWith('id_ed25519')) return '私钥文件';
  return undefined;
}

function fileContains(file: string, needle: string): boolean {
  const size = fs.statSync(file).size;
  const bytes = Buffer.from(needle);
  if (size <= MAX_SCAN_BYTES) return fs.readFileSync(file).includes(bytes);
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(CHUNK + bytes.length);
    for (let at = 0; at < size; at += CHUNK) {
      const read = fs.readSync(fd, buffer, 0, buffer.length, at);
      if (buffer.subarray(0, read).includes(bytes)) return true;
    }
    return false;
  } finally {
    fs.closeSync(fd);
  }
}

export function scanSecrets(app: string, tree: Tree, config: BundleConfig): RawFinding[] {
  const out: RawFinding[] = [];
  for (const file of tree.files) {
    const kind = secretFileKind(file);
    if (kind !== undefined) out.push(finding(SECRETS, file, `包里有${kind}`, '它不该进安装包；从暂存目录或拷贝配置里去掉，并检查它是怎么进来的。真的密钥不要复述内容，请用户处理'));
  }
  // Electron Framework and accompanying Node It's a third-party binary, which is a wordy, not a sweep; it's what we put in it.
  const nodeDir = config.layout.node.split('/').slice(0, 3).join('/');
  const scanned = tree.files.filter((file) => (file.startsWith('Contents/Resources/') && !file.startsWith(`${nodeDir}/`)) || file.startsWith('Contents/Helpers/') || file === 'Contents/Info.plist');
  for (const file of scanned) {
    const full = path.join(app, file);
    if (fs.statSync(full).size > MAX_SCAN_BYTES) continue;
    const bytes = fs.readFileSync(full);
    if (isBinary(file, bytes)) continue;
    const text = bytes.toString('utf8');
    for (const hit of scanText(text, true)) {
      out.push(finding(SECRETS, file, `包里的文件有像密钥的内容：${hit.kind}`, '去掉它；真的密钥不要复述内容，只报告文件和行号，请用户处理', lineColAt(text, hit.index)));
    }
  }
  return out;
}

function metafileInputs(dir: string): { ok: true; inputs: string[] } | { ok: false; reason: string } {
  if (!fs.existsSync(dir)) return { ok: false, reason: `输入清单目录 ${dir} 不在` };
  const files = fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  if (files.length === 0) return { ok: false, reason: `输入清单目录 ${dir} 里没有 .json 文件` };
  const inputs = new Set<string>();
  for (const name of files) {
    const parsed = parseJsonObject(name, fs.readFileSync(path.join(dir, name), 'utf8'));
    if (!parsed.ok) return { ok: false, reason: `输入清单 ${name} 读不了：${parsed.message}` };
    const listed = parsed.doc.value['inputs'];
    if (typeof listed === 'object' && listed !== null) for (const key of Object.keys(listed)) inputs.add(key);
  }
  return { ok: true, inputs: [...inputs].sort() };
}

// The font amount of the prefix in the top level call: the module is registered as being test specific as soon as it is loaded (11 Section 3.3, SR-82).
function hasTopLevelMarker(text: string): boolean {
  const source = ts.createSourceFile('marker.ts', text, ts.ScriptTarget.Latest, true);
  return source.statements.some(
    (statement) =>
      ts.isExpressionStatement(statement) &&
      ts.isCallExpression(statement.expression) &&
      statement.expression.arguments.some((argument) => ts.isStringLiteralLike(argument) && argument.text.startsWith(TEST_ONLY_PREFIX)),
  );
}

function testOnlyList(root: string): { ok: true; files: string[] } | { ok: false; reason: string } {
  const file = path.join(root, TEST_ONLY_LIST);
  if (!fs.existsSync(file)) return { ok: true, files: [] };
  try {
    const listed = readJsonFile(root, TEST_ONLY_LIST).value['files'];
    return Array.isArray(listed) && listed.every((item) => typeof item === 'string') ? { ok: true, files: listed.map(String) } : { ok: false, reason: `${TEST_ONLY_LIST} 的 files 要是字符串数组` };
  } catch (error) {
    // Expected failure: list is not legal JSON It's a problem.
    return { ok: false, reason: `${TEST_ONLY_LIST} 读不了：${error instanceof Error ? error.message : String(error)}` };
  }
}

export interface TestOnlyOptions { root: string; metafiles: string | undefined }

export function checkTestOnly(options: TestOnlyOptions, app: string, tree: Tree): { findings: RawFinding[]; entries: number } {
  const out: RawFinding[] = [];
  if (options.metafiles === undefined) out.push(finding(TEST_ONLY, 'build-info.json', '没有输入清单（esbuild 的 metafile），查不了包里有没有测试替身', '用 npm run package 出包，或用 --metafiles 指定清单目录'));
  else {
    const listed = metafileInputs(options.metafiles);
    if (!listed.ok) out.push(finding(TEST_ONLY, 'build-info.json', `没有可用的输入清单：${listed.reason}`, '用 npm run package 重新出包'));
    else {
      for (const input of listed.inputs) {
        if (input.startsWith('packages/testkit/') || input.startsWith('tools/')) out.push(finding(TEST_ONLY, input, `esbuild 的输入里有 ${input}：测试替身与工具脚本不能进安装包`, '检查是哪个入口引了它（产品包不能引 testkit 与 tools，CR-04），去掉那条导入'));
      }
    }
  }
  for (const file of tree.files) {
    if (fileContains(path.join(app, file), TEST_ONLY_PREFIX)) out.push(finding(TEST_ONLY, file, `包里的文件带测试专用前缀 ${TEST_ONLY_PREFIX}`, '带这个前缀的是测试专用的入口，不能进安装包；检查它是怎么被打进来的'));
  }
  const list = testOnlyList(options.root);
  if (!list.ok) return { findings: [...out, finding(TEST_ONLY, TEST_ONLY_LIST, list.reason, '改成 { "files": ["相对仓库根的源文件", …] }')], entries: 0 };
  for (const file of list.files) {
    const full = path.join(options.root, file);
    if (!fs.existsSync(full)) out.push(finding(TEST_ONLY, file, `${TEST_ONLY_LIST} 列了这个文件，但它不在`, '文件改名或删除后同步改清单'));
    else if (!hasTopLevelMarker(fs.readFileSync(full, 'utf8'))) out.push(finding(TEST_ONLY, file, `${TEST_ONLY_LIST} 列了这个文件，但它没有顶层调用里带 ${TEST_ONLY_PREFIX} 前缀的字面量`, '在模块顶层写一个调用，参数是以该前缀开头的字符串，这样第二道查法才认得它'));
  }
  return { findings: out, entries: list.files.length };
}
