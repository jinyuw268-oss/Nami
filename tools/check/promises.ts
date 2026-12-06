// check:promises（11 第 3.2 节，CR-07）：每个异步调用要么 await、要么返回、要么写 void，不悬空。
// 用类型检查器找“类型是 Promise（有可调用的 then）、却作为表达式语句丢在那里”的表达式，
// 也看 && || ?? ?: 逗号两边的操作数；把 async 回调交给 forEach（它不等回调）也报。
// 不报：赋值保存、await、void、node:test 的顶层调用（test、describe、it 及其 skip、only、todo 一类属性，返回 Promise 但本来就不用 await；
// t.test() 这样的子测试要 await，照报）。
// void 后面是 Promise 的，要写原因（CR-07）：这个 void 表达式占的某一行里有注释，或紧挨着的上一行是只有注释的一行。
// 注释要有字，空的 // 不算。void 后面是 node:test 的顶层调用的不要求（它们本来就不用等）。
// 有豁免清单（tools/check/allow/promises.json），条目要架构师同意。
import path from 'node:path';
import ts from 'typescript';
import { comments, isTsFile, memberName, memberTarget, SCOPE, startOf, stripParens, visit, type Place } from './lib/ast.js';
import { underAny } from './lib/files.js';
import { analyse } from './lib/program.js';
import type { CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const LOGICAL = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken]);

function isAssignment(node: ts.BinaryExpression): boolean {
  return node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
}

function isThenable(checker: ts.TypeChecker, type: ts.Type): boolean {
  return type.isUnion() ? type.types.some((part) => isThenableMember(checker, part)) : isThenableMember(checker, type);
}

function isThenableMember(checker: ts.TypeChecker, type: ts.Type): boolean {
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) return false;
  const then = type.getProperty('then');
  return then !== undefined && checker.getTypeOfSymbol(then).getCallSignatures().length > 0;
}

// 表达式语句里可能悬空的子表达式：条件、逻辑运算、逗号两边各自判断，其余整体判断。
function dangling(checker: ts.TypeChecker, expr: ts.Expression): ts.Expression[] {
  const node = stripParens(expr);
  if (ts.isAwaitExpression(node) || ts.isVoidExpression(node) || ts.isYieldExpression(node)) return [];
  if (ts.isConditionalExpression(node)) return [...dangling(checker, node.whenTrue), ...dangling(checker, node.whenFalse)];
  if (ts.isBinaryExpression(node)) {
    if (isAssignment(node)) return [];
    if (LOGICAL.has(node.operatorToken.kind) || node.operatorToken.kind === ts.SyntaxKind.CommaToken) {
      return [...dangling(checker, node.left), ...dangling(checker, node.right)];
    }
  }
  return isThenable(checker, checker.getTypeAtLocation(node)) ? [node] : [];
}

function leftmost(expr: ts.Expression): ts.Expression {
  let current = stripParens(expr);
  for (let target = memberTarget(current); target !== undefined; target = memberTarget(current)) current = stripParens(target);
  return current;
}

// 调用的是 node:test 导入的函数本身，或它的一级属性（test.skip、describe.only）：声明在 @types/node 的 test.d.ts 里，调用者又是导入的名字。
function isNodeTestCall(checker: ts.TypeChecker, call: ts.CallExpression): boolean {
  const callee = stripParens(call.expression);
  const root = leftmost(callee);
  if (!ts.isIdentifier(root) || (callee !== root && memberTarget(callee) !== root)) return false;
  const symbol = checker.getSymbolAtLocation(root);
  if (symbol === undefined || (symbol.flags & ts.SymbolFlags.Alias) === 0) return false;
  const target = checker.getAliasedSymbol(symbol);
  return (target.declarations ?? []).some((declaration) => {
    const name = declaration.getSourceFile().fileName.split(path.sep).join('/');
    return /\/@types\/node\/test(?:\.d\.ts|\/)/.test(name);
  });
}

function asyncCallback(checker: ts.TypeChecker, arg: ts.Expression): boolean {
  const node = stripParens(arg);
  if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) === true) return true;
  return checker.getTypeAtLocation(node).getCallSignatures().some((signature) => isThenable(checker, checker.getReturnTypeOfSignature(signature)));
}

export const check: CheckDefinition = {
  name: 'promises',
  rules: ['CR-07'],
  allow: true,
  run(ctx) {
    const { checker, sourceOf } = analyse(ctx, SCOPE);
    const found: RawFinding[] = [];
    for (const file of ctx.files) {
      const source = underAny(file, SCOPE) && isTsFile(file) ? sourceOf(file) : undefined;
      if (source === undefined) continue;
      const add = (at: Place, message: string, hint: string): void => {
        found.push({ rule: 'CR-07', file, ...at, message, hint });
      };
      const notes = comments(source).filter((note) => /[^\s/*]/.test(note.text.replace(/^\/\/+|^\/\*+|\*+\/$/g, '')));
      const lineOf = (pos: number): number => source.getLineAndCharacterOfPosition(pos).line;
      // 这个 void 有没有写原因：它占的某一行里有注释，或紧挨着的上一行只有注释。
      const explained = (node: ts.Node): boolean => {
        const first = lineOf(node.getStart(source));
        const last = lineOf(node.getEnd());
        return notes.some((note) => {
          const line = lineOf(note.pos);
          if (line >= first && line <= last) return true;
          return lineOf(note.end) === first - 1 && source.text.slice(source.getPositionOfLineAndCharacter(line, 0), note.pos).trim() === '';
        });
      };
      visit(source, (node) => {
        if (ts.isVoidExpression(node)) {
          const inner = stripParens(node.expression);
          if (isThenable(checker, checker.getTypeAtLocation(inner)) && !(ts.isCallExpression(inner) && isNodeTestCall(checker, inner)) && !explained(node)) {
            add(startOf(source, node), 'void 丢掉了一个异步调用的结果，旁边没有写原因', '在这个 void 所在的行里，或紧挨着的上一行，用注释写明为什么不等（例如“不等：日志落盘不影响结果”）');
          }
        }
        if (ts.isExpressionStatement(node)) {
          for (const expr of dangling(checker, node.expression)) {
            const inner = stripParens(expr);
            if (ts.isCallExpression(inner) && isNodeTestCall(checker, inner)) continue;
            add(startOf(source, expr), '异步调用的结果被丢掉了（类型是 Promise，没有 await、return 或 void）', '加 await 或 return；确实不等就写 void，并在旁边注明原因');
          }
        } else if (ts.isCallExpression(node) && memberName(node.expression) === 'forEach') {
          const callback = node.arguments[0];
          if (callback !== undefined && asyncCallback(checker, callback)) {
            add(startOf(source, callback), '把 async 回调交给了 forEach，它不会等回调，错误也抓不到', '用 for…of 加 await，或者 await Promise.all(items.map(…))');
          }
        }
      });
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
