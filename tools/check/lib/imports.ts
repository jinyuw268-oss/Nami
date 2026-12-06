// Collect all imports from a source file and classify them to an indicator (11 Section 3.2)check:direction Use it.CR-04).
// Imported more than just writing import: export... from, import x = require () Development import (), require ( ) in type import ('x'),
// And three-slash commands// <reference types="node"/ > with lib="dom"They can be bypassed.tsconfig It's...types, lib (11 Section 2.1 ), so together.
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

// The area packages are all the same when they are @field/prefixed, and they recognize the "wrongly written package name" with it; the name of the package without @ is not judged.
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
