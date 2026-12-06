// npm run build:ui（07 第 2.4 节；12 P1-25）：esbuild 把界面打成 index.html 加带内容摘要的 JS、CSS，写进 packages/ui/dist-web/，
// 由本机服务当静态文件提供（08 的 static.get），打包流水线再把这个目录拷进安装包（packaging/macos/bundle.json）。
// 页面在 /，脚本和样式在 /assets/（08 第 6.2 节 static.get），引用写绝对路径，页面内路由回退到 index.html 时也不会错。
// index.html 不带内联脚本和样式（内容安全策略 script-src 'self'，08 第 2.2 节）；产物里不能有 eval。
// 入口是 packages/ui/src/entry.ts（接真实的时钟、定时器、随机数、地址片段，要 check:injected 的豁免，用户还没同意，P1-25 计划第 3 节），还没有时报清楚缺什么。
// npm run build:ui 每次打完，把打进包里的源文件的内容摘要记进 out/ui-build.json，verify 和 accept 据此判断要不要重建（tools/verify/ui-build.ts）。
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { repoRoot } from './check/lib/files.js';
import { writeUiBuildStamp } from './verify/ui-build.js';

export interface BuildUiOptions {
  /** 仓库根（路径都相对它）。 */
  readonly root: string;
  readonly entry: string;
  readonly styles: string;
  readonly outDir: string;
  readonly title: string;
  /** 包名到源码入口的别名：打包时直接读各包的源码，不依赖先 tsc -b 出 dist。 */
  readonly alias: Readonly<Record<string, string>>;
  /** 打包时代换的全局常量（名字 → JS 表达式的源码）；预览包用它带进样例数据。 */
  readonly define?: Readonly<Record<string, string>>;
}

export type BuildUiResult =
  /** inputs：打进包里的源文件（esbuild 元数据的 inputs，相对 root，排好序）。 */
  | { ok: true; outDir: string; js: string; css: string; html: string; inputs: string[] }
  | { ok: false; reason: string };

/** 工作区里每个 packages/<名>/src/index.ts 对应 @product/<名>。 */
export function workspaceAlias(root: string): Record<string, string> {
  const alias: Record<string, string> = {};
  const packages = path.join(root, 'packages');
  if (!fs.existsSync(packages)) return alias;
  for (const name of fs.readdirSync(packages)) {
    const source = path.join(packages, name, 'src', 'index.ts');
    if (fs.existsSync(source)) alias[`@product/${name}`] = source;
  }
  return alias;
}

export function defaultOptions(root: string): BuildUiOptions {
  return {
    root, entry: 'packages/ui/src/entry.ts', styles: 'packages/ui/src/styles/index.css', outDir: 'packages/ui/dist-web',
    title: '本产品', alias: workspaceAlias(root),
  };
}

/** 16×16、32 位色的 ICO（一幅 BMP 图）：圆角方块里一个白点，颜色取界面的强调色。产品名和图标还没定，这只是让浏览器要 /favicon.ico 时有东西可回。 */
export function faviconIco(): Buffer {
  const size = 16;
  const pixels = Buffer.alloc(size * size * 4);
  const mask = Buffer.alloc(size * 4); // 全 0：不透明由 alpha 通道决定
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = Math.min(x, size - 1 - x);
      const dy = Math.min(y, size - 1 - y);
      const cornerCut = dx < 2 && dy < 2 && dx + dy < 2;
      const dot = (x - 7.5) ** 2 + (y - 7.5) ** 2 <= 9;
      const at = ((size - 1 - y) * size + x) * 4; // BMP 行从下往上
      const [b, g, r, a] = cornerCut ? [0, 0, 0, 0] : dot ? [255, 255, 255, 255] : [0xb4, 0x6a, 0x2f, 255];
      pixels.set([b, g, r, a], at);
    }
  }
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // 高度含掩码，ICO 的约定
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(pixels.length + mask.length, 20);
  const image = Buffer.concat([header, pixels, mask]);
  const dir = Buffer.alloc(22);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(1, 4);
  dir[6] = size;
  dir[7] = size;
  dir.writeUInt16LE(1, 10);
  dir.writeUInt16LE(32, 12);
  dir.writeUInt32LE(image.length, 14);
  dir.writeUInt32LE(dir.length, 18);
  return Buffer.concat([dir, image]);
}

function indexHtml(title: string, js: string, css: string): string {
  const escaped = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escaped}</title>`,
    '<link rel="icon" href="/favicon.ico">',
    `<link rel="stylesheet" href="/assets/${css}">`,
    '</head>',
    '<body>',
    '<div id="root"></div>',
    `<script type="module" src="/assets/${js}"></script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

export async function buildUi(options: BuildUiOptions): Promise<BuildUiResult> {
  const { root } = options;
  for (const [what, rel] of [['入口', options.entry], ['样式入口', options.styles]] as const) {
    if (!fs.existsSync(path.join(root, rel))) return { ok: false, reason: `${what} ${rel} 还不存在` };
  }
  const outDir = path.join(root, options.outDir);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  let outputs: string[];
  let inputs: string[];
  try {
    const result = await build({
      absWorkingDir: root,
      entryPoints: { app: path.join(root, options.entry), styles: path.join(root, options.styles) },
      outdir: outDir,
      entryNames: 'assets/[name]-[hash]',
      bundle: true,
      platform: 'browser',
      format: 'esm',
      target: 'es2023',
      jsx: 'automatic',
      minify: true,
      alias: { ...options.alias },
      define: { ...options.define },
      metafile: true,
      logLevel: 'silent',
    });
    outputs = Object.keys(result.metafile.outputs).map((output) => path.basename(output));
    inputs = Object.keys(result.metafile.inputs).sort();
  } catch (error) {
    // 预期失败：源码有错误，esbuild 抛出带位置的说明，交给调用方打印。
    return { ok: false, reason: `esbuild 打包失败：${error instanceof Error ? error.message : String(error)}` };
  }
  const js = outputs.find((name) => name.startsWith('app-') && name.endsWith('.js'));
  const css = outputs.find((name) => name.startsWith('styles-') && name.endsWith('.css'));
  if (js === undefined || css === undefined) return { ok: false, reason: `esbuild 没有产出 JS 或 CSS（产出：${outputs.join('、')}）` };
  fs.writeFileSync(path.join(outDir, 'favicon.ico'), faviconIco());
  fs.writeFileSync(path.join(outDir, 'index.html'), indexHtml(options.title, js, css));
  return { ok: true, outDir, js, css, html: 'index.html', inputs };
}

async function main(): Promise<number> {
  const options = defaultOptions(repoRoot);
  const result = await buildUi(options);
  if (!result.ok) {
    process.stderr.write(`BUILD UI FAIL ${result.reason}\n`);
    return 1;
  }
  writeUiBuildStamp(repoRoot, { outDir: options.outDir, js: result.js, css: result.css, inputs: result.inputs });
  process.stdout.write(`BUILD UI PASS out=${options.outDir} js=${result.js} css=${result.css}\n`);
  return 0;
}

if (import.meta.main) process.exitCode = await main();
