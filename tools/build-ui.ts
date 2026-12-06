// npm run build:ui (07 Section 2.4; 12)P1-25): esbuild Turn the interface into one.index.html With a summary.JS, CSS Write packages/ui/dist-web/,
// Provided as static document by this machine service (08)static.get) Pack the water stream and then copy the directory into the installation package (packaging/macos/bundle.json).
// Page in /, script and style in /assets/(08 Section 6.2 static.get), citation absolute path, inside page path back to index.html It's not wrong.
// index.html Without Inline Scripts and Styles (Inline Security Policy)script-src 'self' 08 Section 2.2; not in the product eval.
// The entrance is...packages/ui/src/entry.ts (to be followed by real clocks, timers, random numbers, address clips, to be used for check:injected The user has not agreed to the exemption.P1-25 Plan, section 3) and there's no time to tell what's missing.
// npm run build:ui Every time you finish, you'll have to put a summary of the source file in the bag.out/ui-build.json, verify and accept The decision is whether to rebuild (or not).tools/verify/ui-build.ts).
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { repoRoot } from './check/lib/files.js';
import { writeUiBuildStamp } from './verify/ui-build.js';

export interface BuildUiOptions {
  /** The warehouse roots.*/
  readonly root: string;
  readonly entry: string;
  readonly styles: string;
  readonly outDir: string;
  readonly title: string;
  /** Package name to an alias at the source code entry: Read the package ' s source code directly when packing, not dependent on first tsc -b Out dist. */
  readonly alias: Readonly<Record<string, string>>;
  /** Packing of global constants from the age of the pack (name)JS The source code for the expression; the preview package uses it to bring sample data.*/
  readonly define?: Readonly<Record<string, string>>;
}

export type BuildUiResult =
  /** inputs: Source file to be inserted in the package (esbuild Metadata inputs relative root- Get in order.*/
  | { ok: true; outDir: string; js: string; css: string; html: string; inputs: string[] }
  | { ok: false; reason: string };

/** Every one of them in the area.packages/- Your name.src/index.ts Corresponding@product/- Your name.*/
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

/** 16x16,32 bits.ICO (One)BMP Figure: A white dot in the rounded square, colour-based coloured interface. Product name and icon are still undetermined, just to let browsers want /favicon.ico There's something to go back to.*/
export function faviconIco(): Buffer {
  const size = 16;
  const pixels = Buffer.alloc(size * size * 4);
  const mask = Buffer.alloc(size * 4); // All 0: Opaque by alpha Channels are determined
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = Math.min(x, size - 1 - x);
      const dy = Math.min(y, size - 1 - y);
      const cornerCut = dx < 2 && dy < 2 && dx + dy < 2;
      const dot = (x - 7.5) ** 2 + (y - 7.5) ** 2 <= 9;
      const at = ((size - 1 - y) * size + x) * 4; // BMP Lines Down to Up
      const [b, g, r, a] = cornerCut ? [0, 0, 0, 0] : dot ? [255, 255, 255, 255] : [0xb4, 0x6a, 0x2f, 255];
      pixels.set([b, g, r, a], at);
    }
  }
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // The high is masked.ICO of the Convention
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
    // The expected failure: the source code is wrong, and the source code is wrong.esbuild Throw the description of the location and give it to the caller for printing.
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
