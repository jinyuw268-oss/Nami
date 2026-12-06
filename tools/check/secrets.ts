// check:secrets（11 第 3.2 节；CR-13、CR-14；E-10）：像密钥的字符串和不该进仓库的密钥文件。问题只报位置和类别，不复述内容。
// 查三处：① 仓库里的文本文件（与别的检查同样排除 tools/experiments/ 和各检查的样例）；② 构建产物：要进安装包的包的 dist/，
// 不含测试，testkit 与 tools 不进安装包所以不查（打包流水线做好后再加安装包目录）；③ --artifacts 指定的目录（测试产生的日志、
// 记录，给 I-17 与验收用），不给就不读 out/。模式读 protocol 的 SECRET_PATTERNS；fakeSecret() 的假密钥在 ① 里不算，在 ②③ 里算。
// 关键字后的长串赋值沿用阶段 0 最小版提交钩子的规则，不另创。
import fs from 'node:fs';
import path from 'node:path';
import { SECRET_PATTERNS, type SecretPattern } from '@product/protocol';
import { isBinary, lineColAt } from './lib/files.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';
import { listWorkspaces } from './lib/workspace.js';

const IN_REPO = 'CR-14';
const IN_OUTPUT = 'CR-13';
const FAKE_PREFIX = 'FAKE-';
const NOT_PACKAGED: ReadonlySet<string> = new Set(['@product/testkit', '@product/tools']);
const KEYWORD = /(passw(?:or)?d|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credential)[a-z0-9_-]*["']?[ \t]*[:=][ \t]*["']?/gi;
const KEYWORD_VALUE = /^[A-Za-z0-9+/=_-]+/;
const KEYWORD_MIN_LENGTH = 24;
const HINT = '删掉它；测试要假密钥用 testkit 的 fakeSecret()（CR-14）。真的密钥不要复述内容，只报告文件和行号，请用户处理';

const KIND_LABEL: Readonly<Record<SecretPattern['kind'], string>> = {
  product_token: '本产品令牌', private_key_header: 'PEM 私钥头', fake_secret: '测试用的假密钥',
};

// 与 check:commit 的路径规则同口径（CR-14）：.env（.env.example 除外）、私钥文件、钥匙串导出。
function secretFileKind(file: string): string | undefined {
  const base = path.posix.basename(file).toLowerCase();
  if (base === '.env.example') return undefined;
  if (base === '.env' || base.startsWith('.env.')) return '.env 文件';
  if (/\.(?:pem|p12|key)$/.test(base) || base.startsWith('id_rsa') || base.startsWith('id_ed25519')) return '私钥文件';
  if (/\.keychain(?:-db)?$/.test(base)) return '钥匙串导出';
  return undefined;
}

const COMPILED = SECRET_PATTERNS.map((pattern) => ({ pattern, regex: new RegExp(pattern.regex, 'g') }));

/** 一份文本里的命中：[位置, 类别]。countFakes 为 false 时 fake_secret 一类和带 FAKE- 的串不算。 */
export function scanText(text: string, countFakes: boolean): { index: number; kind: string }[] {
  const hits: { index: number; kind: string }[] = [];
  for (const { pattern, regex } of COMPILED) {
    if (!countFakes && pattern.kind === 'fake_secret') continue;
    for (const match of text.matchAll(regex)) {
      if (countFakes || !match[0].includes(FAKE_PREFIX)) hits.push({ index: match.index, kind: `${KIND_LABEL[pattern.kind]}（${pattern.id}）` });
    }
  }
  for (const match of text.matchAll(KEYWORD)) {
    const value = KEYWORD_VALUE.exec(text.slice(match.index + match[0].length))?.[0] ?? '';
    if (value.length >= KEYWORD_MIN_LENGTH && /[0-9]/.test(value) && /[A-Za-z]/.test(value) && !value.startsWith(FAKE_PREFIX)) {
      hits.push({ index: match.index, kind: '关键字后的长串赋值' });
    }
  }
  return hits;
}

function walkFiles(root: string, dir: string, skip: (rel: string) => boolean): string[] {
  const found: string[] = [];
  const visit = (rel: string): void => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const child = `${rel}/${entry.name}`;
      if (skip(child)) continue;
      if (entry.isDirectory()) visit(child);
      else if (entry.isFile()) found.push(child);
    }
  };
  if (fs.existsSync(path.join(root, dir))) visit(dir);
  return found.sort();
}

function packagedOutputs(root: string): string[] {
  if (!fs.existsSync(path.join(root, 'package.json'))) return [];
  return listWorkspaces(root)
    .filter((pkg) => !NOT_PACKAGED.has(pkg.name))
    .flatMap((pkg) => walkFiles(root, `${pkg.dir}/dist`, (rel) => rel === `${pkg.dir}/dist/test` || /\.test\.[cm]?js(?:\.map)?$/.test(rel) || rel.endsWith('.tsbuildinfo')));
}

function artifactFiles(root: string, dirs: readonly string[]): string[] {
  return dirs.flatMap((dir) => {
    const rel = path.relative(root, path.resolve(root, dir)).split(path.sep).join('/');
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`--artifacts 的目录要在仓库里：${dir}`);
    return walkFiles(root, rel, () => false);
  });
}

function scanFile(ctx: CheckContext, file: string, rule: string, countFakes: boolean, found: RawFinding[]): void {
  const fileKind = rule === IN_REPO ? secretFileKind(file) : undefined;
  if (fileKind !== undefined) found.push({ rule, file, line: 1, col: 1, message: `${fileKind}不该进仓库`, hint: '从仓库里删掉；需要示例就提交 .env.example 这类不带值的文件' });
  const bytes = fs.readFileSync(path.join(ctx.root, file));
  if (isBinary(file, bytes)) return;
  const text = ctx.readText(file);
  for (const hit of scanText(text, countFakes)) {
    found.push({ rule, file, ...lineColAt(text, hit.index), message: `疑似密钥：${hit.kind}`, hint: HINT });
  }
}

export function makeCheck(artifactDirs: readonly string[]): CheckDefinition {
  return {
    name: 'secrets',
    rules: [IN_REPO, IN_OUTPUT],
    allow: true,
    run(ctx) {
      const found: RawFinding[] = [];
      for (const file of ctx.files) scanFile(ctx, file, IN_REPO, false, found);
      if (ctx.mode === 'all') {
        for (const file of [...packagedOutputs(ctx.root), ...artifactFiles(ctx.root, artifactDirs)]) scanFile(ctx, file, IN_OUTPUT, true, found);
      }
      return found;
    },
  };
}

export const check: CheckDefinition = makeCheck([]);

/** 通用的参数解析不认 --artifacts，先把它们拿出来。 */
export function splitArtifactArgs(argv: readonly string[]): { artifacts: string[]; rest: string[] } {
  const artifacts: string[] = [];
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg !== '--artifacts') {
      rest.push(arg);
      continue;
    }
    const dir = argv[i + 1];
    if (dir === undefined || dir.startsWith('--')) throw new Error('--artifacts 后面要有目录');
    artifacts.push(dir);
    i += 1;
  }
  return { artifacts, rest };
}

if (import.meta.main) {
  const { artifacts, rest } = splitArtifactArgs(process.argv.slice(2));
  process.exitCode = await main(makeCheck(artifacts), rest);
}
