// check:injected（11 第 3.2 节，CR-08；E-03）：packages/ 里时间、等待、随机数只能经注入的 Clock、Random、IdGenerator。
// 不许直接用：Date、performance、setTimeout、setInterval、Math.random、crypto 的随机函数（randomUUID、getRandomValues、randomBytes、
// randomInt、randomFill、randomFillSync）；也不许换个写法拿到它们：解构（const { random } = Math）、别名（const D = Date）、
// 经 globalThis、self、window、global 去取、导入 node:timers、node:timers/promises、node:perf_hooks、从 node:crypto 具名导入随机函数。
// 别名也追：const M = Math; M.random()、const C = globalThis.crypto; C.randomUUID()、const { crypto: C } = globalThis、const G = globalThis; G.setTimeout。
// Date 只当类型用（参数类型、返回类型）不报；名字相同的局部变量、对象属性不报（用类型检查器看名字指向哪里）。
// 真实时钟的实现和安全随机数（令牌、密钥）在豁免清单（tools/check/allow/injected.json）里逐项登记，要架构师同意（11 第 2.3 节第 10 项）。
import ts from 'typescript';
import { cryptoBindings, isTsFile, memberName, memberTarget, startOf, stripParens, visit, type ModuleBindings, type Place } from './lib/ast.js';
import { underAny } from './lib/files.js';
import { analyse } from './lib/program.js';
import type { CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const SCOPE = ['packages/'];
const MAX_ALIAS_DEPTH = 8;
type Root = 'global' | 'Math' | 'crypto';
const GLOBAL_NAMES: ReadonlySet<string> = new Set(['Date', 'performance', 'setTimeout', 'setInterval']);
const GLOBAL_OBJECTS: ReadonlySet<string> = new Set(['globalThis', 'self', 'window', 'global']);
const CRYPTO_RANDOM: ReadonlySet<string> = new Set(['randomUUID', 'getRandomValues', 'randomBytes', 'randomInt', 'randomFill', 'randomFillSync']);
const BANNED_MODULES: ReadonlySet<string> = new Set(['node:timers', 'timers', 'node:timers/promises', 'timers/promises', 'node:perf_hooks', 'perf_hooks']);

const HINT = '时间、等待、随机数经注入的 Clock（now、sleep）、Random、IdGenerator 取；真实时钟和安全随机数的实现要登记豁免，先报架构师';

// 标识符在类型位置或是声明、属性名这类“不是取值”的位置。
function notAValue(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true;
  if ('name' in parent && parent.name === node) return true;
  if ('propertyName' in parent && parent.propertyName === node) return true;
  if (ts.isQualifiedName(parent) || ts.isTypeReferenceNode(parent) || ts.isTypeQueryNode(parent) || ts.isImportTypeNode(parent)) return true;
  if (ts.isExpressionWithTypeArguments(parent) && ts.isHeritageClause(parent.parent)) return parent.parent.token === ts.SyntaxKind.ImplementsKeyword || ts.isInterfaceDeclaration(parent.parent.parent);
  return false;
}

export const check: CheckDefinition = {
  name: 'injected',
  rules: ['CR-08'],
  allow: true,
  run(ctx) {
    const { program, checker, sourceOf } = analyse(ctx, SCOPE);
    const found: RawFinding[] = [];
    // 名字指向的是不是全局（语言自带或 @types 里的声明），而不是项目里自己的变量。
    const isGlobal = (node: ts.Identifier): boolean => {
      const symbol = checker.getSymbolAtLocation(node);
      const declarations = symbol?.declarations ?? [];
      return declarations.every((declaration) => {
        const file = declaration.getSourceFile();
        return program.isSourceFileDefaultLibrary(file) || program.isSourceFileFromExternalLibrary(file) || file.fileName.includes('/node_modules/');
      });
    };
    for (const file of ctx.files) {
      const source = underAny(file, SCOPE) && isTsFile(file) ? sourceOf(file) : undefined;
      if (source === undefined) continue;
      const add = (at: Place, message: string): void => {
        found.push({ rule: 'CR-08', file, ...at, message, hint: HINT });
      };
      const crypto: ModuleBindings = cryptoBindings(source);
      // 这个表达式拿到的是哪个“根”：全局对象（globalThis、self、window、global）、Math、crypto。
      // 顺着 const 别名和从全局对象解构出来的名字往回找（const M = Math、const C = globalThis.crypto、const { crypto: C } = globalThis），最多找 8 层。
      const rootOf = (expr: ts.Expression, depth = 0): Root | undefined => {
        const node = stripParens(expr);
        if (depth > MAX_ALIAS_DEPTH) return undefined;
        if (ts.isIdentifier(node)) {
          if (GLOBAL_OBJECTS.has(node.text)) return 'global';
          if (node.text === 'Math' && isGlobal(node)) return 'Math';
          if (node.text === 'crypto' && (isGlobal(node) || crypto.namespaces.has('crypto'))) return 'crypto';
          if (crypto.namespaces.has(node.text)) return 'crypto';
          const declarations = checker.getSymbolAtLocation(node)?.declarations ?? [];
          const only = declarations.length === 1 ? declarations[0] : undefined;
          if (only !== undefined && ts.isVariableDeclaration(only) && ts.isIdentifier(only.name) && only.initializer !== undefined) return rootOf(only.initializer, depth + 1);
          if (only !== undefined && ts.isBindingElement(only) && ts.isIdentifier(only.name) && ts.isObjectBindingPattern(only.parent) && ts.isVariableDeclaration(only.parent.parent)) {
            const initializer = only.parent.parent.initializer;
            const property = (only.propertyName ?? only.name).getText(source);
            if (initializer !== undefined && (property === 'Math' || property === 'crypto') && rootOf(initializer, depth + 1) === 'global') return property;
          }
          return undefined;
        }
        const name = memberName(node);
        const target = memberTarget(node);
        return (name === 'Math' || name === 'crypto') && target !== undefined && rootOf(target, depth + 1) === 'global' ? name : undefined;
      };
      const isMath = (expr: ts.Expression): boolean => rootOf(expr) === 'Math';
      const isCrypto = (expr: ts.Expression): boolean => rootOf(expr) === 'crypto';
      for (const specifier of crypto.specifiers) {
        if (CRYPTO_RANDOM.has(specifier.imported)) add(startOf(source, specifier.node), `导入了 node:crypto 的 ${specifier.imported}`);
      }
      visit(source, (node) => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier) && BANNED_MODULES.has(node.moduleSpecifier.text)) {
          add(startOf(source, node.moduleSpecifier), `导入了 ${node.moduleSpecifier.text}`);
        } else if (ts.isIdentifier(node) && GLOBAL_NAMES.has(node.text) && !notAValue(node) && isGlobal(node)) {
          add(startOf(source, node), `直接用了全局的 ${node.text}`);
        } else if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && rootOf(node.expression) === 'global') {
          const name = memberName(node);
          if (name !== undefined && GLOBAL_NAMES.has(name)) add(startOf(source, node), `经 ${stripParens(node.expression).getText(source)} 用了全局的 ${name}`);
        } else if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && memberName(node) === 'random' && isMath(node.expression)) {
          add(startOf(source, node), '直接用了 Math.random');
        } else if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && CRYPTO_RANDOM.has(memberName(node) ?? '') && isCrypto(node.expression)) {
          add(startOf(source, node), `直接用了 crypto 的 ${memberName(node) ?? ''}`);
        } else if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer !== undefined) {
          const names = node.name.elements.map((element) => (element.propertyName ?? element.name).getText(source));
          if (isMath(node.initializer) && names.includes('random')) add(startOf(source, node), '解构出 Math.random，等于直接用它');
          else if (isCrypto(node.initializer) && names.some((name) => CRYPTO_RANDOM.has(name))) add(startOf(source, node), '解构出 crypto 的随机函数，等于直接用它');
        }
      });
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
