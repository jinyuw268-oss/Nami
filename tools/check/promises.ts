// check:promises (11) Section 3.2, CR-07: Every step of the way to call or await, either return or write void Not in the air.
// "Currently, the type of "checker is, Promise (A callable)then"and left it as an expression"
// See also & &??: the number of operations on both sides of the comma; and async Back up.forEach And report.
// Not to report: saved by a value, await, void, node:test Top level call(s)test, describe, it and skip, only, todo Category Properties, Return Promise But it's not necessary.await;
// t.test () Such subtests shall be await- I'll tell you what.
// void And behind that is...Promise, write the reason (CR-07 This one.void The last line immediately following an expression in a line with an comment is a line with only an comment.
// Note has words, empty / / does not count.void And behind that is...node:test The top level calls are not required.
// List of exemptions (%)tools/check/allow/promises.json The entries are subject to the approval of the architect.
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

// Subexpressions that may be suspended in expression statements: conditions, logic, comma judgements, and the rest of the whole.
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

// Called by node:test The imported function itself, or its first-level properties (test.skip, describe.only: Statement in @types/node It's...test.d.ts Lee, caller's name is another import.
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
      // This.void Is there a reason for this: it has notes in one line or it's just notes in the next line.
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
