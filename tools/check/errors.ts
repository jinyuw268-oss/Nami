// check:errors (11) Section 3.2, CR-05: No mistake.
// Empty catch (only comments are empty); catch (e It's not working.e; catch{} Without the "expected failure" note;
// .catch (...),.then (success, failure) Failure callback is empty or only returns undefined.
// Expected failure: `Cause', deal with only one, and the rest re-disclose, so that it is not reported.
// List of exemptions (%)tools/check/allow/errors.json The entries are subject to the approval of the architect.
import ts from 'typescript';
import { comments, isTsFile, memberName, parseSource, SCOPE, startOf, stripParens, visit, type Comment, type Place } from './lib/ast.js';
import { underAny } from './lib/files.js';
import type { CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const EXPECTED = /预期失败[：:]/;

function boundNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : boundNames(element.name)));
}

function usesAny(block: ts.Block, names: readonly string[]): boolean {
  let used = false;
  visit(block, (node) => {
    if (ts.isIdentifier(node) && names.includes(node.text)) used = true;
  });
  return used;
}

function isNothing(expr: ts.Expression): boolean {
  const node = stripParens(expr);
  return (ts.isIdentifier(node) && node.text === 'undefined') || ts.isVoidExpression(node);
}

// Reverted functions do nothing: no statement, only return / return undefined / return void Or the expression is.undefined / void 0.
function doesNothing(fn: ts.Expression): boolean {
  const node = stripParens(fn);
  if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) return false;
  if (!ts.isBlock(node.body)) return isNothing(node.body);
  return node.body.statements.every((statement) => ts.isReturnStatement(statement) && (statement.expression === undefined || isNothing(statement.expression)));
}

function scan(file: string, text: string): RawFinding[] {
  const source = parseSource(file, text);
  const found: RawFinding[] = [];
  const add = (at: Place, message: string, hint: string): void => {
    found.push({ rule: 'CR-05', file, ...at, message, hint });
  };
  let notes: Comment[] | undefined;
  const hasExpectedNote = (from: number, to: number): boolean => {
    notes ??= comments(source);
    return notes.some((comment) => comment.pos >= from && comment.end <= to && EXPECTED.test(comment.text));
  };
  visit(source, (node) => {
    if (ts.isCatchClause(node)) {
      const where = startOf(source, node);
      if (node.block.statements.length === 0) {
        add(where, 'catch 是空的，错误被吞掉了', '处理它或重新抛出；确属预期的失败，写 // 预期失败：<原因>，只处理那一种，其余 throw');
      } else if (node.variableDeclaration === undefined) {
        if (!hasExpectedNote(node.getStart(source), node.getEnd())) {
          add(where, 'catch {} 没有写“预期失败”的注释', '写 // 预期失败：<原因>，并只处理那一种错误；要处理任意错误就接住错误变量并用它');
        }
      } else if (!usesAny(node.block, boundNames(node.variableDeclaration.name))) {
        add(where, 'catch 里没有用到错误变量', '处理它、记录它或重新抛出；预期内的失败只处理那一种，其余 throw');
      }
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = memberName(node.expression);
      const handler = name === 'catch' ? node.arguments[0] : name === 'then' ? node.arguments[1] : undefined;
      if (handler !== undefined && doesNothing(handler)) {
        add(startOf(source, handler), `${name === 'catch' ? '.catch' : '.then 的失败回调'} 什么也没做，错误被吞掉了`, '处理它或重新抛出；确属预期的失败，只处理那一种，其余 throw');
      }
    }
  });
  return found;
}

export const check: CheckDefinition = {
  name: 'errors',
  rules: ['CR-05'],
  allow: true,
  run(ctx) {
    const found: RawFinding[] = [];
    for (const file of ctx.files) {
      if (underAny(file, SCOPE) && isTsFile(file)) found.push(...scan(file, ctx.readText(file)));
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
