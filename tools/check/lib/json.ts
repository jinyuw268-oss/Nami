// 工具读 JSON 一律经这里：CR-03 只许 protocol 里用 JSON.parse，这里改用 TypeScript 的 JSON 解析接口，
// 顺带能给出属性所在的行列、能读带注释的 tsconfig。读出来是 unknown，用的地方再收窄。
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

// 根必须是对象；语法错、根不是对象都返回 ok: false 和出错的行列。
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

// 读 root 下的 JSON 文件；读不出就抛错（调用方当作脚本自己的错误）。
export function readJsonFile(root: string, file: string): JsonDoc {
  const result = parseJsonObject(file, fs.readFileSync(path.join(root, file), 'utf8'));
  if (!result.ok) throw new Error(`${file}:${result.line}:${result.col} 不是合法的 JSON 对象：${result.message}`);
  return result.doc;
}
