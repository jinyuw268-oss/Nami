// check:uiclock (11) Section 3.2; Rules CR-24, E-02; Section 7.3 "Fibry clock check", 07b Section 11.5 extended to styles and PixiJS): packages/ui/src/Lee.
// CR-24: setTimeout, setInterval, requestAnimationFrame, requestIdleCallback It's just gonna happen.tools/check/uiclock.json (a) A catalogue of video clocks;
// E-02: Not allowed PixiJS It's...Ticker, AnimatedSprite No, no, no, no.autoStart: true;no style files allowed transition, animation (with long writing and prefixes)
// @keyframes, scroll-behavior: smooth (Scanning by text, without compiler interfaces)PixiJS These two types are also checked in the video clock catalogue. No exemptions.
// Read only writing, without asking type: attribute, declared name, type of place no equivalent; local variables give these names and report them (there's no reason to name them).
// Alternatives recognized: Direct use, grant variable, pass window, globalThis, self, global Take it, deconstruct it. Not recognized. Take it first.window (a) Save and retake other variables;
// There's a different way of reading it.check:injected Go ahead.
import ts from 'typescript';
import { lineColAt } from './lib/files.js';
import { parseJsonObject } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

export const UICLOCK_LIST = 'tools/check/uiclock.json';
const SRC = 'packages/ui/src/';
const SCRIPT = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TIMER_NAMES: ReadonlySet<string> = new Set(['setTimeout', 'setInterval', 'requestAnimationFrame', 'requestIdleCallback']);
const GLOBAL_OBJECTS: ReadonlySet<string> = new Set(['window', 'globalThis', 'self', 'global']);
const PIXI_NAMES: ReadonlySet<string> = new Set(['Ticker', 'AnimatedSprite']);

const HINT_TIMER = '计时和逐帧回调只放在画面时钟模块；别处要等待或刷新，经 FrameClock 的 onFrame、invalidate 排（07b 第 4 节；11 CR-24）';
const HINT_PIXI = 'PixiJS 的逐帧循环必须关掉：autoStart 写 false，不用 Ticker、AnimatedSprite，每一帧由画面时钟调用一次渲染（07b 第 4、8 节）';
const HINT_CSS = '界面里禁止 CSS 过渡和动画：状态一变画面立刻变，两条事件之间画面不动（07 第 2.4 节；00 E-02）';

type Rule = 'CR-24' | 'E-02';

// The following three functions purity.ts The way it's written: is this identifier "take a value" (relative name, declared name, imported exported name, not a type location).
function isClassExtends(node: ts.ExpressionWithTypeArguments): boolean {
  const clause = node.parent;
  return ts.isHeritageClause(clause) && clause.token === ts.SyntaxKind.ExtendsKeyword && (ts.isClassDeclaration(clause.parent) || ts.isClassExpression(clause.parent));
}

function inTypePosition(node: ts.Node): boolean {
  for (let current: ts.Node = node; !ts.isSourceFile(current); current = current.parent) {
    if (ts.isExpressionWithTypeArguments(current)) return !isClassExtends(current);
    if (ts.isTypeNode(current)) return true;
  }
  return false;
}

function isValueReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.name !== node;
  if (ts.isQualifiedName(parent) || ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return false;
  if (ts.isBindingElement(parent)) return parent.name !== node && parent.propertyName !== node;
  if (
    ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent) ||
    ts.isMethodSignature(parent) || ts.isGetAccessorDeclaration(parent) || ts.isSetAccessorDeclaration(parent) || ts.isEnumMember(parent) ||
    ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent) ||
    ts.isClassDeclaration(parent) || ts.isClassExpression(parent) || ts.isInterfaceDeclaration(parent) || ts.isTypeAliasDeclaration(parent) ||
    ts.isEnumDeclaration(parent) || ts.isModuleDeclaration(parent) || ts.isTypeParameterDeclaration(parent) || ts.isImportClause(parent) ||
    ts.isNamespaceImport(parent) || ts.isImportEqualsDeclaration(parent) || ts.isNamespaceExport(parent)
  ) {
    if (parent.name === node) return false;
  }
  return !inTypePosition(node);
}

function nameText(name: ts.Node | undefined): string | undefined {
  return name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined;
}

function isGlobalObject(node: ts.Expression): boolean {
  return ts.isIdentifier(node) && GLOBAL_OBJECTS.has(node.text);
}

// obj.name or obj['name'] Attribute name; otherwise given undefined.
function accessedName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return undefined;
}

export function checkScript(file: string, text: string, inClockDir: boolean): RawFinding[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, /\.[jt]sx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: RawFinding[] = [];
  const add = (node: ts.Node, rule: Rule, message: string): void => {
    found.push({ rule, file, ...lineColAt(text, node.getStart(source)), message, hint: rule === 'CR-24' ? HINT_TIMER : HINT_PIXI });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && isValueReference(node)) {
      if (!inClockDir && TIMER_NAMES.has(node.text)) add(node, 'CR-24', `用了 ${node.text}：计时和逐帧回调只能在画面时钟模块里`);
      if (PIXI_NAMES.has(node.text)) add(node, 'E-02', `用了 PixiJS 的 ${node.text}`);
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const name = accessedName(node);
      if (!inClockDir && name !== undefined && TIMER_NAMES.has(name) && isGlobalObject(node.expression)) {
        add(node, 'CR-24', `经 ${node.expression.getText(source)} 用了 ${name}：计时和逐帧回调只能在画面时钟模块里`);
      }
      if (ts.isPropertyAccessExpression(node) && PIXI_NAMES.has(node.name.text)) add(node.name, 'E-02', `用了 PixiJS 的 ${node.name.text}`);
    }
    if (ts.isImportSpecifier(node) && PIXI_NAMES.has((node.propertyName ?? node.name).text)) {
      add(node, 'E-02', `导入了 PixiJS 的 ${(node.propertyName ?? node.name).text}`);
    }
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      const name = nameText(node.propertyName ?? node.name);
      const owner = node.parent.parent;
      const fromGlobal = ts.isVariableDeclaration(owner) && owner.initializer !== undefined && isGlobalObject(owner.initializer);
      if (!inClockDir && name !== undefined && TIMER_NAMES.has(name) && fromGlobal) add(node, 'CR-24', `从全局对象解构出了 ${name}：计时和逐帧回调只能在画面时钟模块里`);
      if (name !== undefined && PIXI_NAMES.has(name)) add(node, 'E-02', `解构出了 PixiJS 的 ${name}`);
    }
    if (ts.isPropertyAssignment(node) && nameText(node.name) === 'autoStart' && node.initializer.kind === ts.SyntaxKind.TrueKeyword) {
      add(node, 'E-02', '写了 autoStart: true：PixiJS 会自己开逐帧循环');
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && node.right.kind === ts.SyntaxKind.TrueKeyword && accessedName(node.left) === 'autoStart') {
      add(node, 'E-02', '把 autoStart 设成了 true：PixiJS 会自己开逐帧循环');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

// Change the contents of the notes and strings to spaces (show lines, line lines unchanged) so that the words in them are not used as declarations.
function blankOut(text: string): string {
  let out = '';
  for (let i = 0; i < text.length;) {
    const c = text.charAt(i);
    if (c === '/' && text.charAt(i + 1) === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < text.length && text.charAt(j) !== c && text.charAt(j) !== '\n') j += text.charAt(j) === '\\' ? 2 : 1;
      const stop = Math.min(j + 1, text.length);
      out += text.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

export function checkStyle(file: string, text: string): RawFinding[] {
  const clean = blankOut(text);
  const found: RawFinding[] = [];
  const add = (index: number, message: string): void => {
    found.push({ rule: 'E-02', file, ...lineColAt(text, index), message, hint: HINT_CSS });
  };
  for (const match of clean.matchAll(/@(?:-[a-z]+-)?keyframes\b/gi)) add(match.index, '写了 @keyframes');
  // Declaration: Name is preceded by the beginning of the line, {,; or blank; the self-defined attribute starting with - is before - does not appear as the name of the declaration.
  for (const match of clean.matchAll(/(^|[{;\s])((?:-[a-z]+-)?[a-z][a-z-]*)(\s*:\s*)([^;{}]*)/gim)) {
    const at = match.index + (match[1] ?? '').length;
    const name = (match[2] ?? '').toLowerCase().replace(/^-[a-z]+-/, '');
    if (name === 'transition' || name.startsWith('transition-')) add(at, `写了 ${name}：界面里禁止 CSS 过渡`);
    else if (name === 'animation' || name.startsWith('animation-')) add(at, `写了 ${name}：界面里禁止 CSS 动画`);
    else if (name === 'scroll-behavior' && /\bsmooth\b/i.test(match[4] ?? '')) add(at, '写了 scroll-behavior: smooth：滚动动画也不许');
  }
  return found;
}

// Read list: {)"clockDir": "packages/ui/src/}subdirectorial > }. }src Release is no check, so it must be a subdirectorial.
function loadClockDir(ctx: CheckContext, found: RawFinding[]): string | undefined {
  const complain = (at: { line: number; col: number }, message: string, hint: string): void => {
    found.push({ rule: 'CR-24', file: UICLOCK_LIST, ...at, message, hint });
  };
  if (!ctx.allFiles().includes(UICLOCK_LIST)) {
    complain({ line: 1, col: 1 }, `没有 ${UICLOCK_LIST}`, '建这个文件：{ "clockDir": "packages/ui/src/clock/" }（11 第 3.2 节）');
    return undefined;
  }
  const parsed = parseJsonObject(UICLOCK_LIST, ctx.readText(UICLOCK_LIST));
  if (!parsed.ok) {
    complain(parsed, `不是合法的 JSON：${parsed.message}`, '改成合法的 JSON');
    return undefined;
  }
  const dir = parsed.doc.value['clockDir'];
  const at = parsed.doc.positionOf(['clockDir']);
  if (typeof dir !== 'string') {
    complain(at, 'clockDir 要是字符串', '写画面时钟模块的目录：packages/ui/src/clock/');
  } else if (!dir.endsWith('/') || !dir.startsWith(SRC) || dir === SRC) {
    complain(at, `clockDir ${dir} 要是 ${SRC} 下以 / 结尾的子目录`, '写 packages/ui/src/clock/；放行整个 src 等于没有这个检查');
  } else {
    return dir;
  }
  return undefined;
}

export const check: CheckDefinition = {
  name: 'uiclock',
  rules: ['CR-24', 'E-02'],
  run(ctx) {
    const found: RawFinding[] = [];
    const clockDir = loadClockDir(ctx, found);
    if (clockDir === undefined) return found;
    for (const file of ctx.files) {
      if (!file.startsWith(SRC)) continue;
      if (SCRIPT.test(file) && !file.endsWith('.d.ts')) found.push(...checkScript(file, ctx.readText(file), file.startsWith(clockDir)));
      else if (file.endsWith('.css')) found.push(...checkStyle(file, ctx.readText(file)));
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
