// Tool Read JSON All right, all right.CR-03 Only protocol Inline JSON.parse Here, change it.TypeScript It's...JSON The Quest is a new one.
// Row where the attribute is given,Reads with an annotated note. tsconfig It's a reading.unknown Use the place to narrow it.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { lineColAt } from './files.js';

export type JsonRecord = { [key: string]: unknown };
export interface JsonPosition { line: number; col: number }
export interface JsonDoc { file: string; text: string; value: JsonRecord; positionOf(at: readonly (string | number)[]): JsonPosition }
export type JsonResult = { ok: true; doc: JsonDoc } | { ok: false; message: string; line: number; col: number };

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function propertyName(property: ts.PropertyAssignment): string | undefined {
  const name = property.name;
  return ts.isStringLiteral(name) || ts.isIdentifier(name) || ts.isNumericLiteral(name) ? name.text : undefined;
}

function positionIn(source: ts.JsonSourceFile, text: string, at: readonly (string | number)[]): JsonPosition {
  let node: ts.Expression | undefined = source.statements[0]?.expression;
  let best: ts.Node | undefined;
  for (const key of at) {
    if (node === undefined) break;
    if (typeof key === 'string' && ts.isObjectLiteralExpression(node)) {
      const property = node.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && propertyName(p) === key);
      if (property === undefined) break;
      best = property.name;
      node = property.initializer;
    } else if (typeof key === 'number' && ts.isArrayLiteralExpression(node)) {
      const element = node.elements[key];
      if (element === undefined) break;
      best = element;
      node = element;
    } else {
      break;
    }
  }
  return best === undefined ? { line: 1, col: 1 } : lineColAt(text, best.getStart(source));
}

// Root must be the object; grammatical error, root not the object returns ok: false And the wrong line.
export function parseJsonObject(file: string, text: string): JsonResult {
  const parsed = ts.parseConfigFileTextToJson(file, text);
  if (parsed.error !== undefined) {
    const { line, col } = lineColAt(text, parsed.error.start ?? 0);
    return { ok: false, message: ts.flattenDiagnosticMessageText(parsed.error.messageText, ' '), line, col };
  }
  const value: unknown = parsed.config;
  if (!isRecord(value)) return { ok: false, message: '根不是对象', line: 1, col: 1 };
  let source: ts.JsonSourceFile | undefined;
  const doc: JsonDoc = {
    file,
    text,
    value,
    positionOf(at) {
      source ??= ts.parseJsonText(file, text);
      return positionIn(source, text, at);
    },
  };
  return { ok: true, doc };
}

// Read it.root Down JSON File; error if you cannot read.
export function readJsonFile(root: string, file: string): JsonDoc {
  const result = parseJsonObject(file, fs.readFileSync(path.join(root, file), 'utf8'));
  if (!result.ok) throw new Error(`${file}:${result.line}:${result.col} 不是合法的 JSON 对象：${result.message}`);
  return result.doc;
}
