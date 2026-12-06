// 界面页面（08 第 6.2 节 static.get）：只读启动参数 --ui-dir 给的目录（9.3）。路径先规整，不出这个目录、不跟随符号链接；
// 未知且无扩展名的路径回 index.html（页面内路由）；index.html 不缓存，带哈希的资源长期缓存；一律带下面的 CSP。
// style-src 只有 'self'： 按 V-07-4 去掉 'unsafe-inline'。08 第 2.2 节原文还带着它，改那一节归架构师，这里不改回去。
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { API_HEADERS, failure, type ApiResponse } from './respond.js';

export const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; "
  + "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";

// 暂定：类型按扩展名给，表外的一律 404（08 只对面板文件写了白名单，界面构建产物用得到的照这张表）。
const TYPES: Readonly<Record<string, string>> = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
});

export const PAGE_CACHE = Object.freeze({
  index: 'no-store',
  hashed: 'public, max-age=31536000, immutable',
  other: 'no-cache',
});

/** 构建工具给资源名加的内容哈希：assets/ 下、扩展名前一段至少 8 个字符（暂定，照常见构建工具的命名）。 */
const HASHED = /^assets\/(?:[^/]+\/)*[^/]+[.-][A-Za-z0-9_-]{8,}\.[a-z0-9]+$/;

const INDEX = 'index.html';

export interface PagesDeps {
  /** 页面目录（--ui-dir）；启动参数那一层已查过它是目录。 */
  readonly dir: string;
}

export class Pages {
  readonly #dir: string;
  #root: Promise<string> | undefined;

  constructor(deps: PagesDeps) {
    this.#dir = deps.dir;
  }

  async serve(pathname: string): Promise<ApiResponse> {
    const segments = segmentsOf(pathname);
    if (segments === undefined) return notFound();
    const relative = segments.length === 0 ? INDEX : segments.join('/');
    const found = await this.#read(relative);
    if (found !== undefined) return page(relative, found);
    if (segments.length > 0 && path.extname(relative) === '') {
      const index = await this.#read(INDEX);
      if (index !== undefined) return page(INDEX, index);
    }
    return notFound();
  }

  /** 读不到（不存在、是目录、经过符号链接、类型不在表里）回 undefined。 */
  async #read(relative: string): Promise<Uint8Array | undefined> {
    if (TYPES[path.extname(relative)] === undefined) return undefined;
    this.#root ??= realpath(this.#dir);
    const root = await this.#root;
    const target = path.join(root, ...relative.split('/'));
    let real: string;
    try {
      real = await realpath(target);
    } catch (error) {
      // 预期的失败只有“没有这个文件”和“路径中间有一段不是目录”；其余照抛，由监听器回 500。
      if (isMissing(error)) return undefined;
      throw error;
    }
    if (real !== target) return undefined;
    if (!(await stat(real)).isFile()) return undefined;
    return readFile(real);
  }
}

/** 逐段解码；. 和 ..、点开头的、含斜杠反斜杠或空字符的段、解不开的百分号编码都不认。 */
function segmentsOf(pathname: string): string[] | undefined {
  const raw = pathname.split('/').slice(1);
  if (raw.length > 0 && raw[raw.length - 1] === '') raw.pop();
  const out: string[] = [];
  for (const part of raw) {
    const decoded = decodeSegment(part);
    if (decoded === undefined || decoded === '' || decoded.startsWith('.') || /[/\\\0]/.test(decoded)) return undefined;
    out.push(decoded);
  }
  return out;
}

function decodeSegment(part: string): string | undefined {
  try {
    return decodeURIComponent(part);
  } catch (error) {
    // 预期的失败只有不合法的百分号编码（URIError）。
    if (error instanceof URIError) return undefined;
    throw error;
  }
}

function isMissing(error: unknown): boolean {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function page(relative: string, bytes: Uint8Array): ApiResponse {
  const cache = relative === INDEX ? PAGE_CACHE.index : HASHED.test(relative) ? PAGE_CACHE.hashed : PAGE_CACHE.other;
  return {
    status: 200,
    headers: {
      ...API_HEADERS,
      'Content-Type': TYPES[path.extname(relative)] ?? 'application/octet-stream',
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': cache,
      'Content-Security-Policy': PAGE_CSP,
    },
    bytes,
  };
}

function notFound(): ApiResponse {
  return failure('not_found', '没有这个页面');
}
