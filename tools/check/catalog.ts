// check:catalog (11) Section 3.2; Rules CR-11;01 Section 5: The catalogue of events is a subset of the types in the document, each of which is fully described in the catalogue. No exemption.
// Code side: Put the warehouse under inspection packages/protocol/src/, and then the source file is translated (ts.transpileModule, do not type check) to out/tmp/, and then the temporary directory re-enacts.
// Removed from CORE_EVENT_SPECS;no dependent dist/Is it compiled or not quoted during the compilation @product/protocol...for each type of identification: the chapter of attribution, the generator (one of the modules in Section 2.5),
// Source nature, required connection, connection number, verification rules (Yes)check and shape), blobs, durable The following is a list of the most recent articles: modelText, and then press every path.shape It's a good way to go.
// It's written in the way it went.ModelText Section 2.1 TextField Yes.string | ModelText, also count; check yourself out without the function in the code;
// #01 Section 5.1, field in the field table in Section 3.1; not in the core directory ext.*;
// v Each older version is available upcast, packages/protocol/test/There's a line in it that says this type and v@old version number.
// Document side: docs/02-dev-docs/*.md The first column of the table contains the "type", the first column is the "generator" table, and the first column is the inverted name; ext.It's not like the first column with the "deactivated" side.
// The table starts with a column with a Chinese name (01, sect. 3), with a row by which the first column is opened, and the first column is broken up, and the first column is broken down, and the first column is changed.EVENT_TYPE_LABELS Compared to each other.
// It's not like this column is in the document.
// 05 The three lists of names in Section 3.3 (header of the table, category, Chinese name, category, Chinese name, identification mode, same rule) are compared to the lists of names transferred, and the number of names on either side is reported as well.
// The brackets behind the name with the award number (e.g. "(8.5)") are source, not name.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { lineColAt, repoRoot } from './lib/files.js';
import { parseJsonObject } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const RULE = 'CR-11';
const SRC = 'packages/protocol/src/';
const INDEX = `${SRC}index.ts`;
const TESTS = 'packages/protocol/test/';
const DOCS = 'docs/02-dev-docs/';
const DOMAIN_DOC = `${DOCS}01-execution-log-and-events.md`;
const POLICY_DOC = `${DOCS}05-审批与权限.md`;
const OPEN_ITEMS = 'tools/check/open-items.json';
const NAME_TABLES: Readonly<Record<string, string>> = { 类别: 'ACTION_CATEGORY_LABELS', 识别方式: 'RECOGNITION_LABELS', 规则: 'RULE_CODE_LABELS' };
const SOURCE_NOTE = /（[^（）]*Z-\d+[^（）]*）$/;
const OWNERS: ReadonlySet<unknown> = new Set(['01', '02', '03', '04', '05', '06', '08', '09']);
const MODULES: ReadonlySet<unknown> = new Set(['journal', 'secrets', 'policy', 'exec', 'models', 'runtime', 'orchestrator', 'gateway', 'mcp', 'skills', 'avatars', 'kernel', 'service']);
const PROVENANCE: ReadonlySet<unknown> = new Set(['observed', 'model', 'external']);
const SCOPE_KEYS: ReadonlySet<unknown> = new Set(['rootTaskId', 'taskId', 'agentId', 'assignmentId']);
const CORR: ReadonlySet<unknown> = new Set(['required', 'optional', 'none']);
const BLOBS: ReadonlySet<unknown> = new Set(['none', 'optional', 'required']);
const CORE_NAME = /^([a-z][a-z0-9_]*)\.[a-z][a-z0-9_]*$/;
const QUOTED_TYPE = /['"]((?:ext\.)?[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)+)['"]/g;
const TRANSPILE: ts.CompilerOptions = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023, verbatimModuleSyntax: true };

const HINT_SPEC = '照 01 第 2.5 节把这一项说明写齐写对（packages/protocol/src/events/ 下本领域的文件）';
const HINT_CODE_ONLY = '新类型先在归属章的“新增的事件类型”表和 01 第 3 节登记（01 第 5.2 节），再写进目录；不再产生的在文档里标“停用”';
const HINT_DOC_ONLY = '在 packages/protocol/src/events/ 对应领域的文件里登记这个类型（01 第 5.2 节第 2 条）';

type Loose = { readonly [key: string]: unknown };
interface Place { file: string; line: number; col: number }

function isLoose(value: unknown): value is Loose {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// - Code side: translation, import, positioning -

async function loadSpecs(ctx: CheckContext, sources: readonly string[]): Promise<{ specs: unknown; labels: unknown; exports: Loose } | { error: string }> {
  const parent = path.join(repoRoot, 'out', 'tmp');
  fs.mkdirSync(parent, { recursive: true });
  const dir = fs.mkdtempSync(path.join(parent, 'check-catalog-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }\n');
    for (const file of sources) {
      const rel = file.slice(SRC.length);
      const isTs = rel.endsWith('.ts');
      const out = path.join(dir, isTs ? `${rel.slice(0, -'.ts'.length)}.js` : rel);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const text = ctx.readText(file);
      fs.writeFileSync(out, isTs ? ts.transpileModule(text, { fileName: file, compilerOptions: TRANSPILE }).outputText : text);
    }
    const loaded: unknown = await import(pathToFileURL(path.join(dir, 'index.js')).href);
    return { specs: isLoose(loaded) ? loaded['CORE_EVENT_SPECS'] : undefined, labels: isLoose(loaded) ? loaded['EVENT_TYPE_LABELS'] : undefined, exports: isLoose(loaded) ? loaded : {} };
  } catch (error) {
    // Expected failure: grammatical errors in the numeric code or errors in the import, report as a problem, not check for errors.
    return { error: messageOf(error) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// The first time each type name appears in the source file with a string (keys in the field file indicating the table).
function typeLocations(ctx: CheckContext, sources: readonly string[]): Map<string, Place> {
  const found = new Map<string, Place>();
  for (const file of sources.filter((f) => f.endsWith('.ts'))) {
    const text = ctx.readText(file);
    for (const match of text.matchAll(QUOTED_TYPE)) {
      const name = match[1] ?? '';
      if (!found.has(name)) found.set(name, { file, ...lineColAt(text, match.index + 1) });
    }
  }
  return found;
}

// - by shape Take Field Path (with catalog.ts Same: dot, end of paragraph [ ] is the number of array elements,* the value of any object with the key) -

function shapeOf(schema: unknown): Loose | undefined {
  return isLoose(schema) && isLoose(schema['shape']) ? schema['shape'] : undefined;
}

function unwrap(schema: unknown): unknown {
  let current = schema;
  for (let depth = 0; shapeOf(current)?.['kind'] === 'refine' && depth < 16; depth += 1) current = shapeOf(current)?.['base'];
  return current;
}

function alternatives(schema: unknown): unknown[] {
  if (isLoose(schema) && schema['name'] === 'ModelText') return [schema];
  const inner = shapeOf(unwrap(schema));
  const options = inner?.['kind'] === 'union' ? inner['options'] : undefined;
  return Array.isArray(options) ? options.flatMap(alternatives) : [schema];
}

function step(schema: unknown, segment: string): unknown[] {
  const shape = shapeOf(unwrap(schema));
  if (segment === '*') return shape?.['kind'] === 'record' ? alternatives(shape['value']) : [];
  const fields = shape?.['kind'] === 'object' ? shape['fields'] : undefined;
  const field = isLoose(fields) && Object.hasOwn(fields, segment) ? fields[segment] : undefined;
  return isLoose(field) ? alternatives(field['schema']) : [];
}

function schemasAt(payload: unknown, fieldPath: string): unknown[] {
  let current = alternatives(payload);
  for (const segment of fieldPath.split('.')) {
    const many = segment.endsWith('[]');
    current = current.flatMap((s) => step(s, many ? segment.slice(0, -2) : segment));
    if (many) current = current.flatMap((s) => {
      const shape = shapeOf(unwrap(s));
      return shape?.['kind'] === 'array' ? alternatives(shape['item']) : [];
    });
  }
  return current;
}

// - A type of description -

function inSet(value: unknown, allowed: ReadonlySet<unknown>): boolean {
  return allowed.has(value);
}

function listOf(value: unknown, allowed: ReadonlySet<unknown>, nonEmpty: boolean): boolean {
  return Array.isArray(value) && (!nonEmpty || value.length > 0) && value.every((item: unknown) => allowed.has(item));
}

function specProblems(spec: Loose, type: string, domains: ReadonlySet<string>, testLines: readonly string[]): string[] {
  const problems: string[] = [];
  const name = CORE_NAME.exec(type);
  if (type.startsWith('ext.')) problems.push('核心目录里不该有第三方类型，ext.* 由插件清单在安装时登记（01 第 5.1、5.2 节）');
  else if (name === null) problems.push('类型名要写成“领域.事情”，全部小写、单词之间用下划线（01 第 5.1 节）');
  else if (!domains.has(name[1] ?? '')) problems.push(`领域 ${name[1] ?? ''} 不在 01 第 3.1 节的领域表里`);
  const v = spec['v'];
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1) problems.push('v 要是正整数');
  if (!inSet(spec['owner'], OWNERS)) problems.push('归属章 owner 不是 01、02、03、04、05、06、08、09 之一');
  if (!listOf(spec['producers'], MODULES, true)) problems.push('产生者 producers 要是 01 第 2.5 节的模块名，至少一个');
  if (!listOf(spec['provenance'], PROVENANCE, true)) problems.push('来源性质 provenance 要是 observed、model、external 里的，至少一个');
  if (!listOf(spec['scope'], SCOPE_KEYS, false)) problems.push('必填关联 scope 只能是 rootTaskId、taskId、agentId、assignmentId');
  if (!inSet(spec['corr'], CORR)) problems.push('corr 要是 required、optional、none 之一');
  if (!inSet(spec['blobs'], BLOBS)) problems.push('blobs 要是 none、optional、required 之一');
  if (typeof spec['durable'] !== 'boolean') problems.push('durable 要写成 true 或 false');
  const payload = spec['payload'];
  const hasSchema = isLoose(payload) && typeof payload['check'] === 'function' && typeof shapeOf(payload)?.['kind'] === 'string';
  if (!hasSchema) problems.push('校验规则 payload 要是 protocol 的校验组合函数（有 check 与 shape）');
  const modelText = spec['modelText'];
  if (!Array.isArray(modelText) || !modelText.every((p: unknown) => typeof p === 'string')) problems.push('modelText 要是字段路径的数组');
  else if (hasSchema) {
    for (const fieldPath of modelText) {
      const found = schemasAt(payload, fieldPath);
      if (found.length === 0) problems.push(`modelText 的路径 ${fieldPath} 在校验规则里走不通`);
      else if (!found.some((s) => isLoose(s) && s['name'] === 'ModelText')) problems.push(`modelText 的路径 ${fieldPath} 在校验规则里不是 ModelText`);
    }
  }
  if (typeof v === 'number' && Number.isSafeInteger(v) && v > 1) {
    const upcast = spec['upcast'];
    for (let old = 1; old < v; old += 1) {
      if (!isLoose(upcast) || typeof upcast[String(old)] !== 'function') problems.push(`第 ${old} 版没有 upcast（01 第 5.3 节）`);
      const tag = new RegExp(`(?<![A-Za-z0-9_])v${old}(?![0-9])`);
      if (!testLines.some((line) => line.includes(type) && tag.test(line))) problems.push(`${TESTS} 里没有同时写着 ${type} 和 v${old} 的测试`);
    }
  }
  return problems;
}

// - Document side -

interface DocTables {
  names: Map<string, Place>; stopped: Set<string>; domains: Set<string> | undefined;
  labels: Map<string, { label: string; at: Place }>; labelProblems: { at: Place; message: string }[];
  values: { types: string[]; field: string; values: string[]; mentioned: string[]; at: Place }[];
}

// The brackets after the "Key Data" field: first ";" or "before "values/ values" are all added to the list of values, and the other brackets are notes.
// The values in the list must be in there; the values in the code are not missing, but the notes after the note mention.
const VALUE_NOTE = /`([A-Za-z_][\w.]*)`\??（([^（）]*)）/g;
const VALUE = /^[a-z][a-z0-9_]*$/;

function valueLists(cell: string): { field: string; values: string[]; mentioned: string[] }[] {
  const lists: { field: string; values: string[]; mentioned: string[] }[] = [];
  for (const m of cell.matchAll(VALUE_NOTE)) {
    const values = (m[2] ?? '').split(/[；，]/)[0]?.split('/').map((v) => v.replace(/`/g, '').trim()) ?? [];
    if (values.length >= 2 && values.every((v) => VALUE.test(v))) lists.push({ field: m[1] ?? '', values, mentioned: (m[2] ?? '').match(/[a-z][a-z0-9_]*/g) ?? [] });
  }
  return lists;
}

function cellsOf(line: string): string[] {
  return line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());
}

function readDocs(ctx: CheckContext, docs: readonly string[]): DocTables {
  const tables: DocTables = { names: new Map(), stopped: new Set(), domains: undefined, labels: new Map(), labelProblems: [], values: [] };
  for (const file of docs) {
    const lines = ctx.readText(file).split('\n');
    let header: string[] | undefined;
    lines.forEach((line, i) => {
      if (!line.startsWith('|')) {
        header = undefined;
        return;
      }
      const cells = cellsOf(line);
      if (header === undefined) {
        header = cells;
        if (file === DOMAIN_DOC && cells[0] === '领域' && cells.includes('主要产生模块')) tables.domains ??= new Set();
        return;
      }
      if (cells.every((cell) => /^:?-+:?$/.test(cell))) return;
      const first = cells[0] ?? '';
      const names = [...first.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
      if (file === DOMAIN_DOC && header[0] === '领域' && header.includes('主要产生模块')) {
        for (const domain of names) tables.domains?.add(domain);
        return;
      }
      const isTypeTable = header.some((cell) => cell.includes('类型')) && header.includes('产生者');
      if (!isTypeTable) return;
      const labelColumn = header.findIndex((cell) => cell.startsWith('中文名'));
      const rowAt: Place = { file, line: i + 1, col: 1 };
      const kept = names.filter((name) => !name.startsWith('ext.'));
      if (labelColumn > 0 && !first.includes('停用') && kept.length > 0) {
        const labels = (cells[labelColumn] ?? '').split(' / ').map((s) => s.trim());
        if (labels.length !== kept.length || labels.some((s) => s === '')) {
          tables.labelProblems.push({ at: rowAt, message: `中文名一格有 ${labels.filter((s) => s !== '').length} 个名字，第一列有 ${kept.length} 种类型（按“ / ”隔开、顺序一一对应）` });
        } else {
          kept.forEach((name, k) => { if (!tables.labels.has(name)) tables.labels.set(name, { label: labels[k] ?? '', at: rowAt }); });
        }
      }
      const valueColumn = header.indexOf('关键数据');
      if (file === DOMAIN_DOC && valueColumn > 0 && !first.includes('停用') && kept.length > 0) {
        for (const list of valueLists(cells[valueColumn] ?? '')) tables.values.push({ types: kept, ...list, at: rowAt });
      }
      for (const name of names) {
        if (name.startsWith('ext.')) continue;
        if (first.includes('停用')) tables.stopped.add(name);
        else if (!tables.names.has(name)) tables.names.set(name, { file, line: i + 1, col: line.indexOf(`\`${name}\``) + 2 });
      }
    });
  }
  return tables;
}

// Together,

async function run(ctx: CheckContext): Promise<RawFinding[]> {
  const all = ctx.allFiles();
  const sources = all.filter((f) => f.startsWith(SRC) && ((f.endsWith('.ts') && !f.endsWith('.d.ts')) || f.endsWith('.json')));
  const docs = all.filter((f) => f.startsWith(DOCS) && !f.slice(DOCS.length).includes('/') && f.endsWith('.md'));
  const related = [...sources, ...docs];
  const found: RawFinding[] = [];
  const add = (at: Place, message: string, hint: string): void => {
    found.push({ rule: RULE, ...at, message, hint, related });
  };
  const fallback: Place = { file: INDEX, line: 1, col: 1 };
  const tables = readDocs(ctx, docs);
  if (tables.domains === undefined) add({ file: DOMAIN_DOC, line: 1, col: 1 }, '找不到 01 第 3.1 节的领域表（表头：领域、管什么、归属章、主要产生模块）', '命名检查要按这张表认核心领域');
  const loaded = await loadSpecs(ctx, sources);
  if ('error' in loaded) {
    add(fallback, `导入事件目录失败：${loaded.error}`, '先让 packages/protocol 能编译、能导入（npm run build）');
    return found;
  }
  if (!Array.isArray(loaded.specs)) {
    add(fallback, 'packages/protocol 没有转出 CORE_EVENT_SPECS 数组', '在 src/index.ts 转出核心目录的说明（events/index.ts）');
    return found;
  }
  const where = typeLocations(ctx, sources);
  const testLines = all.filter((f) => f.startsWith(TESTS) && f.endsWith('.ts')).flatMap((f) => ctx.readText(f).split('\n'));
  const codeTypes = new Set<string>();
  for (const spec of loaded.specs) {
    const type = isLoose(spec) && typeof spec['type'] === 'string' ? spec['type'] : '';
    const at = where.get(type) ?? fallback;
    if (!isLoose(spec) || type === '') {
      add(at, '目录里有一项不是带 type 的说明对象', HINT_SPEC);
      continue;
    }
    if (codeTypes.has(type)) add(at, `${type} 重复登记`, HINT_SPEC);
    codeTypes.add(type);
    for (const problem of specProblems(spec, type, tables.domains ?? new Set(), testLines)) add(at, `${type}：${problem}`, HINT_SPEC);
  }
  for (const type of [...codeTypes].sort()) {
    if (!type.startsWith('ext.') && !tables.stopped.has(type) && !tables.names.has(type)) {
      add(where.get(type) ?? fallback, `${type} 登记在事件目录里，文档的事件类型表里没有`, HINT_CODE_ONLY);
    }
  }
  for (const [name, at] of [...tables.names].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!codeTypes.has(name)) add(at, `文档里有 ${name}，事件目录里没有`, HINT_DOC_ONLY);
  }
  checkLabels(tables, loaded.labels, codeTypes, fallback, add);
  checkValues(tables, loaded.specs, all.includes(OPEN_ITEMS) ? ctx.readText(OPEN_ITEMS) : undefined, add);
  if (all.includes(POLICY_DOC)) checkNameTables(ctx.readText(POLICY_DOC), loaded.exports, fallback, add);
  return found;
}

const HINT_VALUES = '取值由 01 第 3 节“关键数据”一列的括注定（Z-442）；改 packages/protocol/src/events/ 里那个字段的取值清单跟上，或先改文档';

// Fields by name: The layer is not looking for objects, arrays, keys, whatever objects, to take the shallowest layer.
function fieldsNamed(schema: unknown, name: string, depth = 0): unknown[] {
  if (depth > 8) return [];
  const inner = alternatives(schema).map((s) => shapeOf(unwrap(s)));
  const here = inner.flatMap((shape) => {
    const fields = shape?.['kind'] === 'object' ? shape['fields'] : undefined;
    const field = isLoose(fields) && Object.hasOwn(fields, name) ? fields[name] : undefined;
    return isLoose(field) ? [field['schema']] : [];
  });
  if (here.length > 0) return here;
  return inner.flatMap((shape) => {
    if (shape?.['kind'] === 'object' && isLoose(shape['fields'])) return Object.values(shape['fields']).flatMap((f) => (isLoose(f) ? fieldsNamed(f['schema'], name, depth + 1) : []));
    if (shape?.['kind'] === 'array') return fieldsNamed(shape['item'], name, depth + 1);
    if (shape?.['kind'] === 'record') return fieldsNamed(shape['value'], name, depth + 1);
    return [];
  });
}

function literalsOf(schema: unknown, into: Set<string>): void {
  for (const option of alternatives(schema)) {
    const shape = shapeOf(unwrap(option));
    if (shape?.['kind'] === 'literal' && typeof shape['value'] === 'string') into.add(shape['value']);
    else if (shape?.['kind'] === 'array') literalsOf(shape['item'], into);
  }
}

// 01 Section 3 "Key data" lists the fields to which the values are to be taken, as compared to the string of the field in the code.
// The registration that's not right for the moment is in.open-items.json, write an extra column for the entry "catalog": "type" < field" (location to-do tags in code as usual, check:placeholders What the hell?
function waivedValues(text: string | undefined): Map<string, { id: string; at: Place }> {
  const waived = new Map<string, { id: string; at: Place }>();
  if (text === undefined) return waived;
  const parsed = parseJsonObject(OPEN_ITEMS, text);
  if (!parsed.ok) return waived;
  const items = parsed.doc.value['items'];
  (Array.isArray(items) ? items : []).forEach((item: unknown, i) => {
    if (!isLoose(item) || typeof item['catalog'] !== 'string' || typeof item['id'] !== 'string') return;
    waived.set(item['catalog'], { id: item['id'], at: { file: OPEN_ITEMS, ...parsed.doc.positionOf(['items', i, 'catalog']) } });
  });
  return waived;
}

function checkValues(tables: DocTables, specs: readonly unknown[], openItems: string | undefined, add: (at: Place, message: string, hint: string) => void): void {
  const waived = waivedValues(openItems);
  const byType = new Map(specs.filter(isLoose).map((spec) => [spec['type'], spec['payload']]));
  for (const { types, field, values, mentioned, at } of tables.values) {
    let seen = false;
    for (const type of types) {
      if (!byType.has(type)) continue;
      let schemas: unknown[] = [byType.get(type)];
      for (const segment of field.split('.')) schemas = schemas.flatMap((s) => fieldsNamed(s, segment));
      if (schemas.length === 0) continue;
      seen = true;
      const code = new Set<string>();
      for (const schema of schemas) literalsOf(schema, code);
      const doc = new Set(mentioned);
      if (code.size === 0) {
        add(at, `${type} 的 ${field}：文档列了取值 ${values.join(' / ')}，代码里这个字段不是取值清单`, HINT_VALUES);
        continue;
      }
      const docOnly = values.filter((v) => !code.has(v));
      const codeOnly = [...code].filter((v) => !doc.has(v));
      if (docOnly.length + codeOnly.length === 0) continue;
      if (waived.delete(`${type} ${field}`)) continue;
      const diff = [docOnly.length > 0 ? `文档多 ${docOnly.join(' / ')}` : '', codeOnly.length > 0 ? `代码多 ${codeOnly.join(' / ')}` : ''].filter((d) => d !== '').join('，');
      add(at, `${type} 的 ${field}：文档写 ${values.join(' / ')}，代码是 ${[...code].join(' / ')}（${diff}）`, HINT_VALUES);
    }
    if (!seen && types.some((type) => byType.has(type))) add(at, `${types.join('、')} 的 ${field}：文档列了取值 ${values.join(' / ')}，代码里没有这个字段`, HINT_VALUES);
  }
  for (const [key, { id, at }] of waived) add(at, `条目 ${id} 登记的 ${key} 取值已对上，删掉这一条和它的标记`, HINT_VALUES);
}

const HINT_LABEL = '名字由 01 第 3 节的“中文名”一列定（Z-400）；改 packages/protocol/src/labels.ts 的 EVENT_TYPE_LABELS 跟上，或先改文档';

// 01 Section 3 "Chinese Name" column to the name list in the code: If the name is in the document, the type of code is compared to the type in the code.
function checkLabels(tables: DocTables, labels: unknown, codeTypes: ReadonlySet<string>, fallback: Place, add: (at: Place, message: string, hint: string) => void): void {
  for (const problem of tables.labelProblems) add(problem.at, problem.message, HINT_LABEL);
  if (tables.labels.size === 0) return;
  if (!isLoose(labels)) {
    add(fallback, 'packages/protocol 没有转出 EVENT_TYPE_LABELS（01 第 3 节有“中文名”一列）', '在 labels.ts 照这一列写完整的 Record<CoreEventType, string> 并从 index.ts 转出');
    return;
  }
  for (const [type, { label, at }] of tables.labels) {
    if (!codeTypes.has(type)) continue;
    const code = labels[type];
    if (code !== label) add(at, `${type} 的中文名：01 写的是“${label}”，EVENT_TYPE_LABELS 是${typeof code === 'string' ? `“${code}”` : '空的'}`, HINT_LABEL);
  }
}

const HINT_NAME_TABLE = '名字由 05 第 3.3 节的三张表定（Z-373、Z-407）；改 packages/protocol/src/labels.ts 跟上，或先改文档';

// 05 Three name lists for section 3.3 protocol It's...ACTION_CATEGORY_LABELS, RECOGNITION_LABELS, RULE_CODE_LABELS.
function checkNameTables(text: string, exports: Loose, fallback: Place, add: (at: Place, message: string, hint: string) => void): void {
  let table: { name: string; at: Place; seen: Set<string> } | undefined;
  const finish = (): void => {
    const code = table === undefined ? undefined : exports[table.name];
    if (table !== undefined && isLoose(code)) {
      for (const key of Object.keys(code)) if (!table.seen.has(key)) add(table.at, `${table.name} 有 ${key}，05 的表里没有`, HINT_NAME_TABLE);
    }
    table = undefined;
  };
  text.split('\n').forEach((line, i) => {
    if (!line.startsWith('|')) {
      finish();
      return;
    }
    const cells = cellsOf(line);
    const at: Place = { file: POLICY_DOC, line: i + 1, col: 1 };
    if (table === undefined) {
      const exported = NAME_TABLES[cells[0] ?? ''];
      if (exported !== undefined && cells.length === 4 && cells[1] === '中文名' && cells[2] === cells[0] && cells[3] === '中文名') {
        table = { name: exported, at, seen: new Set() };
        if (!isLoose(exports[exported])) add(fallback, `packages/protocol 没有转出 ${exported}（05 第 3.3 节有这张表）`, HINT_NAME_TABLE);
      }
      return;
    }
    if (cells.every((cell) => /^:?-+:?$/.test(cell))) return;
    const code = exports[table.name];
    for (const k of [0, 2]) {
      const key = /^`([^`]+)`$/.exec(cells[k] ?? '')?.[1];
      if (key === undefined) continue;
      table.seen.add(key);
      const name = (cells[k + 1] ?? '').replace(SOURCE_NOTE, '').trim();
      const value = isLoose(code) ? code[key] : undefined;
      if (isLoose(code) && value !== name) add(at, `${table.name} 的 ${key}：05 写的是“${name}”，代码里是${typeof value === 'string' ? `“${value}”` : '空的'}`, HINT_NAME_TABLE);
    }
  });
  finish();
}

export const check: CheckDefinition = { name: 'catalog', rules: [RULE], run };

if (import.meta.main) process.exitCode = await main(check);
