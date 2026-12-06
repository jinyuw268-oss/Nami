// check:modeltext (11) Section 3.2; Rules CR-12, E-03): packages/Down...ts,.tsx (Incl.test/The blogger adds: ModelText The content of the post cannot be read:
// Take it.modelText,.truncated,.fullRef and the member of the transstring string, by key, decomposition, expand, insert the template string, add to the string, String () Give it to me.Object.values/entries/assign;
// JSON.stringify Parameters of the ModelText (Face down, index signature, array elements). Transfer, and undefined Compare, Construct {modelText I'm not reporting.
// List of exemptions tools/check/allow/modeltext.json (Interface displays, context to model, cut-off and dissensitization); projection, plugins/policy The newspaper.E-03 There's no entry.
// Recognition ModelText Type checker: Name: ModelText or object type with string type modelText Properties (a copy of the homogeneity type is also recognized; modelText Yes.string[ ] Not recognized].
// A program loads the file to check; the area package name is directly < package>/src/index.ts No, no, no, no.dist/Did you compile it?
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { allowFile } from './lib/allow.js';
import { lineColAt } from './lib/files.js';
import { isRecord, readJsonFile } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';
import { listWorkspaces } from './lib/workspace.js';

const SCRIPT = /\.(?:ts|tsx|mts|cts)$/;
const STRICT_PACKAGES: readonly string[] = ['packages/projection/', 'packages/plugins/policy/'];
const READ_MEMBERS: ReadonlySet<string> = new Set(['modelText', 'truncated', 'fullRef', 'toString', 'toLocaleString', 'valueOf', 'toJSON']);
const CONTENT_CALLS: ReadonlySet<string> = new Set(['Object.values', 'Object.entries', 'Object.assign']);
const MAX_DEPTH = 8;

const HINT_CR12 = '判断改用事件和结构化字段，不从模型文字里取；确属界面显示、给模型的上下文、截断与脱敏的位置，加豁免条目要架构师同意（裁决 Z-216）（11 第 2.3 节第 10 项）';
const HINT_E03 = '推算与审批判定只能整体转交 ModelText，不读它的内容；这两处不设豁免（00 E-03；11 第 3.2 节）';

type Rule = 'CR-12' | 'E-03';

function ruleFor(file: string): Rule {
  return STRICT_PACKAGES.some((prefix) => file.startsWith(prefix)) ? 'E-03' : 'CR-12';
}

function createProgram(root: string, files: readonly string[]): ts.Program {
  const options: ts.CompilerOptions = {
    strict: true, target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    lib: ['lib.es2023.d.ts'], types: [], jsx: ts.JsxEmit.ReactJSX, noEmit: true, skipLibCheck: true,
  };
  const host = ts.createCompilerHost(options, true);
  const entries = new Map<string, string>();
  for (const pkg of listWorkspaces(root)) {
    const entry = path.join(root, pkg.dir, 'src', 'index.ts');
    if (fs.existsSync(entry)) entries.set(pkg.name, entry);
  }
  host.resolveModuleNameLiterals = (literals, containingFile, redirected, compilerOptions, containingSource) => literals.map((literal) => {
    const entry = entries.get(literal.text);
    if (entry !== undefined) return { resolvedModule: { resolvedFileName: entry, extension: ts.Extension.Ts, isExternalLibraryImport: false } };
    const mode = ts.getModeForUsageLocation(containingSource, literal, compilerOptions);
    return ts.resolveModuleName(literal.text, containingFile, compilerOptions, host, undefined, redirected, mode);
  });
  return ts.createProgram({ rootNames: files.map((file) => path.join(root, file)), options, host });
}

export function isModelText(checker: ts.TypeChecker, type: ts.Type, depth = 0): boolean {
  if (depth > MAX_DEPTH) return false;
  if (type.isUnionOrIntersection()) return type.types.some((part) => isModelText(checker, part, depth + 1));
  if ((type.flags & ts.TypeFlags.TypeParameter) !== 0) {
    const constraint = checker.getBaseConstraintOfType(type);
    return constraint !== undefined && constraint !== type && isModelText(checker, constraint, depth + 1);
  }
  if ((type.flags & ts.TypeFlags.Object) === 0) return false;
  const symbol = type.aliasSymbol ?? type.getSymbol();
  if (symbol?.getName() === 'ModelText') return true;
  // The following is a copy of the same type: modelText Properties are strings. Register entries (in EventTypeSpec It's a "B"modelText is the list of fields path(s)string[ Chuckles ], not the text of the model, not the word.
  const property = checker.getPropertyOfType(type, 'modelText');
  return property !== undefined && (checker.getNonNullableType(checker.getTypeOfSymbol(property)).flags & ts.TypeFlags.StringLike) !== 0;
}

// It's itself.ModelText, or down (attendance, index signature, array elements); function type not looked in.
export function containsModelText(checker: ts.TypeChecker, type: ts.Type, depth = 0, seen: Set<ts.Type> = new Set()): boolean {
  if (depth > MAX_DEPTH || seen.has(type)) return false;
  seen.add(type);
  if (isModelText(checker, type)) return true;
  if (type.isUnionOrIntersection()) return type.types.some((part) => containsModelText(checker, part, depth + 1, seen));
  if ((type.flags & ts.TypeFlags.Object) === 0 || type.getCallSignatures().length > 0) return false;
  if (checker.getIndexInfosOfType(type).some((info) => containsModelText(checker, info.type, depth + 1, seen))) return true;
  return checker.getPropertiesOfType(type).some((property) => containsModelText(checker, checker.getTypeOfSymbol(property), depth + 1, seen));
}

function calleeName(expression: ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression)) return `${expression.expression.text}.${expression.name.text}`;
  return undefined;
}

function scanFile(checker: ts.TypeChecker, source: ts.SourceFile, file: string, text: string): RawFinding[] {
  const found: RawFinding[] = [];
  const rule = ruleFor(file);
  const hint = rule === 'E-03' ? HINT_E03 : HINT_CR12;
  const add = (node: ts.Node, message: string): void => {
    found.push({ rule, file, ...lineColAt(text, node.getStart(source)), message, hint });
  };
  const is = (node: ts.Node): boolean => isModelText(checker, checker.getTypeAtLocation(node));
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node)) {
      if (READ_MEMBERS.has(node.name.text) && is(node.expression)) add(node.name, `读了 ModelText 的 .${node.name.text}`);
    } else if (ts.isElementAccessExpression(node)) {
      const key = node.argumentExpression;
      if ((!ts.isStringLiteralLike(key) || READ_MEMBERS.has(key.text)) && is(node.expression)) add(key, '按键取了 ModelText 的内容');
    } else if (ts.isObjectBindingPattern(node)) {
      if (node.elements.length > 0 && is(node)) add(node, '解构了 ModelText');
    } else if (ts.isSpreadAssignment(node) || ts.isSpreadElement(node)) {
      if (is(node.expression)) add(node, '展开了 ModelText');
    } else if (ts.isTemplateSpan(node)) {
      if (is(node.expression)) add(node.expression, '把 ModelText 放进了模板字符串');
    } else if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.EqualsToken && ts.isObjectLiteralExpression(node.left) && is(node.right)) add(node.left, '用解构赋值取了 ModelText 的内容');
      else if ((operator === ts.SyntaxKind.PlusToken || operator === ts.SyntaxKind.PlusEqualsToken) && (is(node.left) || is(node.right))) add(node, '把 ModelText 和字符串相加');
    } else if (ts.isCallExpression(node)) {
      const callee = calleeName(node.expression);
      const first = node.arguments[0];
      if (callee === 'JSON.stringify' && first !== undefined && containsModelText(checker, checker.getTypeAtLocation(first))) add(node, 'JSON.stringify 的参数里有 ModelText');
      else if (callee === 'String' && first !== undefined && is(first)) add(node, '用 String() 把 ModelText 转成了字符串');
      else if (callee !== undefined && CONTENT_CALLS.has(callee) && node.arguments.some(is)) add(node, `把 ModelText 交给了 ${callee}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

// The list of exemptions points to projection, plugins/policy Section 3.2: No entry for both of these entries....The format of the list is checked by the inspection framework.
function forbiddenEntries(ctx: CheckContext): RawFinding[] {
  const file = allowFile('modeltext');
  if (!ctx.allFiles().includes(file)) return [];
  const doc = readJsonFile(ctx.root, file);
  const list = doc.value['entries'];
  const found: RawFinding[] = [];
  (Array.isArray(list) ? list : []).forEach((entry: unknown, i) => {
    const target = isRecord(entry) ? entry['file'] : undefined;
    if (typeof target !== 'string' || ruleFor(target) !== 'E-03') return;
    found.push({
      rule: 'E-03', file, ...doc.positionOf(['entries', i, 'file']),
      message: `豁免清单里有指向 ${target} 的条目`, hint: '推算与审批判定读模型文字不设豁免：删掉这一条，改写那里的代码（11 第 3.2 节）',
    });
  });
  return found;
}

export const check: CheckDefinition = {
  name: 'modeltext',
  rules: ['CR-12', 'E-03'],
  allow: true,
  run(ctx) {
    const found = forbiddenEntries(ctx);
    const targets = ctx.files.filter((file) => file.startsWith('packages/') && SCRIPT.test(file) && !file.endsWith('.d.ts'));
    if (targets.length === 0) return found;
    const program = createProgram(ctx.root, targets);
    const checker = program.getTypeChecker();
    for (const file of targets) {
      const source = program.getSourceFile(path.join(ctx.root, file));
      if (source === undefined) throw new Error(`程序里没有 ${file}`);
      found.push(...scanFile(checker, source, file, ctx.readText(file)));
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
