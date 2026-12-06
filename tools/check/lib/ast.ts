// Small tool shared by Grammar Tree Check (11 § 3.1 "Accomplishments": only TypeScript Compiler interface: decomposition, positioning, routing, comment, child_process and crypto..the import binding.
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

// attribute name for property access or bracketed string access;other writing to undefined.
export function memberName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return undefined;
}

export function memberTarget(node: ts.Node): ts.Expression | undefined {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) ? node.expression : undefined;
}

export interface Comment { pos: number; end: number; text: string }

// All the notes in the file. Take the comment range by mark, so the template string, the text that looks like the comment, will not be included.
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
  // Name import: Local name import { exec as run♪ Remember ♪run → exec)
  named: Map<string, string>;
  // Default import or import * as: Local name
  namespaces: Set<string>;
  // Import the node where the description is, and locate the rule for reporting at the importing location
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

// Called by child_process; or the namespace imported by the name of the undefined.
export function calledFunction(callee: ts.Expression, bindings: ModuleBindings): string | undefined {
  const target = stripParens(callee);
  if (ts.isIdentifier(target)) return bindings.named.get(target.text);
  const owner = memberTarget(target);
  const name = memberName(target);
  return owner !== undefined && name !== undefined && ts.isIdentifier(owner) && bindings.namespaces.has(owner.text) ? name : undefined;
}
