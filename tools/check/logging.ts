// check:logging（11 第 3.2 节；规则 CR-13；10 SR-79）：packages/ 下的 .ts、.tsx、.mts、.cts（含 test/）：
// 1 不用 console：名字 console 指向全局的就报（经 globalThis、window、self、global 取，解构也算）；自己起名叫 console 的变量不报。
// 2 交给日志方法的参数里不放整个请求头、请求对象、鉴权头、cookie：标识符或成员取值的最后一段是 headers、rawHeaders、req、request、
//   authorization、cookie、cookies，或 .get('authorization') 一类（不分大小写）。往参数里的对象字面量、数组、展开、模板字符串、拼接、
//   条件表达式、函数调用的参数（JSON.stringify(req)）里找；取其中一项（headers['user-agent']、req.url）不报。
// 3 交给日志方法的参数里不放 computer.input 的请求体：名为 body 的值，或类型含 ForwardedInput 的表达式（06 第 5.6 节）。
// “日志方法”：Logger 定下的是 debug、info、warn、error（P1-13，kernel 的 createLogger），另认 trace、fatal、log 防别的写法，
// 接收者是名为 log、logger 的标识符或成员（ctx.log.info），或类型名为 Logger。豁免：tools/check/allow/logging.json（现在没有，加条目要架构师同意）。
import ts from 'typescript';
import { isTsFile, startOf, visit } from './lib/ast.js';
import { underAny } from './lib/files.js';
import { analyse } from './lib/program.js';
import type { CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const RULE = 'CR-13';
const SCOPE = ['packages/'];
const LOG_METHODS: ReadonlySet<string> = new Set(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'log']);
const LOGGER_NAMES: ReadonlySet<string> = new Set(['log', 'logger']);
const SENSITIVE: ReadonlySet<string> = new Set(['headers', 'rawheaders', 'req', 'request', 'authorization', 'cookie', 'cookies']);
const MAX_DEPTH = 8;

const HINT_CONSOLE = 'packages/ 里的日志只经 Logger（02 的 PluginContext.log）；界面用 ui 自己的日志包装（07 第 2 节）';
const HINT_SENSITIVE = '只记需要的一项（方法、路径、状态码），不记整个请求头、请求对象、鉴权头和 cookie（08 第 1.1 节）';
const HINT_BODY = 'computer.input 的请求体（转发的按键、文字）不进日志（10 SR-79；06 第 5.6 节）';

// 标识符、成员取值、字面量键的元素取值的最后一段名字。
function lastName(expr: ts.Expression): string | undefined {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  if (ts.isElementAccessExpression(expr) && ts.isStringLiteralLike(expr.argumentExpression)) return expr.argumentExpression.text;
  return undefined;
}

function unwrapExpr(expr: ts.Expression): ts.Expression {
  let current = expr;
  while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isNonNullExpression(current)
    || ts.isTypeAssertionExpression(current) || ts.isAwaitExpression(current)) current = current.expression;
  return current;
}

function typeNamed(checker: ts.TypeChecker, type: ts.Type, name: string, depth = 0, seen: Set<ts.Type> = new Set()): boolean {
  if (depth > MAX_DEPTH || seen.has(type)) return false;
  seen.add(type);
  if ((type.aliasSymbol ?? type.getSymbol())?.getName() === name) return true;
  if (type.isUnionOrIntersection()) return type.types.some((part) => typeNamed(checker, part, name, depth + 1, seen));
  if ((type.flags & ts.TypeFlags.Object) === 0 || type.getCallSignatures().length > 0) return false;
  if (checker.isArrayType(type) || checker.isTupleType(type)) return checker.getTypeArguments(type as ts.TypeReference).some((arg) => typeNamed(checker, arg, name, depth + 1, seen));
  if (checker.getIndexInfosOfType(type).some((info) => typeNamed(checker, info.type, name, depth + 1, seen))) return true;
  return checker.getPropertiesOfType(type).some((property) => typeNamed(checker, checker.getTypeOfSymbol(property), name, depth + 1, seen));
}

function isLogCall(checker: ts.TypeChecker, call: ts.CallExpression): boolean {
  const callee = unwrapExpr(call.expression);
  if (!ts.isPropertyAccessExpression(callee) || !LOG_METHODS.has(callee.name.text)) return false;
  const receiver = unwrapExpr(callee.expression);
  const name = lastName(receiver);
  if (name !== undefined && LOGGER_NAMES.has(name)) return true;
  const type = checker.getTypeAtLocation(receiver);
  return (type.aliasSymbol ?? type.getSymbol())?.getName() === 'Logger';
}

type Leak = { node: ts.Node; message: string; hint: string };

// 参数里往下找：对象字面量的值、数组元素、展开、模板字符串、拼接与条件的两边、函数调用的参数；成员取值不往里找（那是取其中一项）。
function leaks(checker: ts.TypeChecker, expr: ts.Expression, found: Leak[], depth = 0): void {
  if (depth > MAX_DEPTH) return;
  const e = unwrapExpr(expr);
  const next = (child: ts.Expression): void => leaks(checker, child, found, depth + 1);
  if (ts.isObjectLiteralExpression(e)) {
    for (const property of e.properties) {
      if (ts.isPropertyAssignment(property)) next(property.initializer);
      else if (ts.isShorthandPropertyAssignment(property)) next(property.name);
      else if (ts.isSpreadAssignment(property)) next(property.expression);
    }
    return;
  }
  if (ts.isArrayLiteralExpression(e)) return e.elements.forEach(next);
  if (ts.isSpreadElement(e)) return next(e.expression);
  if (ts.isTemplateExpression(e)) return e.templateSpans.forEach((span) => next(span.expression));
  if (ts.isBinaryExpression(e)) return [e.left, e.right].forEach(next);
  if (ts.isConditionalExpression(e)) return [e.whenTrue, e.whenFalse].forEach(next);
  if (ts.isCallExpression(e)) {
    const callee = unwrapExpr(e.expression);
    const [first] = e.arguments;
    const key = first !== undefined && ts.isStringLiteralLike(first) ? first.text.toLowerCase() : undefined;
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'get' && key !== undefined && SENSITIVE.has(key)) {
      found.push({ node: e, message: `把 ${key} 请求头交给了日志方法`, hint: HINT_SENSITIVE });
      return;
    }
    return e.arguments.forEach(next);
  }
  const name = lastName(e);
  if (name !== undefined && SENSITIVE.has(name.toLowerCase())) found.push({ node: e, message: `把整个 ${name} 交给了日志方法`, hint: HINT_SENSITIVE });
  else if (name === 'body') found.push({ node: e, message: '把请求体 body 交给了日志方法', hint: HINT_BODY });
  else if (name !== undefined && typeNamed(checker, checker.getTypeAtLocation(e), 'ForwardedInput')) {
    found.push({ node: e, message: '把类型含 ForwardedInput 的值交给了日志方法', hint: HINT_BODY });
  }
}

export const check: CheckDefinition = {
  name: 'logging',
  rules: [RULE],
  allow: true,
  run(ctx) {
    const { program, checker, sourceOf } = analyse(ctx, SCOPE);
    // 名字指向的是不是全局（语言自带或 @types 里的声明），而不是项目里自己的变量。
    const isGlobal = (node: ts.Identifier): boolean => {
      const declarations = checker.getSymbolAtLocation(node)?.declarations ?? [];
      return declarations.length > 0 && declarations.every((declaration) => {
        const file = declaration.getSourceFile();
        return program.isSourceFileDefaultLibrary(file) || program.isSourceFileFromExternalLibrary(file) || file.fileName.includes('/node_modules/');
      });
    };
    const found: RawFinding[] = [];
    for (const file of ctx.files) {
      const source = underAny(file, SCOPE) && isTsFile(file) ? sourceOf(file) : undefined;
      if (source === undefined) continue;
      const add = (node: ts.Node, message: string, hint: string): void => {
        found.push({ rule: RULE, file, ...startOf(source, node), message, hint });
      };
      visit(source, (node) => {
        if (ts.isIdentifier(node) && node.text === 'console' && isGlobal(node)) add(node, '用了 console', HINT_CONSOLE);
        if (!ts.isCallExpression(node) || !isLogCall(checker, node)) return;
        const leaked: Leak[] = [];
        for (const argument of node.arguments) leaks(checker, argument, leaked);
        for (const leak of leaked) add(leak.node, leak.message, leak.hint);
      });
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
