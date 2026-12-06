// npm run dev:ui (11) Section 9.1: First build:ui once;pages by dev:service Offer, no hot updates, rerun again.
// --preview [--port N[: This machine service is available only at the return ring address 127.0.0.1 dist-web Provide it out, /api/The next round is 401, which is the first time that the government has ever seen a single person.
// See the look of pages that do not require services, such as login pages; not the double: no login, no data. Headbands are identical to pages CSP (style-src Not with 'unsafe-inline'08; Section 2.2 is unchanged, page violations will be revealed in the console.
// --preview --sample: reinforce interfaces with an internally embedded model world (one mission, one mission)Agent- Several conversations, a pending card for approval, which is clearly false;
// Plug in another preview package to out/ui-preview/(Enterpment)packages/ui/src/preview/entry.ts, the client is not a static client) and the sample data is only in this package, not in this package.dist-web The order is not operational.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { buildUi, defaultOptions } from './build-ui.js';
import { buildSample } from './ui-sample/sample-data.js';
import { repoRoot } from './check/lib/files.js';

export const PREVIEW_HOST = '127.0.0.1';
export const PREVIEW_DEFAULT_PORT = 5174;
/** and gateway It's...PAGE_CSP Same sentence.08 Section 2.2 is still in the original language 'unsafe-inline'Replace the file to the architect.*/
export const PREVIEW_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";

export interface PreviewResponse { status: number; headers: Record<string, string>; body: Uint8Array }

const TYPES: Readonly<Record<string, string>> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const encoder = new TextEncoder();
const text = (status: number, type: string, body: string, extra: Record<string, string> = {}): PreviewResponse =>
  ({ status, headers: { 'content-type': type, 'x-content-type-options': 'nosniff', ...extra }, body: encoder.encode(body) });
const apiError = (code: string, message: string, details?: Record<string, string>): PreviewResponse =>
  text(401, 'application/json', JSON.stringify({ error: { code, message, retryable: false, ...(details === undefined ? {} : { details }) } }));

/** File after path is set; catalogues are marked, not files are missing.*/
function resolveFile(dir: string, urlPath: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch (error) {
    // Expected failure: Bad percentage code in the path as if it was not available.
    if (error instanceof URIError) return undefined;
    throw error;
  }
  const target = path.resolve(dir, `.${decoded}`);
  if (target !== dir && !target.startsWith(`${dir}${path.sep}`)) return undefined;
  // No sign link at any level along the way.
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
  // Unknown path without extension is the inside route of the page, go back index.html; missing files with extension is missing.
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
    // The only address that you attach back is the ring: not open to local networks.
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

/** Generate sample data and preview packages: the entry is changed to the preview entry and the sample data is converted to global constant when packed__SAMPLE_DATA__. */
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
