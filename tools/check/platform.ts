// check:platform (11) Section 3.2; Rules E-07, CR-23): packages/All of it.ts,.tsx (Incl.test/There's no code to distinguish between operating systems. No exemption.
// E-07 Read system identity: process.platform, process.arch, os.platform (), os.type (), os.release (), os.arch (), navigator.platform,
//   navigator.userAgentData, by regular or substring navigator.userAgent The same information is also being used in the same way: deconstruction, import, aliases, and the same way.require, import ().
// CR-23 System-related fonts (/Users/The disc.sandbox-exec I) and electron-platform-apis.json Only an interface registered in a system exists.
// (Relationship access and on, once, addListener; only if present in the platform matching file on which the system is fit. See ADAPTER).
// Read As Is navigator.userAgent When the data is passed on to the other side of the plane.
import ts from 'typescript';
import { lineColAt } from './lib/files.js';
import { isRecord, parseJsonObject, type JsonDoc } from './lib/json.js';
import type { CheckContext, CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

export const ELECTRON_APIS = 'tools/check/electron-platform-apis.json';
const SCRIPT = /\.(?:ts|tsx|mts|cts)$/;
const MEMBERS = { process: ['platform', 'arch'], os: ['platform', 'type', 'release', 'arch'], navigator: ['platform', 'userAgentData'] } as const;
type Source = keyof typeof MEMBERS;
const GLOBAL_HOLDERS = new Set(['globalThis', 'global', 'self', 'window']);
const UA_JUDGES = new Set(['match', 'matchAll', 'search', 'replace', 'replaceAll', 'test', 'exec', 'includes', 'indexOf', 'lastIndexOf', 'startsWith', 'endsWith']);
const UA_PASSTHROUGH = new Set(['toLowerCase', 'toUpperCase', 'trim', 'toString']);
// Event name written as string (in app.on ('activate I'm sure it's true.Electron List of interfaces (11 Section 3.2).
const LISTEN = new Set(['on', 'once', 'addListener']);
// The labels written here in the print do not start with a slash, so that they don't.check:tests Use the label as an absolute path.
const LITERALS: readonly { re: RegExp; label: string }[] = [
  { re: /\/Users\//, label: 'macOS 的用户目录 /Users/' },
  { re: /\/Library\//, label: 'macOS 的 /Library/' },
  { re: /(?:^|[^A-Za-z0-9_])[A-Za-z]:\\/, label: 'Windows 盘符加反斜杠' },
  { re: /%APPDATA%/i, label: 'Windows 的 %APPDATA%' },
  { re: /\\\\\.\\pipe\\/, label: 'Windows 的命名管道 \\\\.\\pipe\\' },
  { re: /\.app\/Contents/, label: 'macOS 应用包里的 .app/Contents' },
  { re: /sandbox-exec/, label: 'macOS 的 sandbox-exec' },
  { re: /osascript/, label: 'macOS 的 osascript' },
  { re: /launchctl/, label: 'macOS 的 launchctl' },
  { re: /powershell/i, label: 'Windows 的 powershell' },
  { re: /cmd\.exe/i, label: 'Windows 的 cmd.exe' },
];

export interface ElectronApi { owner?: string; member: string; systems: string[]; ref: string }

// Platform adapter: packages/- I'm not gonna do this.src/platform/System.ts or under the <system> directory; <pack> may be plugins/desktop Two floors like this.
// The interface in the list is only allowed to appear in the system-specific matching file; entry systems It doesn't matter what you write, but only what you call it.
const SYSTEMS = ['macos', 'windows', 'linux'] as const;
const ADAPTER = /^packages\/(?:(?!src\/)[^/]+\/)+src\/platform\/(macos|windows|linux)(?:\.(?:ts|tsx|mts|cts)$|\/)/;

export function adapterSystemOf(file: string): string | undefined {
  return ADAPTER.exec(file)?.[1];
}

function unwrap(node: ts.Expression): ts.Expression {
  let current = node;
  while (ts.isParenthesizedExpression(current) || ts.isNonNullExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isTypeAssertionExpression(current)) current = current.expression;
  return current;
}

function nameText(name: ts.Node | undefined): string | undefined {
  return name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? name.text : undefined;
}

// a.b and a['b Two terms for the members.
function accessOf(node: ts.Node): { object: ts.Expression; member: string } | undefined {
  if (ts.isPropertyAccessExpression(node)) return { object: node.expression, member: node.name.text };
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return { object: node.expression, member: node.argumentExpression.text };
  return undefined;
}

export function checkPlatformSource(file: string, text: string, apis: readonly ElectronApi[]): RawFinding[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const names: Record<Source, Set<string>> = { process: new Set(['process']), os: new Set(), navigator: new Set(['navigator']) };
  const uaNames = new Set<string>();
  const found: RawFinding[] = [];
  const add = (node: ts.Node, rule: 'E-07' | 'CR-23', message: string, hint: string): void => {
    found.push({ rule, file, ...lineColAt(text, node.getStart(source)), message, hint });
  };
  const isOsModule = (specifier: string): boolean => specifier === 'os' || specifier === 'node:os';
  const isOsCall = (node: ts.Expression): boolean => {
    const inner = ts.isAwaitExpression(node) ? unwrap(node.expression) : node;
    if (!ts.isCallExpression(inner)) return false;
    const callee = inner.expression;
    const argument = inner.arguments[0];
    return (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require')) && argument !== undefined && ts.isStringLiteralLike(argument) && isOsModule(argument.text);
  };
  // Is this the expression?process, os Modules, navigator (with alias, globalThis.process Category I)
  const sourceOf = (expression: ts.Expression): Source | undefined => {
    const node = unwrap(expression);
    if (ts.isIdentifier(node)) return (['process', 'os', 'navigator'] as const).find((key) => names[key].has(node.text));
    if (isOsCall(node)) return 'os';
    const access = accessOf(node);
    const holder = access === undefined ? undefined : unwrap(access.object);
    if (access !== undefined && holder !== undefined && ts.isIdentifier(holder) && GLOBAL_HOLDERS.has(holder.text)) {
      return access.member === 'process' || access.member === 'navigator' ? access.member : undefined;
    }
    return undefined;
  };
  const isUaRef = (expression: ts.Expression): boolean => {
    const node = unwrap(expression);
    if (ts.isIdentifier(node)) return uaNames.has(node.text);
    const access = accessOf(node);
    if (access !== undefined) return access.member === 'userAgent' && sourceOf(access.object) === 'navigator';
    if (ts.isCallExpression(node)) {
      const callee = accessOf(unwrap(node.expression));
      return callee !== undefined && UA_PASSTHROUGH.has(callee.member) && isUaRef(callee.object);
    }
    return false;
  };

  const collectAliases = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && isOsModule(node.moduleSpecifier.text)) {
      const clause = node.importClause;
      if (clause?.name !== undefined) names.os.add(clause.name.text);
      const bindings = clause?.namedBindings;
      if (bindings !== undefined && ts.isNamespaceImport(bindings)) names.os.add(bindings.name.text);
      if (bindings !== undefined && ts.isNamedImports(bindings)) for (const element of bindings.elements) if (element.propertyName?.text === 'default') names.os.add(element.name.text);
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
      const kind = sourceOf(node.initializer);
      if (kind !== undefined) names[kind].add(node.name.text);
      if (isUaRef(node.initializer)) uaNames.add(node.name.text);
    }
    ts.forEachChild(node, collectAliases);
  };
  collectAliases(source);

  const forbidden = (kind: Source, member: string | undefined): boolean => member !== undefined && (MEMBERS[kind] as readonly string[]).includes(member);
  const identityHint = '按操作系统区分的代码只能在辅助程序和打包配置里；系统差异用平台清单里的数据（00 第 7.3 节，C-64）';
  const ownerOf = (expression: ts.Expression): string | undefined => {
    const object = unwrap(expression);
    return ts.isIdentifier(object) ? object.text : accessOf(object)?.member;
  };
  const adapter = adapterSystemOf(file);
  // owner Yes event Means that the event name is written as a string: check whether the object is up; attribute access is done for a line owner Yes.
  const matchApis = (node: ts.Node, member: string, owner: string | undefined | 'event'): void => {
    for (const api of apis) {
      if (api.member !== member || (owner !== 'event' && api.owner !== undefined && api.owner !== owner)) continue;
      const systems = api.systems.map((s) => s.toLowerCase());
      if (adapter !== undefined && systems.includes(adapter)) continue;
      const name = owner === 'event' ? `'${api.member}' 事件` : `${api.owner === undefined ? '' : `${api.owner}.`}${api.member}`;
      const allowed = systems.map((s) => `platform/${s}.ts 或 platform/${s}/`).join('、');
      const message = adapter === undefined
        ? `用了只在 ${systems.join('、')} 存在的 Electron 接口：${name}；只许写在 packages/<包>/src/ 下的 ${allowed}`
        : `用了只在 ${systems.join('、')} 存在的 Electron 接口：${name}，写在了 platform/${adapter} 的适配文件里，系统对不上`;
      add(node, 'CR-23', message, `挪进系统对得上的平台适配文件（Z-399），或改成各系统都有的接口（登记依据 ${api.ref}）`);
    }
  };
  const visit = (node: ts.Node): void => {
    const access = accessOf(node);
    if (access !== undefined) {
      const kind = sourceOf(access.object);
      if (kind !== undefined && forbidden(kind, access.member)) add(node, 'E-07', `读了系统身份：${kind}.${access.member}`, identityHint);
      matchApis(node, access.member, ownerOf(access.object));
    }
    if (ts.isCallExpression(node)) {
      const callee = accessOf(unwrap(node.expression));
      if (callee !== undefined && ((UA_JUDGES.has(callee.member) && isUaRef(callee.object)) || ((callee.member === 'test' || callee.member === 'exec') && node.arguments.some(isUaRef)))) {
        add(node, 'E-07', '用正则或子串判断 navigator.userAgent', '界面布局只看宽度和 (pointer: coarse)，不判断系统（07 的“不判断系统”一条、00 第 7.3 节）');
      }
      const event = node.arguments[0];
      if (callee !== undefined && LISTEN.has(callee.member) && event !== undefined && ts.isStringLiteralLike(event)) matchApis(node, event.text, 'event');
    }
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node)) && ts.isObjectBindingPattern(node.name) && node.initializer !== undefined) {
      const kind = sourceOf(node.initializer);
      for (const element of node.name.elements) {
        const key = nameText(element.propertyName ?? element.name);
        if (kind !== undefined && forbidden(kind, key)) add(element, 'E-07', `用解构读了系统身份：${kind}.${key ?? ''}`, identityHint);
      }
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isObjectLiteralExpression(node.left)) {
      const kind = sourceOf(node.right);
      for (const property of node.left.properties) {
        const key = ts.isShorthandPropertyAssignment(property) || ts.isPropertyAssignment(property) ? nameText(property.name) : undefined;
        if (kind !== undefined && forbidden(kind, key)) add(property, 'E-07', `用解构赋值读了系统身份：${kind}.${key ?? ''}`, identityHint);
      }
    }
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier;
      const clause = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause;
      if (specifier !== undefined && ts.isStringLiteral(specifier) && isOsModule(specifier.text) && clause !== undefined && (ts.isNamedImports(clause) || ts.isNamedExports(clause))) {
        for (const element of clause.elements) {
          const imported = (element.propertyName ?? element.name).text;
          if (forbidden('os', imported)) add(element, 'E-07', `从 os 模块引进了系统身份：${imported}`, identityHint);
        }
      }
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      for (const literal of LITERALS) {
        if (literal.re.test(node.text)) add(node, 'CR-23', `系统相关的字面量：${literal.label}`, '路径、命令、说明文字放进辅助程序或打包配置里的平台清单（00 第 7.3 节）');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function loadApis(ctx: CheckContext, found: RawFinding[]): ElectronApi[] {
  const complain = (at: { line: number; col: number }, message: string, hint: string): void => {
    found.push({ rule: 'CR-23', file: ELECTRON_APIS, ...at, message, hint });
  };
  if (!ctx.allFiles().includes(ELECTRON_APIS)) {
    complain({ line: 1, col: 1 }, `没有 ${ELECTRON_APIS}`, '建这个文件：{ "apis": [] }，由 shell 的作者对照 Electron 官方文档填（11 第 3.2 节）');
    return [];
  }
  const parsed = parseJsonObject(ELECTRON_APIS, ctx.readText(ELECTRON_APIS));
  if (!parsed.ok) {
    complain(parsed, `不是合法的 JSON：${parsed.message}`, '改成合法的 JSON');
    return [];
  }
  const doc: JsonDoc = parsed.doc;
  const list = doc.value['apis'];
  if (!Array.isArray(list)) {
    complain({ line: 1, col: 1 }, '要有 apis 数组', '写成 { "apis": [] }');
    return [];
  }
  const apis: ElectronApi[] = [];
  list.forEach((entry: unknown, i) => {
    const member = isRecord(entry) ? entry['member'] : undefined;
    const systems = isRecord(entry) ? entry['systems'] : undefined;
    const ref = isRecord(entry) ? entry['ref'] : undefined;
    const owner = isRecord(entry) ? entry['owner'] : undefined;
    const known = (s: unknown): boolean => typeof s === 'string' && (SYSTEMS as readonly string[]).includes(s.toLowerCase());
    const valid = typeof member === 'string' && member !== '' && Array.isArray(systems) && systems.length > 0 && systems.every(known) && typeof ref === 'string' && ref !== '' && (owner === undefined || typeof owner === 'string');
    if (!valid) {
      complain(doc.positionOf(['apis', i]), `第 ${i + 1} 条缺字段或写错：要有 member、systems（至少一个系统，只认 macos、windows、linux）、ref（官方文档的链接），owner 可选`, '补全这一条');
      return;
    }
    apis.push({ member, systems: systems.map(String), ref, ...(typeof owner === 'string' ? { owner } : {}) });
  });
  return apis;
}

export const check: CheckDefinition = {
  name: 'platform',
  rules: ['CR-23', 'E-07'],
  run(ctx) {
    const found: RawFinding[] = [];
    const apis = loadApis(ctx, found);
    for (const file of ctx.allFiles()) {
      if (file.startsWith('packages/') && SCRIPT.test(file)) found.push(...checkPlatformSource(file, ctx.readText(file), apis));
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
