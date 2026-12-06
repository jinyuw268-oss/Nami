// npm run dev:ui（11 第 9.1 节）：先 build:ui 一次；页面由 dev:service 提供，不做热更新，改完再运行一次。
// --preview [--port N]：本机服务还没有时，只在回环地址 127.0.0.1 上把 dist-web 提供出来，/api/ 下一律回 401，
// 用来看登录页等不需要服务的页面的外观；不是服务的替身：没有登录、没有数据。头里带和页面相同的 CSP（style-src 不带 'unsafe-inline'；08 第 2.2 节原文还没改），页面违规会在控制台里露出来。
// --preview --sample：用内置的样例世界把界面撑起来（一个任务、一个 Agent、几条对话、一张待批的审批卡片，内容明显是假的）；
// 另打一个预览包到 out/ui-preview/（入口 packages/ui/src/preview/entry.ts，客户端是不连服务的静态客户端），样例数据只进这个包，不进 dist-web。命令都不能操作。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { buildUi, defaultOptions } from './build-ui.js';
import { buildSample } from './ui-sample/sample-data.js';
import { repoRoot } from './check/lib/files.js';

export const PREVIEW_HOST = '127.0.0.1';
export const PREVIEW_DEFAULT_PORT = 5174;
/** 和 gateway 的 PAGE_CSP 同一句。08 第 2.2 节原文还带 'unsafe-inline'，改文档归架构师。 */
export const PREVIEW_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";

export interface PreviewResponse { status: number; headers: Record<string, string>; body: Uint8Array }

const TYPES: Readonly<Record<string, string>> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const encoder = new TextEncoder();
const text = (status: number, type: string, body: string, extra: Record<string, string> = {}): PreviewResponse =>
  ({ status, headers: { 'content-type': type, 'x-content-type-options': 'nosniff', ...extra }, body: encoder.encode(body) });
const apiError = (code: string, message: string, details?: Record<string, string>): PreviewResponse =>
  text(401, 'application/json', JSON.stringify({ error: { code, message, retryable: false, ...(details === undefined ? {} : { details }) } }));

/** 路径规整后的文件；出了目录、是符号链接、不是文件都当没有。 */
function resolveFile(dir: string, urlPath: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch (error) {
    // 预期失败：路径里有坏的百分号编码，当作没有这个文件。
    if (error instanceof URIError) return undefined;
    throw error;
  }
  const target = path.resolve(dir, `.${decoded}`);
  if (target !== dir && !target.startsWith(`${dir}${path.sep}`)) return undefined;
  // 沿途每一级都不许是符号链接。
  const rel = path.relative(dir, target);
  let current = dir;
  for (const part of rel === '' ? [] : rel.split(path.sep)) {
    current = path.join(current, part);
    if (!fs.existsSync(current) || fs.lstatSync(current).isSymbolicLink()) return undefined;
  }
  return fs.statSync(target).isFile() ? target : undefined;
}

export function previewResponse(dir: string, method: string, rawUrl: string): PreviewResponse {
  const root = path.resolve(dir);
  const pathname = rawUrl.split('?')[0] ?? '/';
  if (pathname.startsWith('/api/')) {
    return method === 'POST' && pathname === '/api/v1/session'
      ? apiError('invalid_login_code', '预览模式：没有本机服务，登录码无效')
      : apiError('unauthenticated', '预览模式：没有本机服务', { reason: 'missing' });
  }
  if (method !== 'GET' && method !== 'HEAD') return text(405, 'text/plain; charset=utf-8', '只读', { allow: 'GET, HEAD' });
  const asIs = resolveFile(root, pathname === '/' ? '/index.html' : pathname);
  // 没有扩展名的未知路径是页面内路由，回 index.html；有扩展名的缺文件就是缺。
  const file = asIs ?? (path.extname(pathname) === '' ? resolveFile(root, '/index.html') : undefined);
  if (file === undefined) return text(404, 'text/plain; charset=utf-8', '没有这个文件');
  const isIndex = path.basename(file) === 'index.html';
  const headers: Record<string, string> = {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'cache-control': isIndex ? 'no-cache' : 'public, max-age=31536000, immutable',
    'content-security-policy': PREVIEW_CSP,
    'x-content-type-options': 'nosniff',
  };
  return { status: 200, headers, body: method === 'HEAD' ? new Uint8Array(0) : fs.readFileSync(file) };
}

export interface PreviewServer { readonly host: string; readonly port: number; close(): Promise<void> }

export function startPreview(dir: string, port: number): Promise<PreviewServer> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const result = previewResponse(dir, request.method ?? 'GET', request.url ?? '/');
      response.writeHead(result.status, result.headers);
      response.end(result.body);
    });
    server.once('error', reject);
    // 只绑回环地址：不对局域网开放。
    server.listen(port, PREVIEW_HOST, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new TypeError('监听没有返回端口'));
        return;
      }
      resolve({ host: PREVIEW_HOST, port: address.port, close: () => new Promise<void>((done) => { server.close(() => { done(); }); }) });
    });
  });
}

const USAGE = '用法：npm run dev:ui [-- --preview [--sample] [--port N]]';

export const SAMPLE_OUT_DIR = 'out/ui-preview';

/** 生成样例数据并打预览包：入口换成预览入口，打包时把样例数据代换进全局常量 __SAMPLE_DATA__。 */
export async function buildSamplePreview(root: string, where: { out: string } = { out: SAMPLE_OUT_DIR }): Promise<ReturnType<typeof buildUi>> {
  const data = await buildSample();
  const base = defaultOptions(root);
  return buildUi({ ...base, entry: 'packages/ui/src/preview/entry.ts', outDir: where.out, title: '本产品（样例预览）', define: { __SAMPLE_DATA__: JSON.stringify(data) } });
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  const preview = args.includes('--preview');
  const portAt = args.indexOf('--port');
  const port = portAt < 0 ? PREVIEW_DEFAULT_PORT : Number(args[portAt + 1]);
  const sample = args.includes('--sample');
  const known = args.every((arg, i) => arg === '--preview' || arg === '--sample' || arg === '--port' || (i > 0 && args[i - 1] === '--port'));
  if (!known || !Number.isInteger(port) || port < 0 || port > 65535 || ((portAt >= 0 || sample) && !preview)) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  const options = defaultOptions(repoRoot);
  const built = sample ? await buildSamplePreview(repoRoot) : await buildUi(options);
  if (!built.ok) {
    process.stderr.write(`DEV UI FAIL ${built.reason}\n`);
    return 1;
  }
  process.stdout.write(`BUILD UI PASS out=${sample ? SAMPLE_OUT_DIR : options.outDir} js=${built.js} css=${built.css}\n`);
  if (!preview) {
    process.stdout.write('DEV UI 页面已构建；页面由 dev:service 提供（还没有）。只看外观：npm run dev:ui -- --preview\n');
    return 0;
  }
  const server = await startPreview(built.outDir, port);
  process.stdout.write(sample
    ? `DEV UI PREVIEW http://${server.host}:${server.port}/ （样例数据，不连服务，不能操作；Ctrl-C 结束）\n`
    : `DEV UI PREVIEW http://${server.host}:${server.port}/ （只有页面，接口一律回 401；Ctrl-C 结束）\n`);
  await new Promise<void>((resolve) => { process.once('SIGINT', resolve); process.once('SIGTERM', resolve); });
  await server.close();
  return 0;
}

if (import.meta.main) process.exitCode = await main();
