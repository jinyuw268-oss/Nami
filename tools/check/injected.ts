// check:injected (11) Section 3.2, CR-08; E-03): packages/Inner time, wait. Random numbers can only be injected.Clock, Random, IdGenerator.
// No direct use: Date, performance, setTimeout, setInterval, Math.random, crypto Random function (randomUUID, getRandomValues, randomBytes,
// randomInt, randomFill, randomFillSync); and not get them in another way: deconstruct (const { random } = Math aliases ()const D = Date),
// The long run.globalThis, self, window, global Go get it. Import it.node:timers, node:timers/promises, node:perf_hooks From node:crypto Import random functions by name.
// And the alias: const M = Math; M.random (), const C = globalThis.crypto; C.randomUUID (), const { crypto: C } = globalThis, const G = globalThis; G.setTimeout.
// Date When type is not reported (parameter type, return type); local variable with the same name, object attribute is not reported (checker type to where the name is pointed).
// Real clocks are on the list of exemptions (alerts, keys) for real clocks and security random numbers.tools/check/allow/injected.json) Registration by line, with the consent of the architect (11 Section 2.3 item 10).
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

// Identifiers are in type positions or declare, attribute names are "not value" positions.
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
    // Is the name pointing to the global context (language & @types Not your own variable in the project.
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
      // Which root is this expression: the global object?globalThis, self, window, global), Math, crypto.
      // Here you go.const Find back aliases and deconstructed names from global objects (see below).const M = Math, const C = globalThis.crypto, const { crypto: C } = globalThis- I'm looking for a maximum of eight floors.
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
