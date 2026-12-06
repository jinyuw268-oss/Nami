// 语法树检查共用的小工具（11 第 3.1 节“实现手段”：只用 TypeScript 编译器接口）：解析、定位、遍历、注释、child_process 与 crypto 的导入绑定。
import path from 'node:path';
import ts from 'typescript';

export const SCOPE = ['packages/', 'tools/'];
const TS_FILE = /\.(?:ts|tsx|mts|cts)$/;

export function isTsFile(file: string): boolean {
  return TS_FILE.test(file);
}

function scriptKind(file: string): ts.ScriptKind {
  return path.extname(file).toLowerCase() === '.tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
}

export function parseSource(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
}

export interface Place { line: number; col: number }

export function placeOf(source: ts.SourceFile, pos: number): Place {
  const at = source.getLineAndCharacterOfPosition(pos);
  return { line: at.line + 1, col: at.character + 1 };
}

export function startOf(source: ts.SourceFile, node: ts.Node): Place {
  return placeOf(source, node.getStart(source));
}

export function visit(root: ts.Node, fn: (node: ts.Node) => void): void {
  const walk = (node: ts.Node): void => {
    fn(node);
    ts.forEachChild(node, walk);
  };
  walk(root);
}

export function stripParens(expr: ts.Expression): ts.Expression {
  let current = expr;
  while (ts.isParenthesizedExpression(current)) current = current.expression;
  return current;
}

// 属性访问或方括号字符串访问的属性名；别的写法给 undefined。
export function memberName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return undefined;
}

export function memberTarget(node: ts.Node): ts.Expression | undefined {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) ? node.expression : undefined;
}

export interface Comment { pos: number; end: number; text: string }

// 文件里的全部注释。逐个记号取前后的注释范围，所以模板字符串、正则里长得像注释的文字不会算进来。
export function comments(source: ts.SourceFile): Comment[] {
  const seen = new Map<number, Comment>();
  const text = source.text;
  const take = (ranges: readonly ts.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) seen.set(range.pos, { pos: range.pos, end: range.end, text: text.slice(range.pos, range.end) });
  };
  const walk = (node: ts.Node): void => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const children = node.getChildren(source);
    if (children.length === 0) {
      take(ts.getLeadingCommentRanges(text, node.getFullStart()));
      take(ts.getTrailingCommentRanges(text, node.getFullStart()));
      return;
    }
    for (const child of children) walk(child);
  };
  walk(source);
  return [...seen.values()].sort((a, b) => a.pos - b.pos);
}

const CHILD_PROCESS = new Set(['node:child_process', 'child_process']);
const CRYPTO = new Set(['node:crypto', 'crypto']);

export interface ModuleBindings {
  // 具名导入：本地名 → 导入名（import { exec as run } 记 run → exec）
  named: Map<string, string>;
  // 默认导入或 import * as：本地名
  namespaces: Set<string>;
  // 导入说明符所在的节点，给“导入处就报”的规则定位
  specifiers: { local: string; imported: string; node: ts.Node }[];
}

function bindingsOf(source: ts.SourceFile, modules: ReadonlySet<string>): ModuleBindings {
  const found: ModuleBindings = { named: new Map(), namespaces: new Set(), specifiers: [] };
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteralLike(statement.moduleSpecifier) || !modules.has(statement.moduleSpecifier.text)) continue;
    const clause = statement.importClause;
    if (clause === undefined) continue;
    if (clause.name !== undefined) found.namespaces.add(clause.name.text);
    const bindings = clause.namedBindings;
    if (bindings === undefined) continue;
    if (ts.isNamespaceImport(bindings)) {
      found.namespaces.add(bindings.name.text);
      continue;
    }
    for (const element of bindings.elements) {
      const imported = (element.propertyName ?? element.name).text;
      found.named.set(element.name.text, imported);
      found.specifiers.push({ local: element.name.text, imported, node: element });
    }
  }
  return found;
}

export function childProcessBindings(source: ts.SourceFile): ModuleBindings {
  return bindingsOf(source, CHILD_PROCESS);
}

export function cryptoBindings(source: ts.SourceFile): ModuleBindings {
  return bindingsOf(source, CRYPTO);
}

// 调用的是 child_process 里的哪个函数（具名导入或经默认、命名空间导入）；不是就给 undefined。
export function calledFunction(callee: ts.Expression, bindings: ModuleBindings): string | undefined {
  const target = stripParens(callee);
  if (ts.isIdentifier(target)) return bindings.named.get(target.text);
  const owner = memberTarget(target);
  const name = memberName(target);
  return owner !== undefined && name !== undefined && ts.isIdentifier(owner) && bindings.namespaces.has(owner.text) ? name : undefined;
}
