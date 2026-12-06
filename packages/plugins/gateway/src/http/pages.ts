// Interface page (Section 6.2 of 08)static.get: Read-only start-up parameters --ui-dir The directory given (9.3). The path is pre-ordained, not available, and not followed by a symbol link;
// Unknown and extended path return index.html (Inline route of page); index.html Uncut, bring Hashi's resources to long-term cache; always bring down.CSP.
// style-src Just 'self': press V-07-4"and remove it."unsafe-inline'.08 Section 2.2 is still with it, and the section is assigned to the architect, and it is not returned here.
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { API_HEADERS, failure, type ApiResponse } from './respond.js';

export const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; "
  + "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";

// Provisional: Type by extension, all outside the surface 404 (08 white lists only for panel files, this table for interface construction products).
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

/** Build tool to add resource name to content Hashi: assets/, the extension preceding a paragraph with at least 8 characters (tentative, named after the common builder).*/
const HASHED = /^assets\/(?:[^/]+\/)*[^/]+[.-][A-Za-z0-9_-]{8,}\.[a-z0-9]+$/;

const INDEX = 'index.html';

export interface PagesDeps {
  /** Page Directory (--ui-dir) The first level of the trigger parameters has been checked.*/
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

  /** Can not read (none, directory, symbolic link, type not in the table)undefined. */
  async #read(relative: string): Promise<Uint8Array | undefined> {
    if (TYPES[path.extname(relative)] === undefined) return undefined;
    this.#root ??= realpath(this.#dir);
    const root = await this.#root;
    const target = path.join(root, ...relative.split('/'));
    let real: string;
    try {
      real = await realpath(target);
    } catch (error) {
      // The only expected failure is "without this file" and "a non-directory in the middle of the path"; the rest is thrown back by a listening device of 500.
      if (isMissing(error)) return undefined;
      throw error;
    }
    if (real !== target) return undefined;
    if (!(await stat(real)).isFile()) return undefined;
    return readFile(real);
  }
}

/** Decoded by paragraph; and..., at the beginning of the dot, with an inverted slash or empty characters, the unsolved percentage number code is not recognized.*/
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
    // The expected failure is only an illegal percentage-coded code (in the past)URIError).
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
