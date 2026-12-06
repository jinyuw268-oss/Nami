// check:purity (11) Section 3.2; Rules CR-09, E-03, E-11;00 Section 7.3 "Summary purity check": tools/check/purity.json The list of entries is in the table of contents.
// E-11 No reading clocks, no random count, no doing.I/O: Value does not appear on position Date, performance Timer, fetch, process, globalThis- The whole set. - No.Math.random;
// CR-09 References only protocol and contracts (No list directory available for relative path)for...in, Object.keys The results of the category are immediately sequenced;
// E-03 Do not read model text:.modelText,['modelText'"", deconstructed modelText (by type of investigation)check:modeltext No immunity.
// Read only writing, without asking type: attribute, declared name, type of place no more; local variables give these global names, which should not be called in the pure function.
import path from 'node:path';
import ts from 'typescript';
import { lineColAt } from './lib/files.js';
import { classifySpecifier, collectImports } from './lib/imports.js';
import { isRecord, parseJsonObject } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';
import { listWorkspaces } from './lib/workspace.js';

export const PURITY_LIST = 'tools/check/purity.json';
const SCRIPT = /\.(?:ts|tsx|mts|cts)$/;
const ALLOWED_PACKAGE_DIRS: readonly string[] = ['packages/protocol', 'packages/contracts'];
const IMPURE_GLOBALS: ReadonlySet<string> = new Set([
  'Date', 'performance', 'setTimeout', 'setInterval', 'setImmediate', 'clearTimeout', 'clearInterval', 'clearImmediate', 'queueMicrotask',
  'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'fetch', 'XMLHttpRequest', 'WebSocket',
  'EventSource', 'process', 'globalThis', 'self', 'window', 'global', 'crypto', 'console', 'navigator', 'location', 'localStorage',
  'sessionStorage', 'indexedDB', 'caches', 'importScripts', 'postMessage',
]);
const KEY_LISTERS: ReadonlyMap<string, readonly string[]> = new Map([
  ['Object', ['keys', 'values', 'entries', 'getOwnPropertyNames', 'getOwnPropertySymbols']],
  ['Reflect', ['ownKeys']],
]);
const MODEL_TEXT = 'modelText';

const HINT_E11 = '推算与判定是纯函数：时间、随机数、外部数据都由事件或参数带进来，不在规则里取（01 第 7.5 节；11 第 2.2 节 CR-09）';
const HINT_IMPORT = '这些目录只引用 protocol、contracts 和清单目录里的文件；要用别的，改由参数传入（11 第 2.2 节 CR-09）';
const HINT_ORDER = '先按键排序再遍历：Object.keys(x).sort()，或 Object.entries(x).sort(按键比较)（01 第 7.5 节第 2 条）';
const HINT_E03 = '推算与判定只能整体转交 ModelText，判断改用事件和结构化字段（00 E-03；01 第 7.3 节）';

interface Scope { dirs: readonly string[]; names: ReadonlySet<string>; allowed: ReadonlySet<string> }

function isClassExtends(node: ts.ExpressionWithTypeArguments): boolean {
  const clause = node.parent;
  return ts.isHeritageClause(clause) && clause.token === ts.SyntaxKind.ExtendsKeyword && (ts.isClassDeclaration(clause.parent) || ts.isClassExpression(clause.parent));
}

function inTypePosition(node: ts.Node): boolean {
  for (let current: ts.Node = node; !ts.isSourceFile(current); current = current.parent) {
    if (ts.isExpressionWithTypeArguments(current)) return !isClassExtends(current);
    if (ts.isTypeNode(current)) return true;
  }
  return false;
}

// Is this identifier not "take a value": attribute name, declared name, imported exported name, label, type location, none of which is on it.
function isValueReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.name !== node;
  if (ts.isQualifiedName(parent) || ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return false;
  if (ts.isBindingElement(parent)) return parent.name !== node && parent.propertyName !== node;
  if (
    ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent) ||
    ts.isMethodSignature(parent) || ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent) || ts.isEnumMember(parent) ||
    ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent) ||
    ts.isClassDeclaration(parent) || ts.isClassExpression(parent) || ts.isInterfaceDeclaration(parent) || ts.isTypeAliasDeclaration(parent) ||
    ts.isEnumDeclaration(parent) || ts.isModuleDeclaration(parent) || ts.isTypeParameterDeclaration(parent) || ts.isImportClause(parent) ||
    ts.isNamespaceImport(parent) || ts.isImportEqualsDeclaration(parent) || ts.isNamespaceExport(parent)
  ) {
    if (parent.name === node) return false;
  }
  return !inTypePosition(node);
}

// Object.keys (x Whether the results of the category follow the order of results (...)sort (...),.toSorted (...) or just take.length;buttons can be separated between, as, satisfies.
function sortedRightAfter(call: ts.CallExpression): boolean {
  let outer: ts.Node = call;
  while (ts.isParenthesizedExpression(outer.parent) || ts.isAsExpression(outer.parent) || ts.isSatisfiesExpression(outer.parent)) outer = outer.parent;
  const use = outer.parent;
  if (!ts.isPropertyAccessExpression(use) || use.expression !== outer) return false;
  if (use.name.text === 'length') return true;
  return (use.name.text === 'sort' || use.name.text === 'toSorted') && ts.isCallExpression(use.parent) && use.parent.expression === use;
}

function nameText(name: ts.Node | undefined): string | undefined {
  return name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined;
}

// Object font is not the left of the deconstructive value: ({)modelText } = s), for ({ modelText } of list).
function isAssignmentTarget(literal: ts.ObjectLiteralExpression): boolean {
  let current: ts.Node = literal;
  while (
    ts.isParenthesizedExpression(current.parent) || ts.isArrayLiteralExpression(current.parent) || ts.isSpreadElement(current.parent) ||
    ts.isSpreadAssignment(current.parent) || ts.isShorthandPropertyAssignment(current.parent) ||
    (ts.isPropertyAssignment(current.parent) && current.parent.initializer === current) || ts.isObjectLiteralExpression(current.parent)
  ) current = current.parent;
  const parent = current.parent;
  if (ts.isBinaryExpression(parent)) return parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.left === current;
  return (ts.isForOfStatement(parent) || ts.isForInStatement(parent)) && parent.initializer === current;
}

export function checkPureSource(file: string, text: string, scope: Scope): RawFinding[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: RawFinding[] = [];
  const add = (node: ts.Node, rule: 'CR-09' | 'E-03' | 'E-11', message: string, hint: string): void => {
    found.push({ rule, file, ...lineColAt(text, node.getStart(source)), message, hint });
  };
  const addAt = (at: { line: number; col: number }, message: string): void => {
    found.push({ rule: 'CR-09', file, ...at, message, hint: HINT_IMPORT });
  };

  for (const ref of collectImports(file, text)) {
    const at = { line: ref.line, col: ref.col };
    if (ref.kind !== 'module') {
      addAt(at, `用三斜线指令引进了 ${ref.kind === 'types' ? '类型包' : '标准库'} ${ref.specifier}`);
      continue;
    }
    const target = classifySpecifier(ref.specifier, scope.names);
    if (target.kind === 'relative') {
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), ref.specifier));
      if (!scope.dirs.some((dir) => resolved.startsWith(dir))) addAt(at, `相对路径 ${ref.specifier} 引到了清单目录之外：${resolved}`);
    } else if (target.kind === 'builtin') {
      addAt(at, `引用了 Node 内置模块 ${ref.specifier}`);
    } else if (target.kind !== 'workspace' || !scope.allowed.has(target.name)) {
      addAt(at, `引用了 protocol、contracts 以外的包 ${ref.specifier}`);
    }
  }

  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && isValueReference(node)) {
      if (IMPURE_GLOBALS.has(node.text)) add(node, 'E-11', `用了 ${node.text}：时钟、随机数或 I/O`, HINT_E11);
      else if (node.text === 'Math') {
        const parent = node.parent;
        if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
          if (parent.name.text === 'random') add(node, 'E-11', '用了 Math.random', HINT_E11);
        } else if (ts.isElementAccessExpression(parent) && parent.expression === node) {
          const key = parent.argumentExpression;
          if (!ts.isStringLiteralLike(key) || key.text === 'random') add(node, 'E-11', '按键取 Math 的成员，可能就是 Math.random', HINT_E11);
        } else {
          add(node, 'E-11', '把整个 Math 当值用（解构、传出去），Math.random 会逃过检查', HINT_E11);
        }
      }
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && KEY_LISTERS.get(node.expression.text)?.includes(node.name.text) === true) {
      const name = `${node.expression.text}.${node.name.text}`;
      const call = node.parent;
      if (!ts.isCallExpression(call) || call.expression !== node) add(node, 'CR-09', `把 ${name} 当值用，结果的顺序没人管`, HINT_ORDER);
      else if (!sortedRightAfter(call)) add(node, 'CR-09', `${name}(…) 的结果没有先排序`, HINT_ORDER);
    }
    if (ts.isForInStatement(node)) add(node, 'CR-09', '用 for…in 遍历对象，顺序不定', HINT_ORDER);
    if (ts.isPropertyAccessExpression(node) && node.name.text === MODEL_TEXT) add(node.name, 'E-03', '读了 .modelText', HINT_E03);
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === MODEL_TEXT) {
      add(node.argumentExpression, 'E-03', "读了 ['modelText']", HINT_E03);
    }
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent) && nameText(node.propertyName ?? node.name) === MODEL_TEXT) {
      add(node, 'E-03', '解构出了 modelText', HINT_E03);
    }
    if ((ts.isShorthandPropertyAssignment(node) || ts.isPropertyAssignment(node)) && nameText(node.name) === MODEL_TEXT && isAssignmentTarget(node.parent)) {
      add(node, 'E-03', '用解构赋值取出了 modelText', HINT_E03);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

// Read list: {)"dirs": [{ "dir", "ref" }] }; dir At the end of / Dropped in a workspace package src/It's not wrong.
function loadDirs(ctx: CheckContext, found: RawFinding[]): string[] {
  const complain = (at: { line: number; col: number }, message: string, hint: string): void => {
    found.push({ rule: 'CR-09', file: PURITY_LIST, ...at, message, hint });
  };
  if (!ctx.allFiles().includes(PURITY_LIST)) {
    complain({ line: 1, col: 1 }, `没有 ${PURITY_LIST}`, '建这个文件：{ "dirs": [{ "dir": "packages/projection/src/", "ref": "<章节>" }] }（11 第 3.2 节）');
    return [];
  }
  const parsed = parseJsonObject(PURITY_LIST, ctx.readText(PURITY_LIST));
  if (!parsed.ok) {
    complain(parsed, `不是合法的 JSON：${parsed.message}`, '改成合法的 JSON');
    return [];
  }
  const list = parsed.doc.value['dirs'];
  if (!Array.isArray(list) || list.length === 0) {
    complain({ line: 1, col: 1 }, '要有非空的 dirs 数组；空清单等于什么都不查', '照 11 第 3.2 节写上要查的目录');
    return [];
  }
  const packageDirs = listWorkspaces(ctx.root).map((pkg) => pkg.dir).filter((dir) => dir.startsWith('packages/'));
  const dirs: string[] = [];
  list.forEach((entry: unknown, i) => {
    const at = parsed.doc.positionOf(['dirs', i]);
    const dir = isRecord(entry) ? entry['dir'] : undefined;
    const ref = isRecord(entry) ? entry['ref'] : undefined;
    if (typeof dir !== 'string' || !dir.endsWith('/') || typeof ref !== 'string' || ref === '') {
      complain(at, `第 ${i + 1} 条要有以 / 结尾的 dir 和非空的 ref`, '补全这一条：dir 是目录（以 / 结尾），ref 是出处（章节或台账号）');
    } else if (!packageDirs.some((pkg) => dir.startsWith(`${pkg}/src/`))) {
      complain(at, `${dir} 不在任何工作区包的 src/ 下`, '写成 packages/<包>/src/ 下的目录；包名写错了就改');
    } else {
      dirs.push(dir);
    }
  });
  return dirs;
}

export const check: CheckDefinition = {
  name: 'purity',
  rules: ['CR-09', 'E-03', 'E-11'],
  run(ctx) {
    const found: RawFinding[] = [];
    const dirs = loadDirs(ctx, found);
    if (dirs.length === 0) return found;
    const workspaces = listWorkspaces(ctx.root);
    const scope: Scope = {
      dirs,
      names: new Set(workspaces.map((pkg) => pkg.name)),
      allowed: new Set(workspaces.filter((pkg) => ALLOWED_PACKAGE_DIRS.includes(pkg.dir)).map((pkg) => pkg.name)),
    };
    for (const file of ctx.files) {
      if (SCRIPT.test(file) && !file.endsWith('.d.ts') && dirs.some((dir) => file.startsWith(dir))) found.push(...checkPureSource(file, ctx.readText(file), scope));
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
