// check:routes（11 第 3.2 节）：08 第 6 节各张路由表与 packages/protocol/src/api/routes.ts 的 ROUTES 逐条比名字、方法、路径、权限。
// 文档侧：08 第 6 节里表头以“名字 | 方法与路径”开头的表。第一格反引号里的是名字；“方法与路径”一格按“；”分段，与名字依次对应；
// 一段里“PUT、DELETE `/x`”是几个方法共用一条路径，“POST `/a/b`、`/c`”是同一方法、后一条只写了末段（换掉前一条的末段）；
// 查询串（? 之后）和全角括注不算路径。权限有“权限”一栏的按它认（公开…→ public、桌面 → desktop、设备… → device），
// 没有这一栏的（6.4）名字格里有“设备也可”是 device，否则 desktop。分段后与名字个数对不上、一段里既有几个方法又有几条路径的，
// 这一行的名字只算“文档里有”，四样不比（如 static.get），不误报。请求和响应的形状不比。
// 代码侧：把 routes.ts 单独转译（ts.transpileModule）到 out/tmp/ 下再导入，取转出的 ROUTES。
// 暂时对不上的登记在 open-items.json，条目多写一栏 "routes"：一个或一组 "<名字> <missing|method|path|permission>"；
// 位置照常指向待办标记（check:placeholders 管）。登记了却已对上的要报，好删掉。
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { repoRoot } from './lib/files.js';
import { parseJsonObject } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const RULE = 'check:routes';
const DOC = 'docs/02-开发文档/08-本机服务接口与手机端.md';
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

// “方法与路径”一格展开成 (方法, 路径) 对；认不出返回 undefined。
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
    // 预期失败：被查的 routes.ts 有语法错或导入时抛错，按问题报，不算检查自己出错。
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
