// check:escapes (11) Section 3.2, CR-02, CR-03): packages/, tools/The way the inside is circumvented by the type and security constraints.
// CR-02: any, non-empty assertion (incl.`x!: T`The government has been working on the issue of the "recognizing" of the "recognizing" of the "recognizing" of the "recognizing" of the "recognizing" of the "recognizing" of the "recognizing" of the "recognizing" of the "recognizing" of the "recognizing" of the "recognizing" of the "recognizing" of the "recognizing" of the "recognision of the "scientification" of the "scientific" of the "scientific" of the "scientation" of the "scientation of the "scientation" of the "scientation" of the "scientation" of the "scientation of the "s" of the "scientation" of the "scres" of the "s" of the "scortual" of the "s" of the "s.as unknown as,@ts-ignore / @ts-nocheck / @ts-expect-error Instructions;
//   child_process It's...exec, execSync, shell Option not false, execFile / spawn One type of command parameter is a spell-out string.
// CR-03: JSON.parse Only in definition parseJson The file.packages/protocol/src/json.ts (a) Lee (uniform analysis portal); protocol And the other documents are to be sorted out.parseJson); TypeScript I brought it with me.parseConfigFileTextToJson,
//   parseJsonText (tools/check/lib/json.ts No, it's not.JSON.parse No, I'm not.
// List of exemptions (%)tools/check/allow/escapes.json The entries are subject to the approval of the architect.
import ts from 'typescript';
import { calledFunction, childProcessBindings, comments, isTsFile, memberName, memberTarget, parseSource, placeOf, SCOPE, startOf, stripParens, visit, type ModuleBindings, type Place } from './lib/ast.js';
import { underAny } from './lib/files.js';
import type { CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const JSON_ALLOWED = 'packages/protocol/src/json.ts';
const SHELL_FUNCTIONS: ReadonlySet<string> = new Set(['exec', 'execSync']);
const COMMAND_FUNCTIONS: ReadonlySet<string> = new Set(['execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork']);
const DIRECTIVE = /^\/\/\/?\s*@(ts-ignore|ts-nocheck|ts-expect-error)\b/;
const BLOCK_DIRECTIVE = /^\/\*+\s*@(ts-ignore|ts-nocheck|ts-expect-error)\b/;

function inJsonOwner(expr: ts.Expression): boolean {
  const target = stripParens(expr);
  if (ts.isIdentifier(target)) return target.text === 'JSON';
  return memberName(target) === 'JSON' && memberTarget(target) !== undefined;
}

// command parameters are composing: a template string with replacements, or a string with non-textual amounts added.
function isBuiltCommand(arg: ts.Expression): boolean {
  const node = stripParens(arg);
  if (ts.isTemplateExpression(node)) return true;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const literal = (side: ts.Expression): boolean => ts.isStringLiteralLike(stripParens(side));
    return !(literal(node.left) && literal(node.right));
  }
  return false;
}

// Properties shell It'll give you the order.shell Run: Value is true or string (specify)shell procedure; or direct to the object child_process It's not worth it.false.
// Name shell Other attributes (e.g., in the individual packages' dependency tables)shell Not counting.
function enablesShell(node: ts.PropertyAssignment | ts.ShorthandPropertyAssignment, processes: ModuleBindings): boolean {
  if (ts.isPropertyAssignment(node)) {
    const value = stripParens(node.initializer);
    if (value.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (value.kind === ts.SyntaxKind.TrueKeyword || ts.isStringLiteralLike(value) || ts.isTemplateExpression(value)) return true;
  }
  const owner = node.parent;
  const call = ts.isObjectLiteralExpression(owner) ? owner.parent : undefined;
  if (call === undefined || !ts.isCallExpression(call) || !call.arguments.includes(owner)) return false;
  const callee = calledFunction(call.expression, processes);
  return callee !== undefined && (COMMAND_FUNCTIONS.has(callee) || SHELL_FUNCTIONS.has(callee));
}

function scan(file: string, text: string): RawFinding[] {
  const source = parseSource(file, text);
  const found: RawFinding[] = [];
  const add = (rule: string, at: Place, message: string, hint: string): void => {
    found.push({ rule, file, ...at, message, hint });
  };
  const processes: ModuleBindings = childProcessBindings(source);
  const jsonAllowed = file === JSON_ALLOWED;

  for (const specifier of processes.specifiers) {
    if (SHELL_FUNCTIONS.has(specifier.imported)) {
      add('CR-02', startOf(source, specifier.node), `导入了 ${specifier.imported}，它把整条命令交给 shell`, '改用 execFile 或 spawn，命令和参数分开写成数组（仓库路径含空格，拼字符串一定出错）');
    }
  }

  visit(source, (node) => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      add('CR-02', startOf(source, node), '用了 any', '写出具体类型，或先校验再收窄（unknown 加类型守卫）');
    } else if (ts.isNonNullExpression(node)) {
      add('CR-02', placeOf(source, node.getEnd() - 1), '用了非空断言 !', '先判断再用，或者让类型本身就不含 undefined');
    } else if ((ts.isPropertyDeclaration(node) || ts.isVariableDeclaration(node)) && node.exclamationToken !== undefined) {
      add('CR-02', startOf(source, node.exclamationToken), '用了确定赋值断言 !:', '在构造里初始化，或者把类型写成可以为 undefined 并在用之前判断');
    } else if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
      const inner = stripParens(node.expression);
      if ((ts.isAsExpression(inner) || ts.isTypeAssertionExpression(inner)) && inner.type.kind === ts.SyntaxKind.UnknownKeyword) {
        add('CR-02', startOf(source, node), '用了 as unknown as', '先用类型守卫或校验函数收窄，不要强行转换');
      }
    } else if (ts.isCallExpression(node)) {
      const callee = calledFunction(node.expression, processes);
      if (callee !== undefined && SHELL_FUNCTIONS.has(callee) && !ts.isIdentifier(stripParens(node.expression))) {
        add('CR-02', startOf(source, node), `调用了 ${callee}，它把整条命令交给 shell`, '改用 execFile 或 spawn，命令和参数分开写成数组');
      }
      const first = node.arguments[0];
      if (callee !== undefined && COMMAND_FUNCTIONS.has(callee) && first !== undefined && isBuiltCommand(first)) {
        add('CR-02', startOf(source, first), `${callee} 的命令是拼出来的字符串`, '命令写成固定的程序名，变量放进参数数组');
      }
    } else if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      const name = ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name) ? node.name.text : undefined;
      if (name === 'shell' && enablesShell(node, processes)) add('CR-02', startOf(source, node), 'shell 选项不是 false', '不要经 shell 运行命令，写成程序名加参数数组');
    } else if (!jsonAllowed && (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && memberName(node) === 'parse' && inJsonOwner(node.expression)) {
      add('CR-03', startOf(source, node), 'JSON.parse 出现在 parseJson 的定义文件之外', '外部来的 JSON 交给 protocol 的 parseJson（packages/protocol/src/json.ts）；工具读 JSON 用 tools/check/lib/json.ts');
    } else if (!jsonAllowed && ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer !== undefined && inJsonOwner(node.initializer)) {
      const picked = node.name.elements.some((element) => (element.propertyName ?? element.name).getText(source) === 'parse');
      if (picked) add('CR-03', startOf(source, node), '解构出 JSON.parse，等于在 parseJson 的定义文件之外用它', '外部来的 JSON 交给 protocol 的 parseJson（packages/protocol/src/json.ts）');
    }
  });

  for (const comment of comments(source)) {
    const matched = DIRECTIVE.exec(comment.text) ?? BLOCK_DIRECTIVE.exec(comment.text);
    if (matched !== null) add('CR-02', placeOf(source, comment.pos), `用了 @${matched[1]} 指令注释`, '改代码或类型，不要让编译器闭嘴');
  }
  return found;
}

export const check: CheckDefinition = {
  name: 'escapes',
  rules: ['CR-02', 'CR-03'],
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
