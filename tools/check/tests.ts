// check:tests（11 第 3.2 节，CR-15、CR-16）：范围 packages/*/test/、packages/plugins/*/test/、tools/ 下的 TypeScript。
// 导入了 node:test 的文件查：跳过与只跑（.skip/.todo/.only/.runOnly、选项里的 skip/todo/only）、没有测试体或没有断言、
// 恒为真的断言。范围内所有文件查：--test-only、homedir()、~、out/tmp/ 之外的系统目录绝对路径。
// 豁免（11 第 3.2 节）：tools/check/allow/tests.json，只放行 CR-15 的三类（homedir、~、系统目录绝对路径），一条只放行一种用法
// CR-16 不设豁免，条目对上了也照报；批准人是 user 或 architect。现在没有条目。
// “绝对路径”只认常见的系统顶层目录与 Windows 盘符，本机接口的路由（/v1/…）不算。
import ts from 'typescript';
import { lineColAt } from './lib/files.js';
import type { CheckDefinition, Finding, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const SCRIPT = /\.(?:ts|tsx|mts|cts)$/;
const SYSTEM_PATH = /^\/(?:Users|Volumes|home|root|private|tmp|var|etc|opt|usr|Library|System|Applications|mnt|media)(?:\/|$)/;
const WINDOWS_PATH = /^(?:[A-Za-z]:[\\/]|\\\\)/;
const HOME_PATH = /^~(?:\/|$)/;
const TEST_ONLY_FLAG = /--test-only/;
const SKIPPING_CALLS = new Set(['skip', 'todo', 'only', 'runOnly']);
const SKIPPING_OPTIONS = new Set(['skip', 'todo', 'only']);
const EQUALITY = new Set(['equal', 'strictEqual', 'deepEqual', 'deepStrictEqual', 'partialDeepStrictEqual']);

export function inScope(file: string): boolean {
  if (!SCRIPT.test(file) || file.endsWith('.d.ts')) return false;
  return /^packages\/(?:plugins\/)?[^/]+\/test\//.test(file) || file.startsWith('tools/');
}

interface TestNames { tests: Set<string>; suites: Set<string>; namespaces: Set<string> }

// 从 node:test 导入的名字；没导入就不是测试文件，返回 undefined。默认导出就是 test。
function testNames(source: ts.SourceFile): TestNames | undefined {
  const names: TestNames = { tests: new Set(), suites: new Set(), namespaces: new Set() };
  let found = false;
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== 'node:test') continue;
    found = true;
    const clause = statement.importClause;
    if (clause?.name !== undefined) names.tests.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings !== undefined && ts.isNamespaceImport(bindings)) names.namespaces.add(bindings.name.text);
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        const imported = (element.propertyName ?? element.name).text;
        if (imported === 'test' || imported === 'it') names.tests.add(element.name.text);
        if (imported === 'describe' || imported === 'suite') names.suites.add(element.name.text);
      }
    }
  }
  return found ? names : undefined;
}

function calleeChain(expression: ts.Expression): string[] {
  if (ts.isIdentifier(expression)) return [expression.text];
  if (ts.isPropertyAccessExpression(expression)) return [...calleeChain(expression.expression), expression.name.text];
  return [];
}

function isFunctionLike(node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}

function testKind(call: ts.CallExpression, names: TestNames): 'test' | 'suite' | undefined {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) {
    if (names.tests.has(callee.text)) return 'test';
    return names.suites.has(callee.text) ? 'suite' : undefined;
  }
  if (!ts.isPropertyAccessExpression(callee)) return undefined;
  const method = callee.name.text;
  if (ts.isIdentifier(callee.expression) && names.namespaces.has(callee.expression.text)) {
    if (method === 'test' || method === 'it') return 'test';
    return method === 'describe' || method === 'suite' ? 'suite' : undefined;
  }
  return method === 'test' && call.arguments.some(isFunctionLike) ? 'test' : undefined;
}

function isAssertion(call: ts.CallExpression): boolean {
  const chain = calleeChain(call.expression);
  return chain.includes('assert') || /^(?:assert|expect)/.test(chain.at(-1) ?? '');
}

function containsAssertion(node: ts.Node): boolean {
  if (ts.isCallExpression(node) && isAssertion(node)) return true;
  return ts.forEachChild(node, (child) => (containsAssertion(child) ? true : undefined)) === true;
}

function alwaysTruthy(node: ts.Expression): boolean {
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (ts.isNumericLiteral(node)) return Number(node.text) !== 0;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text.length > 0;
  return ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node) || isFunctionLike(node) || ts.isRegularExpressionLiteral(node);
}

function isTrivialAssertion(call: ts.CallExpression, source: ts.SourceFile): boolean {
  const chain = calleeChain(call.expression);
  if (!chain.includes('assert')) return false;
  const method = chain.at(-1) ?? '';
  const [first, second] = call.arguments;
  if ((method === 'assert' || method === 'ok') && first !== undefined) return alwaysTruthy(first);
  const text = (node: ts.Expression): string => node.getText(source).replace(/\s+/g, '');
  return EQUALITY.has(method) && first !== undefined && second !== undefined && text(first) === text(second);
}

function literalText(node: ts.Node): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node)) return node.text;
  return undefined;
}

export function checkTestSource(file: string, text: string): RawFinding[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const names = testNames(source);
  const found: RawFinding[] = [];
  const add = (node: ts.Node, rule: 'CR-15' | 'CR-16', message: string, hint: string): void => {
    found.push({ rule, file, ...lineColAt(text, node.getStart(source)), message, hint });
  };
  const visitCall = (call: ts.CallExpression, testNamesInFile: TestNames): void => {
    const callee = call.expression;
    if (ts.isPropertyAccessExpression(callee) && SKIPPING_CALLS.has(callee.name.text)) {
      add(call, 'CR-16', `用了 .${callee.name.text}()，测试会被跳过或只跑一部分`, `删掉 .${callee.name.text}，测试只有通过和失败`);
    }
    const kind = testKind(call, testNamesInFile);
    if (kind === undefined) return;
    for (const option of call.arguments.filter(ts.isObjectLiteralExpression).flatMap((object) => object.properties)) {
      const name = option.name !== undefined && (ts.isIdentifier(option.name) || ts.isStringLiteral(option.name)) ? option.name.text : '';
      if (SKIPPING_OPTIONS.has(name)) add(option, 'CR-16', `测试选项里有 ${name}`, '删掉这个选项');
    }
    if (kind !== 'test') return;
    const body = call.arguments.find(isFunctionLike);
    const passedByName = call.arguments.slice(1).some((arg) => ts.isIdentifier(arg) || ts.isPropertyAccessExpression(arg) || ts.isCallExpression(arg));
    if (body !== undefined) {
      if (!containsAssertion(body.body)) add(call, 'CR-16', '测试体里没有断言', '用 assert 写出要验证的结果');
    } else if (!passedByName) {
      add(call, 'CR-16', '测试没有测试体', '写出测试体和断言');
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      if (names !== undefined) {
        visitCall(node, names);
        if (isAssertion(node) && isTrivialAssertion(node, source)) add(node, 'CR-16', `断言恒为真：${node.getText(source)}`, '断言被测代码的实际结果');
      }
      const callee = calleeChain(node.expression);
      if (callee.at(-1) === 'homedir') add(node, 'CR-15', `引用了主目录（homedir()）：${node.getText(source)}`, '改用 out/tmp/ 下的临时目录（testkit 的 tempDir()）');
    }
    const literal = literalText(node);
    if (literal !== undefined) {
      if (TEST_ONLY_FLAG.test(literal)) add(node, 'CR-16', `用了 ${TEST_ONLY_FLAG.source}，只跑标了 only 的测试`, '去掉这个参数');
      if (HOME_PATH.test(literal)) add(node, 'CR-15', `引用了主目录（~）：${literal}`, '改用 out/tmp/ 下的临时目录');
      if ((SYSTEM_PATH.test(literal) || WINDOWS_PATH.test(literal)) && !literal.includes('/out/tmp/')) {
        add(node, 'CR-15', `引用了 out/tmp/ 之外的绝对路径：${literal}`, '改用 out/tmp/<运行号>/ 下的目录');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

// CR-15 的三种用法：主目录函数、波浪线、系统目录绝对路径（按报出的说明分）。
export function usageOf(finding: Finding): string {
  if (finding.message.includes('homedir()')) return 'homedir';
  return finding.message.includes('（~）') ? 'tilde' : 'system-path';
}

export const check: CheckDefinition = {
  name: 'tests',
  rules: ['CR-15', 'CR-16'],
  allow: true,
  allowPolicy: { rules: ['CR-15'], kindOf: usageOf, anchorOf: (finding) => finding.message.slice(finding.message.indexOf('：') + 1) },
  run(ctx) {
    return ctx.files.filter(inScope).flatMap((file) => checkTestSource(file, ctx.readText(file)));
  },
};

if (import.meta.main) process.exitCode = await main(check);
