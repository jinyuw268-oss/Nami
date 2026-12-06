// check:routes (11 Section 3.2): 08 Section 6 by route chart and packages/protocol/src/api/routes.ts It's...ROUTES By name, method, path, permission.
// Document side: 08 The table in section 6 starts with "names, mosaics, methods and paths". The first inverted sign is the name; the "methods and paths" is the one-size-size-fits-all; the "sub-section" corresponds to the name;
// "A little bit."PUT, DELETE `/x`"is a few ways to share a path,"POST `/a/b`,`/c`" is the same method, with the latter paragraph only having the last paragraph (replacing the last paragraph of the previous article);
// Query string (? ) and full-angled not count paths. Permissions are accepted by the "Authentities" column.public Desktop desktop The device...device),
// - No, no, no, no.device Or else desktop...and not the number of names, with several methods and paths in one paragraph,
// This line is only "in the file" and it's not like that.static.get), do not miss out...the request and response are in no different shape.
// Code side: Put routes.ts Separate translation (in %2)ts.transpileModule Present out/tmp/Imported and removed ROUTES.
// The registration that's not right for the moment is in.open-items.json, write an extra column for the entry "routes": one or groups " < name <missing|method|path|permission>";
// Position to-do tags as usual (check:placeholders I'm registered, but I'm in the right place, so I can delete it.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { repoRoot } from './lib/files.js';
import { parseJsonObject } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const RULE = 'check:routes';
const DOC = 'docs/02-dev-docs/08-本机服务接口与手机端.md';
const CODE = 'packages/protocol/src/api/routes.ts';
const OPEN_ITEMS = 'tools/check/open-items.json';
const METHOD = '(?:GET|HEAD|POST|PUT|PATCH|DELETE)';
const SEGMENT = new RegExp(`^(${METHOD}(?:、${METHOD})*)\\s+(.+)$`);
const TRANSPILE: ts.CompilerOptions = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023, verbatimModuleSyntax: true };

const HINT_DOC = '路由表以 08 第 6 节为准：在 packages/protocol/src/api/routes.ts 补上或改对；文档错了先报架构师改 08，再登记进 open-items.json 的 routes 一栏';
const HINT_CODE = '新路由先写进 08 第 6 节对应的表（报架构师），或从 routes.ts 删掉；暂时留着的登记进 open-items.json 的 routes 一栏';
const HINT_WAIVER = '两边已经一致，这项放行用不着了';

type Loose = { readonly [key: string]: unknown };
interface Place { file: string; line: number; col: number }
interface Spec { method: string; path: string; permission: string }
interface DocRoute { spec: Spec | undefined; at: Place }

function isLoose(value: unknown): value is Loose {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function cellsOf(line: string): string[] {
  return line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());
}

function permissionOf(cell: string): string | undefined {
  if (cell.startsWith('公开')) return 'public';
  if (cell.startsWith('桌面')) return 'desktop';
  if (cell.startsWith('设备')) return 'device';
  return undefined;
}

// Expand the "Methods and Paths" grid to "Methods, Paths"undefined.
function pairsOf(cell: string): { method: string; path: string }[] | undefined {
  const pairs: { method: string; path: string }[] = [];
  for (const segment of cell.replace(/（[^（）]*）/g, '').split('；')) {
    const m = SEGMENT.exec(segment.trim());
    if (m === null) return undefined;
    const methods = (m[1] ?? '').split('、');
    const paths = [...(m[2] ?? '').matchAll(/`([^`]+)`/g)].map((p) => (p[1] ?? '').replace(/\?.*$/, ''));
    if (paths.length === 0 || !paths.every((p) => p.startsWith('/'))) return undefined;
    if (paths.length === 1) {
      for (const method of methods) pairs.push({ method, path: paths[0] ?? '' });
    } else if (methods.length === 1) {
      const first = paths[0] ?? '';
      pairs.push({ method: methods[0] ?? '', path: first });
      for (const tail of paths.slice(1)) {
        if (tail.indexOf('/', 1) !== -1) return undefined;
        pairs.push({ method: methods[0] ?? '', path: first.slice(0, first.lastIndexOf('/')) + tail });
      }
    } else {
      return undefined;
    }
  }
  return pairs;
}

function readDoc(text: string): Map<string, DocRoute> {
  const routes = new Map<string, DocRoute>();
  let inSection = false;
  let header: string[] | undefined;
  text.split('\n').forEach((line, i) => {
    if (line.startsWith('## ')) inSection = /^## 6\./.test(line);
    if (!inSection || !line.startsWith('|')) {
      header = undefined;
      return;
    }
    const cells = cellsOf(line);
    if (header === undefined) {
      header = cells;
      return;
    }
    if (header[0] !== '名字' || header[1] !== '方法与路径' || cells.every((cell) => /^:?-+:?$/.test(cell))) return;
    const first = cells[0] ?? '';
    const names = [...first.replace(/（[^（）]*）/g, '').matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
    const permission = header[2] === '权限' ? permissionOf(cells[2] ?? '') : (first.includes('设备也可') ? 'device' : 'desktop');
    const pairs = pairsOf(cells[1] ?? '');
    const at: Place = { file: DOC, line: i + 1, col: 1 };
    names.forEach((name, k) => {
      const pair = pairs !== undefined && pairs.length === names.length && permission !== undefined ? pairs[k] : undefined;
      routes.set(name, { spec: pair === undefined || permission === undefined ? undefined : { ...pair, permission }, at });
    });
  });
  return routes;
}

async function loadRoutes(ctx: CheckContext): Promise<unknown[] | { error: string }> {
  const parent = path.join(repoRoot, 'out', 'tmp');
  fs.mkdirSync(parent, { recursive: true });
  const dir = fs.mkdtempSync(path.join(parent, 'check-routes-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }\n');
    const out = path.join(dir, 'routes.js');
    fs.writeFileSync(out, ts.transpileModule(ctx.readText(CODE), { fileName: CODE, compilerOptions: TRANSPILE }).outputText);
    const loaded: unknown = await import(pathToFileURL(out).href);
    const routes = isLoose(loaded) ? loaded['ROUTES'] : undefined;
    return Array.isArray(routes) ? routes : { error: 'routes.ts 没有转出 ROUTES 数组' };
  } catch (error) {
    // Expected failure: detected routes.ts If you have a grammatical error or an import error, you can report it as a problem, not check yourself.
    return { error: `导入 routes.ts 失败：${messageOf(error)}` };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function waivedKeys(text: string | undefined): Map<string, { id: string; at: Place }> {
  const waived = new Map<string, { id: string; at: Place }>();
  if (text === undefined) return waived;
  const parsed = parseJsonObject(OPEN_ITEMS, text);
  if (!parsed.ok) return waived;
  const items = parsed.doc.value['items'];
  (Array.isArray(items) ? items : []).forEach((item: unknown, i) => {
    if (!isLoose(item) || typeof item['id'] !== 'string') return;
    const keys = item['routes'];
    const id = item['id'];
    if (typeof keys === 'string') waived.set(keys, { id, at: { file: OPEN_ITEMS, ...parsed.doc.positionOf(['items', i, 'routes']) } });
    else if (Array.isArray(keys)) keys.forEach((key: unknown, k) => {
      if (typeof key === 'string') waived.set(key, { id, at: { file: OPEN_ITEMS, ...parsed.doc.positionOf(['items', i, 'routes', k]) } });
    });
  });
  return waived;
}

const FIELDS: readonly { key: keyof Spec; label: string }[] = [{ key: 'method', label: '方法' }, { key: 'path', label: '路径' }, { key: 'permission', label: '权限' }];

async function run(ctx: CheckContext): Promise<RawFinding[]> {
  const all = new Set(ctx.allFiles());
  const related = [DOC, CODE, OPEN_ITEMS];
  const found: RawFinding[] = [];
  const add = (at: Place, message: string, hint: string): void => {
    found.push({ rule: RULE, ...at, message, hint, related });
  };
  if (!all.has(DOC) || !all.has(CODE)) return found;
  const loaded = await loadRoutes(ctx);
  if (!Array.isArray(loaded)) {
    add({ file: CODE, line: 1, col: 1 }, loaded.error, '先让 packages/protocol 能编译、能导入（npm run build）');
    return found;
  }
  const doc = readDoc(ctx.readText(DOC));
  const codeLines = ctx.readText(CODE).split('\n');
  const waived = waivedKeys(all.has(OPEN_ITEMS) ? ctx.readText(OPEN_ITEMS) : undefined);
  const report = (key: string, at: Place, message: string, hint: string): void => {
    if (!waived.delete(key)) add(at, message, hint);
  };
  const code = new Map<string, Spec>();
  for (const route of loaded) {
    if (!isLoose(route) || typeof route['name'] !== 'string') continue;
    code.set(route['name'], { method: String(route['method']), path: String(route['path']), permission: String(route['permission']) });
  }
  const skipped = [...doc].filter(([, route]) => route.spec === undefined).map(([name]) => name);
  ctx.summary['routes'] = { doc: doc.size, code: code.size, compared: doc.size - skipped.length, skipped };
  for (const [name, { spec, at }] of doc) {
    const actual = code.get(name);
    if (actual === undefined) {
      report(`${name} missing`, at, `08 有 ${name}${spec === undefined ? '' : `（${spec.method} ${spec.path}）`}，routes.ts 里没有`, HINT_DOC);
      continue;
    }
    if (spec === undefined) continue;
    for (const { key, label } of FIELDS) {
      if (spec[key] !== actual[key]) report(`${name} ${key}`, at, `${name} 的${label}：08 写 ${spec[key]}，routes.ts 是 ${actual[key]}`, HINT_DOC);
    }
  }
  for (const [name, spec] of code) {
    if (doc.has(name)) continue;
    const index = codeLines.findIndex((line) => line.includes(`'${name}'`) || line.includes(`"${name}"`));
    report(`${name} missing`, { file: CODE, line: index + 1 || 1, col: 1 }, `routes.ts 有 ${name}（${spec.method} ${spec.path}），08 第 6 节的表里没有`, HINT_CODE);
  }
  for (const [key, { id, at }] of waived) add(at, `条目 ${id} 登记的 ${key} 已对上，删掉这一项（整条都对上了就连标记一起删）`, HINT_WAIVER);
  return found;
}

export const check: CheckDefinition = { name: 'routes', rules: [RULE], run };

if (import.meta.main) process.exitCode = await main(check);
