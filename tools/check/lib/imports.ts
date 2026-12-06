// 收集一个源文件里的全部导入，并给说明符分类（11 第 3.2 节 check:direction 用，CR-04）。
// 导入的写法不止 import：export … from、import x = require()、动态 import()、require()、类型里的 import('x')，
// 还有三斜线指令 /// <reference types="node" /> 与 lib="dom"，它们能绕开 tsconfig 的 types、lib（11 第 2.1 节），所以一并收。
import { builtinModules } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import { lineColAt } from './files.js';

export interface ImportRef { specifier: string; line: number; col: number; kind: 'module' | 'types' | 'lib' }
export type SpecifierKind =
  | { kind: 'relative' }
  | { kind: 'workspace'; name: string; deep: boolean }
  | { kind: 'unknown-workspace'; name: string }
  | { kind: 'builtin' }
  | { kind: 'external'; name: string };

function scriptKind(file: string): ts.ScriptKind {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.tsx') return ts.ScriptKind.TSX;
  return ext === '.js' || ext === '.mjs' || ext === '.cjs' ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

export function collectImports(file: string, text: string): ImportRef[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
  const found: { ref: ImportRef; at: number }[] = [];
  const add = (specifier: string, at: number, kind: ImportRef['kind']): void => {
    found.push({ ref: { specifier, ...lineColAt(text, at), kind }, at });
  };
  const addLiteral = (node: ts.Node | undefined): void => {
    if (node !== undefined && ts.isStringLiteralLike(node)) add(node.text, node.getStart(source), 'module');
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) addLiteral(node.moduleSpecifier);
    else if (ts.isExportDeclaration(node)) addLiteral(node.moduleSpecifier);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) addLiteral(node.moduleReference.expression);
    else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require')) addLiteral(node.arguments[0]);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      addLiteral(node.argument.literal);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  for (const directive of source.typeReferenceDirectives) add(directive.fileName, directive.pos, 'types');
  for (const directive of source.libReferenceDirectives) add(directive.fileName, directive.pos, 'lib');
  return found.sort((a, b) => a.at - b.at).map((item) => item.ref);
}

// 工作区包名都带同一个 @作用域/ 前缀时，用它认出“写错的包名”；没有带 @ 的包名就不判断。
function workspaceScope(names: ReadonlySet<string>): string | undefined {
  for (const name of names) {
    if (name.startsWith('@') && name.includes('/')) return name.slice(0, name.indexOf('/') + 1);
  }
  return undefined;
}

function packageNameOf(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier);
}

const BUILTINS: ReadonlySet<string> = new Set(builtinModules);

function isBuiltin(specifier: string): boolean {
  return specifier.startsWith('node:') || BUILTINS.has(specifier) || BUILTINS.has(specifier.split('/')[0] ?? specifier);
}

export function classifySpecifier(specifier: string, workspaceNames: ReadonlySet<string>): SpecifierKind {
  if (specifier === '.' || specifier === '..' || specifier.startsWith('./') || specifier.startsWith('../')) return { kind: 'relative' };
  if (isBuiltin(specifier)) return { kind: 'builtin' };
  const name = packageNameOf(specifier);
  if (workspaceNames.has(name)) return { kind: 'workspace', name, deep: specifier !== name };
  const scope = workspaceScope(workspaceNames);
  if (scope !== undefined && specifier.startsWith(scope)) return { kind: 'unknown-workspace', name };
  return { kind: 'external', name };
}
